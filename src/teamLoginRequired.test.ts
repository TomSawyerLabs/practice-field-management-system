import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import CIDRMatcher from 'cidr-matcher';
import { WebSocket } from 'ws';
import { AdminAuth } from './adminAuth.js';
import type { MatchEngine } from './matchEngine.js';
import { MatchQueue } from './matchQueue.js';
import type RadioManager from './radioManager.js';
import { RobotAccess } from './robotAccess.js';
import { SetupConfigStore } from './setupConfigStore.js';
import { TeamAuth } from './teamAuth.js';
import { TeamLinkStore } from './teamLinkStore.js';
import type { SetupProbeState, StationName, TeamAuthAdminState } from './types.js';
import { setupWebSocket, type WebSocketContext } from './websocketServer.js';

// The field-wide "robots take a team login" setting, over a real socket. The
// firewall it turns on is teamLock.test.ts's; the HTTP half teamAuthApi.test.ts's.

const LAPTOP_IP = '10.55.65.9';
const ADMIN_IP = '10.55.65.20';
const PASSPHRASE = 'correct horse';
/** The slow hash is not what these tests are about. */
const CHEAP_HASH = { N: 2, r: 1, p: 1 };

type Reply = { type?: string; error?: string; details?: string } & Record<string, unknown>;

