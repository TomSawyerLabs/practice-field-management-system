/** The wired display's page against the real server: who may say it is one,
 *  and what being on this computer gets it. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { AddressInfo } from 'node:net';
import CIDRMatcher from 'cidr-matcher';
import { WebSocket } from 'ws';
import type { AdminAuth } from './adminAuth.js';
import type { MatchEngine } from './matchEngine.js';
import type RadioManager from './radioManager.js';
import type { SetupConfigStore } from './setupConfigStore.js';
import type { CastReceiver, KioskState } from './types.js';
import { setupWebSocket } from './websocketServer.js';

type Reply = { type?: string; error?: string; receivers?: CastReceiver[] } & Record<string, unknown>;

/** Answers anything with a function that does nothing. */
const quiet = <T>(known: Record<string, unknown>): T =>
  new Proxy(known, { get: (target, key: string) => target[key] ?? (() => undefined) }) as T;

const kiosk = {
  on: true,
  name: 'Pit TV',
  connected: false,
  calls: [] as string[],
  tell: () => {},
  state: () => ({ type: 'kioskState', on: kiosk.on, name: kiosk.name }) as KioskState,
  onChange: (fn: () => void) => void (kiosk.tell = fn),
  setConnected: (connected: boolean) => void (kiosk.connected = connected),
  look: async () => {},
  restart: async () => void kiosk.calls.push('restart'),
  turnOff: async () => void kiosk.calls.push('turnOff'),
  turnOn: async (user: string, browser: string) => void kiosk.calls.push(`turnOn ${user} ${browser}`),
  rename: (name: string) => {
    kiosk.name = name;
    kiosk.tell();
  },
};

let server: ReturnType<typeof setupWebSocket>;
let base: string;
const open: WebSocket[] = [];

beforeAll(async () => {
  server = setupWebSocket({
    radioManager: quiet<RadioManager>({
      getStatusHistory: () => [],
      getReconfigureState: () => ({}),
      getPendingState: () => ({}),
      getLastLinkedTimestamps: () => ({}),
    }),
    matchEngine: quiet<MatchEngine>({ getState: () => ({ type: 'matchState', connectedStations: {} }) }),
    port: 0,
    trustedProxyMatcher: new CIDRMatcher(['127.0.0.0/8', '::ffff:127.0.0.0/104', '::1/128']),
    adminAuth: quiet<AdminAuth>({
      isConfigured: () => true,
      isLocked: () => false,
      validateToken: (token: string) => token === 'admin',
    }),
    setup: {
      configStore: quiet<SetupConfigStore>({ get: () => ({ settings: {}, steps: {} }) }),
      runProbe: () => new Promise(() => {}),
      kiosk,
    },
  });
  if (!server.server.listening) await new Promise(r => server.server.once('listening', r));
  base = `ws://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
});
afterAll(() => void server.server.close());
beforeEach(() => {
  kiosk.on = true;
  kiosk.name = 'Pit TV';
  kiosk.calls = [];
});
afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  while (kiosk.connected) await Bun.sleep(2);
});

async function page(path: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(base + path, { headers });
  open.push(ws);
  const replies: Reply[] = [];
  ws.on('message', raw => replies.push(JSON.parse(String(raw))));
  await new Promise(res => ws.once('open', res));
  const find = async (type: string, test = (_: Reply) => true) => {
    for (let i = 0; i < 500; i++) {
      const found = replies.filter(r => r.type === type && test(r)).pop();
      if (found) return found;
      await Bun.sleep(2);
    }
    throw new Error(`no ${type}`);
  };
  return { ws, replies, find, send: (msg: object) => ws.send(JSON.stringify(msg)) };
}
const REGISTER = { type: 'castReceiverRegister', name: 'Scoreboard', swapped: false };
const wiredIn = (r: Reply) => !!r.receivers?.some(x => x.wired);

describe('the wired display', () => {
  test('is listed under its own name, and can be set like any other', async () => {
    const tv = await page('/ws/scores');
    const admin = await page('/ws');
    tv.send({ ...REGISTER, wired: true });
    const { receivers } = await admin.find('castReceiverList', wiredIn);
    expect(receivers).toEqual([
      expect.objectContaining({ name: 'Pit TV', wired: true, swapped: false, muted: false, view: 'scoreboard' }),
    ]);
    expect(kiosk.connected).toBe(true);
    // Also for a page that opens later
    await (await page('/ws')).find('castReceiverList', wiredIn);

    admin.send({ type: 'adminCheckAuth', token: 'admin' });
    admin.send({ type: 'castReceiverMute', receiverId: receivers![0].id, muted: true });
    expect(await tv.find('castReceiverMute')).toMatchObject({ muted: true });
    admin.send({ type: 'kioskRename', name: 'Warehouse TV' });
    await admin.find('castReceiverList', r => r.receivers?.[0]?.name === 'Warehouse TV');

    tv.ws.close();
    while (kiosk.connected) await Bun.sleep(2);
  });

  test('only this computer can say it is the one', async () => {
    const other = await page('/ws/scores', { 'x-forwarded-for': '10.0.100.20' });
    other.send({ ...REGISTER, wired: true });
    other.send(REGISTER); // a TV like any other, so there is an answer to wait for
    await other.find('castReceiverId');
    expect(other.replies.filter(r => r.type === 'castReceiverId')).toHaveLength(1);
    expect(kiosk.connected).toBe(false);
  });

  test('not while kiosk mode is off', async () => {
    kiosk.on = false;
    const tv = await page('/ws/scores');
    tv.send({ ...REGISTER, wired: true });
    tv.send(REGISTER);
    await tv.find('castReceiverId');
    expect(kiosk.connected).toBe(false);
  });

  test('being on this computer makes nobody an admin', async () => {
    const tv = await page('/ws');
    for (const msg of [
      { type: 'kioskWatch' },
      { type: 'kioskTurnOn', user: 'x', browser: 'chrome' },
      { type: 'kioskTurnOff' },
      { type: 'kioskRestart' },
      { type: 'kioskRename', name: 'x' },
      { type: 'updateSetupSettings', settings: {} },
    ]) {
      tv.send(msg);
    }
    while (tv.replies.filter(r => r.error === 'Admin authentication required').length < 6) await Bun.sleep(2);
    expect(tv.replies.some(r => r.type === 'kioskState')).toBe(false);
    expect(kiosk.calls).toEqual([]);
  });

  test('an admin who asks is kept up to date; nobody else hears of it', async () => {
    const admin = await page('/ws');
    const other = await page('/ws');
    admin.send({ type: 'adminCheckAuth', token: 'admin' });
    admin.send({ type: 'kioskWatch' });
    expect(await admin.find('kioskState')).toMatchObject({ on: true });
    kiosk.on = false;
    kiosk.tell();
    await admin.find('kioskState', r => r.on === false);
    admin.send({ type: 'kioskTurnOn', user: 'pfms-kiosk', browser: 'chrome' });
    while (kiosk.calls.length === 0) await Bun.sleep(2);
    expect(kiosk.calls).toEqual(['turnOn pfms-kiosk chrome']);
    expect(other.replies.some(r => r.type === 'kioskState')).toBe(false);
  });
});
