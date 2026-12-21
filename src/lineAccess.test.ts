import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import CIDRMatcher from 'cidr-matcher';
import { WebSocket } from 'ws';
import { AdminAuth } from './adminAuth.js';
import { LoginLimiter } from './loginLimiter.js';
import type { MatchEngine } from './matchEngine.js';
import { MatchQueue } from './matchQueue.js';
import type RadioManager from './radioManager.js';
import { SetupConfigStore } from './setupConfigStore.js';
import { TeamAuth } from './teamAuth.js';
import { setupWebSocket, type WebSocketContext } from './websocketServer.js';
import { isLineMessage, isOpenToOutsiders, messageTypes } from './wsAccess.js';

/** Who may see and change the match line, on a stand-in server: a real queue
 *  and logins, no radio and no field. */
describe('the match line', () => {
  const FIELD_IP = '10.55.65.20';
  const PHONE = '203.0.113.7';
  const OFF_SITE = 'This only works from the field network';

  const dir = mkdtempSync(join(tmpdir(), 'pfms-line-'));
  const queue = new MatchQueue(join(dir, 'queue.json'));
  // The real cost has its own test in adminAuth.test.ts
  const adminAuth = new AdminAuth(join(dir, 'admin.json'), { N: 2 ** 10, r: 8, p: 1 });
  const passwords = new Set<number>();
  const teamAuth = new Proxy(new TeamAuth(join(dir, 'team.json')), {
    get: (target, key) => {
      if (key === 'hasPassword') return (team: number) => passwords.has(team);
      const member = target[key as keyof TeamAuth];
      return typeof member === 'function' ? (member as () => unknown).bind(target) : member;
    },
  });
  const open: WebSocket[] = [];
  let context: WebSocketContext;
  let base: string;
  let lineChanges: LoginLimiter;

  beforeAll(async () => {
    await adminAuth.setPassphrase('correct horse');
    /** Answers anything the server asks of the field with nothing much. */
    const idle = (own: Record<string, unknown>) =>
      new Proxy(own, { get: (target, key) => target[String(key)] ?? (() => ({})) });
    context = setupWebSocket({
      radioManager: idle({ getStatusHistory: () => [], getTeamForStation: () => null }) as unknown as RadioManager,
      matchEngine: idle({
        getState: () => ({ type: 'matchState', connectedStations: {} }),
        isMatchActive: () => false,
      }) as unknown as MatchEngine,
      port: 0,
      trustedProxyMatcher: new CIDRMatcher(['127.0.0.0/8', '::ffff:127.0.0.0/104', '::1/128']),
      adminAuth,
      teamAuth,
      strangerLineChanges: { take: (address: string) => lineChanges.take(address) } as LoginLimiter,
      setup: {
        configStore: new SetupConfigStore(join(dir, 'setup.json')),
        queue: { store: queue },
      } as unknown as Parameters<typeof setupWebSocket>[0]['setup'],
    });
    if (!context.server.listening) await new Promise(r => context.server.once('listening', r));
    base = `ws://127.0.0.1:${(context.server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    for (const ws of open) ws.terminate();
    context.server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    lineChanges = new LoginLimiter(Date.now, { perAddress: 3, overall: 100 });
    passwords.clear();
    for (const { team } of queue.getState().line) queue.leaveLine(team);
    queue.clear();
    queue.setGuestWifi(null);
    queue.updateSettings({ lineOpen: true, lineAccess: 'anyone', online: false });
  });

  type Heard = { type?: string; error?: string; line?: { team: number }[]; wifi?: object | null };

  async function page(ip: string, path = '/ws') {
    const ws = new WebSocket(base + path, { headers: { 'x-forwarded-for': ip } });
    open.push(ws);
    const heard: Heard[] = [];
    ws.on('message', raw => heard.push(JSON.parse(String(raw))));
    await new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    const until = async (found: () => boolean) => {
      while (!found()) await Bun.sleep(2);
    };
    /** Send, and return what came back by the time the server got to it. */
    const send = async (msg: object) => {
      const from = heard.length;
      ws.send(JSON.stringify(msg));
      ws.send('not json');
      await until(() => heard.slice(from).some(m => m.error === 'Invalid JSON'));
      return heard.slice(from).filter(m => m.error !== 'Invalid JSON');
    };
    const last = (type: string) => heard.filter(m => m.type === type).at(-1);
    const login = async () => {
      ws.send(JSON.stringify({ type: 'adminLogin', passphrase: 'correct horse' }));
      await until(() => !!last('adminAuthResult'));
    };
    const settled = () => send({ type: 'dsClientDismiss' });
    if (path === '/ws') await settled();
    return { send, heard, last, until, login, settled };
  }

  const inLine = () => queue.getState().line.map(l => l.team);
  const joining = (team: number) => ({ type: 'queueJoinLine', team });
  const leaving = (team: number) => ({ type: 'queueLeaveLine', team });

  test('on the field network anyone may join and leave, until staff lock it', async () => {
    const tablet = await page(FIELD_IP);
    await tablet.send(joining(1234));
    await tablet.send(joining(9));
    await tablet.send(leaving(9));
    expect(inLine()).toEqual([1234]);

    queue.updateSettings({ lineAccess: 'staff' });
    expect(JSON.stringify(await tablet.send(leaving(1234)))).toContain('Field staff are running the line');
    expect(JSON.stringify(await tablet.send(joining(9)))).toContain('Field staff are running the line');
    expect(inLine()).toEqual([1234]);
  });

  test('locked, whoever runs the queue still can', async () => {
    queue.updateSettings({ lineAccess: 'staff' });
    const staff = await page(FIELD_IP);
    await staff.login();
    await staff.send(joining(1234));
    expect(inLine()).toEqual([1234]);
  });

  test('with team logins, a team with a password needs it and others do not', async () => {
    passwords.add(1234);
    queue.updateSettings({ lineAccess: 'team' });
    const tablet = await page(FIELD_IP);
    expect(JSON.stringify(await tablet.send(joining(1234)))).toContain('Team 1234 has a password');
    await tablet.send(joining(9));
    expect(inLine()).toEqual([9]);
  });

  test('a team number has at most five digits', async () => {
    const tablet = await page(FIELD_IP);
    await tablet.send(joining(100_000));
    expect(inLine()).toEqual([]);
  });

  test('off the field network there is no queue and no joining until staff put it online', async () => {
    const phone = await page(PHONE);
    const scores = await page(PHONE, '/ws/scores');
    expect(phone.last('queueOffSite')).toBeDefined();
    expect((await phone.send(joining(1234)))[0].error).toBe(OFF_SITE);
    queue.joinLine(9);
    await phone.settled();
    expect(phone.last('queueState')).toBeUndefined();

    queue.add({ red: [1], blue: [2], notes: 'for staff only' });
    queue.updateSettings({ online: true });
    await phone.send(joining(1234));
    await phone.settled();
    expect(phone.last('queueState')?.line?.map(l => l.team)).toEqual([9, 1234]);
    await scores.until(() => scores.last('queueState')?.line?.length === 2);
    for (const outside of [phone, scores]) expect(JSON.stringify(outside.heard)).not.toContain('for staff only');

    // Off again takes it down from the pages showing it
    queue.updateSettings({ online: false });
    await phone.settled();
    expect(phone.heard.filter(m => m.type?.startsWith('queue')).at(-1)?.type).toBe('queueOffSite');
    expect((await phone.send(leaving(9)))[0].error).toBe(OFF_SITE);
  });

  test('being online opens nothing else to the internet', async () => {
    queue.updateSettings({ online: true });
    const phone = await page(PHONE);
    for (const type of messageTypes().filter(t => !isOpenToOutsiders(t) && !isLineMessage(t))) {
      expect((await phone.send({ type, team: 1, station: 'slot1' }))[0]?.error, type).toBe(OFF_SITE);
    }
    context.broadcast({ type: 'radioStatus' });
    context.broadcast({ type: 'matchState' });
    await phone.settled();
    expect([...new Set(phone.heard.map(m => m.type).filter(Boolean))].sort()).toEqual(['queueState', 'serverInfo']);
  });

  test('changes from the internet are limited, and the lock holds there too', async () => {
    queue.updateSettings({ online: true });
    const phone = await page(PHONE);
    for (const team of [1, 2, 3]) await phone.send(joining(team));
    expect(JSON.stringify(await phone.send(joining(4)))).toContain('Too many changes');
    expect(inLine()).toEqual([1, 2, 3]);

    queue.updateSettings({ lineAccess: 'staff' });
    const other = await page('203.0.113.8');
    expect(JSON.stringify(await other.send(leaving(1)))).toContain('Field staff are running the line');
    expect(inLine()).toEqual([1, 2, 3]);
  });

  test('the guest Wi-Fi goes only to pages on the field network', async () => {
    queue.updateSettings({ online: true });
    const tablet = await page(FIELD_IP);
    const phone = await page(PHONE);
    const scores = await page(FIELD_IP, '/ws/scores');
    expect(tablet.last('guestWifiState')?.wifi).toBeNull();

    const save = { type: 'queueGuestWifi', wifi: { ssid: 'Shop Guest', password: 'open sesame' } };
    expect((await tablet.send(save))[0].error).toBe('Admin authentication required');
    const staff = await page(FIELD_IP);
    await staff.login();
    await staff.send(save);
    await tablet.settled();
    expect(tablet.last('guestWifiState')?.wifi).toEqual(save.wifi);

    queue.joinLine(5);
    await phone.settled();
    await scores.until(() => scores.last('queueState')?.line?.length === 1);
    for (const outside of [phone, scores]) expect(JSON.stringify(outside.heard)).not.toContain('open sesame');
  });
});