describe('a field that requires team logins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pfms-login-required-'));
  const stations: Partial<Record<StationName, number>> = {};
  const engineCalls: string[] = [];
  const driven: string[] = [];
  const open: WebSocket[] = [];
  const queue = new MatchQueue(join(dir, 'queue.json'));
  const teamLinks = new TeamLinkStore({ filePath: join(dir, 'links.json') });
  const config = new SetupConfigStore(join(dir, 'setup.json'));
  const teamAuth = new TeamAuth(join(dir, 'teams.json'));
  const robotAccess = new RobotAccess({
    auth: teamAuth,
    loginRequired: () => config.get().settings.teamLoginRequired ?? false,
    ownerOf: t => teamLinks.teamFor(t),
  });
  let adminAuth: AdminAuth;
  let lockAvailable = true;
  let context: WebSocketContext;
  let url: string;

  beforeAll(async () => {
    const ignore = () => () => {};
    context = setupWebSocket({
      radioManager: {
        addStatusListener: ignore,
        addPendingCommitListener: ignore,
        addLastLinkedListener: ignore,
        addReconfigureListener: ignore,
        getStatusHistory: () => [],
        getPendingState: () => ({}),
        getLastLinkedTimestamps: () => ({}),
        getReconfigureState: () => ({ type: 'radioReconfigure', active: false, expectedMs: 40_000, changes: [] }),
        getTeamForStation: (s: StationName) => stations[s] ?? null,
        getStationConfig: () => undefined,
      } as unknown as RadioManager,
      matchEngine: new Proxy({} as MatchEngine, {
        get: (_, key) => {
          if (key === 'getState') return () => ({ type: 'matchState', connectedStations: {} });
          if (key === 'isMatchActive') return () => false;
          if (key === 'addStateListener') return ignore;
          return () => void engineCalls.push(String(key));
        },
      }),
      port: 0,
      trustedProxyMatcher: new CIDRMatcher(['127.0.0.0/8', '::ffff:127.0.0.0/104', '::1/128']),
      adminAuth: new Proxy({} as AdminAuth, {
        get: (_, key: keyof AdminAuth) => {
          const member = adminAuth[key];
          return typeof member === 'function' ? (member as () => unknown).bind(adminAuth) : member;
        },
      }),
      teamAuth,
      robotAccess,
      teamLinks,
      teamLockInfo: () => ({ idleMs: 24 * 3600_000, available: lockAvailable }),
      onDriveAction: async (ip: string, station: StationName | null) => void driven.push(`${ip} ${station}`),
      setup: {
        configStore: config,
        runProbe: async () => ({ type: 'setupProbe', steps: [] }) as unknown as SetupProbeState,
        queue: { store: queue, setupNext: async () => ({ ok: true }) as never },
      },
    });
    if (!context.server.listening) await new Promise(r => context.server.once('listening', r));
    url = `ws://127.0.0.1:${(context.server.address() as AddressInfo).port}/ws`;
  });

  afterAll(() => {
    for (const ws of open) ws.terminate();
    context.server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    for (const s of Object.keys(stations)) delete stations[s as StationName];
    stations.slot2 = 1678;
    lockAvailable = true;
    for (const team of Object.keys(teamAuth.allStatus())) teamAuth.reset(Number(team));
    teamLinks.unlink(9978);
    adminAuth = new AdminAuth(join(dir, `admin-${Math.random()}.json`), CHEAP_HASH);
    await adminAuth.setPassphrase(PASSPHRASE);
    config.updateSettings({ teamLoginRequired: true });
    queue.updateSettings({ lineAccess: 'anyone' });
    engineCalls.length = 0;
    driven.length = 0;
  });

  async function client(ip: string) {
    const ws = new WebSocket(url, { headers: { 'x-forwarded-for': ip } });
    open.push(ws);
    const replies: Reply[] = [];
    ws.on('message', raw => replies.push(JSON.parse(String(raw)) as Reply));
    await new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    const until = async (wanted: (r: Reply) => boolean, from: number) => {
      for (;;) {
        const found = replies.slice(from).find(wanted);
        if (found) return found;
        await Bun.sleep(2);
      }
    };
    /** The error this message got, if any: the server answers in order. */
    const refusedFor = async (msg: object) => {
      const from = replies.length;
      ws.send(JSON.stringify(msg));
      ws.send('not json');
      await until(r => r.error === 'Invalid JSON', from);
      const r = replies.slice(from).find(r => r.error && r.error !== 'Invalid JSON');
      return r && [r.error, r.details].filter(Boolean).join(': ');
    };
    const ask = async (msg: object, type: string) => {
      const from = replies.length;
      ws.send(JSON.stringify(msg));
      return until(r => r.type === type, from);
    };
    await refusedFor({ type: 'nothing' });
    return { refusedFor, ask, replies };
  }

  async function admin() {
    const c = await client(ADMIN_IP);
    expect((await c.ask({ type: 'adminLogin', passphrase: PASSPHRASE }, 'adminAuthResult')).authenticated).toBe(true);
    return c;
  }

  const prefs = (team: number) => ({ type: 'teamPrefsSet', team, nudge: { slack: true } });

  test('a team with no password is told where to get one, instead of being open to all', async () => {
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor(prefs(1678))).toBe(
      "Every team has to log in at this field. Get Team 1678's password from a field admin first.",
    );
    config.updateSettings({ teamLoginRequired: false });
    expect(await laptop.refusedFor(prefs(1678))).toBeUndefined();
  });

  test('stops, and readying up, stay open to everyone', async () => {
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor({ type: 'adminGlobalEStop' })).toBeUndefined();
    expect(await laptop.refusedFor({ type: 'stationReady', station: 'slot2', ready: true })).toBeUndefined();
  });

  test("an admin's password for a team goes to that admin alone", async () => {
    const watcher = await admin();
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor({ type: 'teamAuthIssue', team: 1678 })).toBe('Admin authentication required');
    expect(teamAuth.hasPassword(1678)).toBe(false);

    const asker = await admin();
    const issued = await asker.ask({ type: 'teamAuthIssue', team: 1678 }, 'teamAuthIssued');
    expect(issued.team).toBe(1678);
    expect((await teamAuth.login(1678, issued.password as string, 'x', LAPTOP_IP)).ok).toBe(true);
    await Promise.all([watcher, laptop].map(c => c.refusedFor({ type: 'nothing' })));
    for (const other of [watcher, laptop]) {
      expect(other.replies.some(r => r.type === 'teamAuthIssued')).toBe(false);
      expect(JSON.stringify(other.replies)).not.toContain(issued.password as string);
    }
  });

  test("a spare robot's number can't be given a password", async () => {
    const asker = await admin();
    const from = asker.replies.length;
    await asker.refusedFor({ type: 'teamAuthIssue', team: 9978 });
    while (!asker.replies.slice(from).some(r => r.error?.includes('spare robot'))) await Bun.sleep(2);
    expect(teamAuth.hasPassword(9978)).toBe(false);
  });

  test('a laptop that may not reach the robot may not drive it', async () => {
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor({ type: 'drive', station: 'slot2' })).toContain(
      "Only Team 1678's logged-in laptops can drive this robot",
    );
    expect(driven).toEqual([]);
  });

  test("a spare that's another team's today can't be taken by linking it to your own", async () => {
    await teamAuth.setPassword(1678, 'gearbox42!');
    const mine = await teamAuth.setPassword(254, 'cheesypoofs');
    if (!mine || !('token' in mine)) throw new Error('set failed');
    teamLinks.link(9978, 1678, 'staff');

    const laptop = await client(LAPTOP_IP);
    await laptop.ask({ type: 'teamAuth', team: 254, token: mine.token }, 'teamAuthResult');
    const move = { type: 'linkTeam', robotTeam: 9978, team: 254 };
    expect(await laptop.refusedFor(move)).toContain('Team 1678 has a password');
    expect(teamLinks.teamFor(9978)).toBe(1678);
    // The same when teams choose for themselves.
    config.updateSettings({ teamLoginRequired: false });
    expect(await laptop.refusedFor(move)).toContain('Team 1678 has a password');
  });

  test('a spare nobody has linked has no settings to change', async () => {
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor(prefs(9978))).toBe("9978 is a spare robot's number. Link it to its team first.");
  });

  test('a team with no password can still get in line', async () => {
    queue.updateSettings({ lineAccess: 'team', lineOpen: true });
    const laptop = await client(LAPTOP_IP);
    expect(await laptop.refusedFor({ type: 'queueJoinLine', team: 1678 })).toBeUndefined();
    expect(queue.getState().line.map(l => l.team)).toEqual([1678]);
    // One with a password takes its login, as it did before.
    await teamAuth.setPassword(254, 'cheesypoofs');
    expect(await laptop.refusedFor({ type: 'queueJoinLine', team: 254 })).toContain('Team 254 has a password');
  });

  test("a page is told which robots its device can't reach, and when that changes", async () => {
    const laptop = await client(LAPTOP_IP);
    const shutOut = () => laptop.replies.filter(r => r.type === 'routePreferenceState').at(-1)?.shutOut;
    expect(shutOut()).toEqual(['slot2']);

    const set = await teamAuth.setPassword(1678, 'gearbox42!');
    if (!set || !('token' in set)) throw new Error('set failed');
    teamAuth.bindAddress(1678, set.device.id, LAPTOP_IP);
    await laptop.refusedFor({ type: 'nothing' });
    expect(shutOut()).toEqual([]);
  });

  test('/admin sees who still needs a password, and unlinked spares', async () => {
    Object.assign(stations, { slot1: 254, slot3: 9978 });
    await teamAuth.setPassword(254, 'cheesypoofs');
    const c = await admin();
    const state = (await c.ask({ type: 'teamAuthAdminGet' }, 'teamAuthAdmin')) as unknown as TeamAuthAdminState;
    expect(state).toMatchObject({
      loginRequired: true,
      passphraseSet: true,
      needPassword: [1678],
      unlinkedSpares: [9978],
    });
  });

  test('pages see every team with a password as locked', async () => {
    await teamAuth.setPassword(1678, 'gearbox42!');
    const c = await client(LAPTOP_IP);
    const status = c.replies.filter(r => r.type === 'teamAuthStatus').at(-1);
    expect(status).toMatchObject({ loginRequired: true, teams: { 1678: { passwordSet: true, lock: true } } });
  });

  describe('turning it on', () => {
    const turnOn = { type: 'updateSetupSettings', settings: { teamLoginRequired: true } };
    beforeEach(() => void config.updateSettings({ teamLoginRequired: false }));

    test('works for an admin on a field with a passphrase and team VLANs', async () => {
      const c = await admin();
      expect(await c.refusedFor(turnOn)).toBeUndefined();
      expect(robotAccess.loginRequired()).toBe(true);
    });

    test('takes an admin login', async () => {
      const laptop = await client(LAPTOP_IP);
      expect(await laptop.refusedFor(turnOn)).toBe('Admin authentication required');
      expect(robotAccess.loginRequired()).toBe(false);
    });

    test('is refused on a field with no passphrase, where anyone could undo it', async () => {
      adminAuth = new AdminAuth(join(dir, `none-${Math.random()}.json`), CHEAP_HASH);
      const c = await client(ADMIN_IP);
      expect(await c.refusedFor(turnOn)).toContain('Set an admin passphrase first');
      expect(robotAccess.loginRequired()).toBe(false);
    });

    test("is refused where pFMS doesn't manage the VLANs, which would only look safe", async () => {
      lockAvailable = false;
      const c = await admin();
      expect(await c.refusedFor(turnOn)).toContain("doesn't manage the team VLANs");
      expect(robotAccess.loginRequired()).toBe(false);
    });

    test('undoing it is never refused', async () => {
      config.updateSettings({ teamLoginRequired: true });
      lockAvailable = false;
      const c = await admin();
      expect(
        await c.refusedFor({ type: 'updateSetupSettings', settings: { teamLoginRequired: false } }),
      ).toBeUndefined();
      expect(robotAccess.loginRequired()).toBe(false);
    });
  });
});
