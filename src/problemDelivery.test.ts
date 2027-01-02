import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import CIDRMatcher from 'cidr-matcher';
import { WebSocket } from 'ws';
import { AdminAuth } from './adminAuth.js';
import { appRefuse, tellAsker } from './appLogger.js';
import type { MatchEngine } from './matchEngine.js';
import { problems } from './problems.js';
import type RadioManager from './radioManager.js';
import { SetupConfigStore } from './setupConfigStore.js';
import type { ProblemsState } from './types.js';
import { setupWebSocket, type WebSocketContext } from './websocketServer.js';

/** Who hears about problems, over real sockets, on a stand-in server with no
 *  radio and no field. */
const FIELD_IP = '10.55.65.20';
const OUTSIDE = '203.0.113.7';

const dir = mkdtempSync(join(tmpdir(), 'pfms-problems-'));
// The real cost has its own test in adminAuth.test.ts
const adminAuth = new AdminAuth(join(dir, 'admin.json'), { N: 2 ** 10, r: 8, p: 1 });
const open: WebSocket[] = [];
let context: WebSocketContext;
let base: string;
let phase = 'idle';
let robotEnabled = false;
let fixed = 0;

beforeAll(async () => {
  await adminAuth.setPassphrase('correct horse');
  /** Answers anything the server asks of the field with nothing much. */
  const idle = (own: Record<string, unknown>) =>
    new Proxy(own, { get: (target, key) => target[String(key)] ?? (() => ({})) });
  context = setupWebSocket({
    radioManager: idle({
      getStatusHistory: () => [],
      getTeamForStation: () => 1234,
    }) as unknown as RadioManager,
    matchEngine: idle({
      getState: () => ({ type: 'matchState', phase, connectedStations: {} }),
      isMatchActive: () => false,
      startMatch: () => appRefuse('Cannot ready slot2 in phase postMatch'),
    }) as unknown as MatchEngine,
    port: 0,
    trustedProxyMatcher: new CIDRMatcher(['127.0.0.0/8', '::ffff:127.0.0.0/104', '::1/128']),
    adminAuth,
    onStationTestModeStop: () => void Promise.reject(new Error('no such port')).catch(tellAsker("It didn't stop")),
    setup: {
      configStore: new SetupConfigStore(join(dir, 'setup.json')),
      robotEnabled: () => robotEnabled,
    } as unknown as Parameters<typeof setupWebSocket>[0]['setup'],
  });
  if (!context.server.listening) await new Promise(r => context.server.once('listening', r));
  base = `ws://127.0.0.1:${(context.server.address() as AddressInfo).port}/ws`;
});

/** Every test file shares the one list. */
beforeEach(() => problems.setGroup('', new Map()));

afterEach(() => {
  problems.clear('test');
});

afterAll(() => {
  for (const ws of open) ws.terminate();
  context.server.close();
  rmSync(dir, { recursive: true, force: true });
});

type Heard = { type?: string; error?: string; info?: string };

async function page(ip: string) {
  const ws = new WebSocket(base, { headers: { 'x-forwarded-for': ip } });
  open.push(ws);
  const heard: Heard[] = [];
  ws.on('message', raw => heard.push(JSON.parse(String(raw)) as Heard));
  await new Promise((res, rej) => {
    ws.once('open', res);
    ws.once('error', rej);
  });
  const until = async (found: () => boolean) => {
    while (!found()) await Bun.sleep(2);
  };
  const last = () => heard.filter(m => m.type === 'problemsState').at(-1) as ProblemsState | undefined;
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  const login = async () => {
    send({ type: 'adminLogin', passphrase: 'correct horse' });
    await until(() => last()?.full === true);
  };
  /** Wait for the answer to something only answered in order. */
  const settled = async () => {
    const from = heard.length;
    ws.send('not json');
    await until(() => heard.slice(from).some(m => m.error === 'Invalid JSON'));
  };
  return { heard, last, until, send, login, settled };
}

const raise = () =>
  problems.raise('test', {
    severity: 'critical',
    title: 'Broken',
    detail: 'Port eth9 is gone',
    resolve: { label: 'Fix it', run: () => void (fixed++, problems.clear('test')) },
  });

test('a page opened later still hears of a problem, and hears when it is over', async () => {
  raise();
  const admin = await page(FIELD_IP);
  await admin.login();
  expect(admin.last()?.problems).toMatchObject([{ id: 'test', detail: 'Port eth9 is gone', resolve: 'Fix it' }]);
  problems.clear('test');
  await admin.until(() => admin.last()?.problems.length === 0);
});

test('without an admin login there are no details, and from outside there is nothing', async () => {
  raise();
  const tablet = await page(FIELD_IP);
  await tablet.until(() => tablet.last()?.problems.length === 1);
  expect(tablet.last()).toMatchObject({ full: false });
  expect(JSON.stringify(tablet.last())).not.toContain('eth9');

  const visitor = await page(OUTSIDE);
  await visitor.settled();
  await Bun.sleep(300);
  expect(visitor.last()).toBeUndefined();
  expect(JSON.stringify(visitor.heard)).not.toContain('Broken');
});

test('only an admin can press the button', async () => {
  raise();
  const press = { type: 'resolveProblem', id: 'test' };
  const tablet = await page(FIELD_IP);
  tablet.send(press);
  await tablet.settled();
  expect(fixed).toBe(0);

  await tablet.login();
  tablet.send(press);
  await tablet.until(() => tablet.heard.some(m => m.info === 'Done'));
  expect(fixed).toBe(1);
  expect(problems.has('test')).toBe(false);
});

test('whoever asks for something that is refused hears why, and nobody else', async () => {
  const [one, other] = [await page(FIELD_IP), await page(FIELD_IP)];
  await one.login();
  one.send({ type: 'stationStartMatch' });
  await one.until(() => one.heard.some(m => m.error?.startsWith("Can't ready 1234 after the match has ended")));
  await other.settled();
  expect(other.heard.filter(m => m.error && m.error !== 'Invalid JSON')).toEqual([]);
});

test('work that fails later still answers whoever asked', async () => {
  const admin = await page(FIELD_IP);
  await admin.login();
  admin.send({ type: 'stationTestModeStop', station: 'slot1' });
  await admin.until(() => admin.heard.some(m => m.error === "It didn't stop: no such port"));
});

// Last: the hold outlives what caused it by half a minute.
test('pages hear that they must stay uncovered while a robot is enabled', async () => {
  const admin = await page(FIELD_IP);
  await admin.until(() => admin.last()?.hold === false);
  robotEnabled = true;
  await admin.until(() => admin.last()?.hold === true);
  robotEnabled = false;
  await Bun.sleep(600);
  expect(admin.last()?.hold).toBe(true);
});
