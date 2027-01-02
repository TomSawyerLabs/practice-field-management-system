import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import CIDRMatcher from 'cidr-matcher';
import { WebSocket } from 'ws';
import { AdminAuth } from './adminAuth.js';
import { ExternalAccessStore } from './externalAccessStore.js';
import { LoginLimiter } from './loginLimiter.js';
import { OperatorAuth } from './operatorAuth.js';
import { TeamAuth } from './teamAuth.js';
import { TeamLinkStore } from './teamLinkStore.js';
import { TeamAccessRequests } from './teamAccessRequests.js';
import type { HostnameResolver } from './hostnameResolver.js';
import type { MatchEngine } from './matchEngine.js';
import type RadioManager from './radioManager.js';
import type { TimelineSnapshot } from './timeline/store.js';
import { setupWebSocket, type WebSocketContext } from './websocketServer.js';
import { accessOf, dsClientMatch, isCrossSite, isOpenToOutsiders, messageTypes, teamsOfMessage } from './wsAccess.js';

const SRC = __dirname;
const FRONTEND = join(SRC, '..', 'frontend', 'src');

describe('dsClientMatch', () => {
  const connected = { slot2: { ip: '10.16.78.5' } };

  test('an address match is certain', () => {
    expect(dsClientMatch('10.16.78.5', connected, {})).toEqual({ station: 'slot2', by: 'ip' });
  });

  test("a laptop's other interface matches on hostname, whatever the case", () => {
    const hostnames = { '10.16.78.5': 'TEAM1678-DS', '10.55.65.9': 'team1678-ds' };
    expect(dsClientMatch('10.55.65.9', connected, hostnames)).toEqual({ station: 'slot2', by: 'hostname' });
  });

  test('an address beats a hostname on another station', () => {
    const both = { slot1: { ip: '10.1.1.5' }, slot2: { ip: '10.2.2.5' } };
    const hostnames = { '10.1.1.5': 'ds', '10.2.2.5': 'ds' };
    expect(dsClientMatch('10.2.2.5', both, hostnames)).toEqual({ station: 'slot2', by: 'ip' });
  });

  test('other devices do not match, nor do unnamed ones', () => {
    expect(dsClientMatch('10.55.65.9', connected, { '10.55.65.9': 'phone' })).toBeNull();
    expect(dsClientMatch('10.55.65.9', connected, {})).toBeNull();
    expect(dsClientMatch('unknown', connected, {})).toBeNull();
  });
});

describe('isCrossSite', () => {
  test('a tool with no Origin is judged on its address', () => {
    expect(isCrossSite({ host: 'pfms.example' })).toBe(false);
  });

  test("the field's own names, by any port or case", () => {
    expect(isCrossSite({ origin: 'http://pfms.example', host: 'pfms.example' })).toBe(false);
    expect(isCrossSite({ origin: 'http://PFMS.example:8080', host: 'pfms.example:9005' })).toBe(false);
    expect(isCrossSite({ origin: 'https://pfms.tomsawyerlabs.com', host: 'pfms.tomsawyerlabs.com' })).toBe(false);
    expect(isCrossSite({ origin: 'http://[::1]:5173', host: '[::1]:9005' })).toBe(false);
  });

  test('a proxy that rewrites Host', () => {
    const headers = { origin: 'http://pfms.example', host: 'localhost:9005' };
    expect(isCrossSite(headers)).toBe(true);
    expect(isCrossSite({ ...headers, 'x-forwarded-host': 'pfms.example' })).toBe(false);
    expect(isCrossSite({ ...headers, 'x-forwarded-host': 'pfms.example, other' })).toBe(false);
  });

  test('anything else', () => {
    expect(isCrossSite({ origin: 'https://evil.example', host: 'pfms.example' })).toBe(true);
    expect(isCrossSite({ origin: 'https://pfms.example.evil.example', host: 'pfms.example' })).toBe(true);
    expect(isCrossSite({ origin: 'null', host: 'pfms.example' })).toBe(true);
    expect(isCrossSite({ origin: 'http://pfms.example' })).toBe(true);
  });
});

describe('the access table', () => {
  test('a message nobody classified is refused', () => {
    expect(accessOf('somethingNew')).toBe('adminOnly');
    expect(accessOf(undefined)).toBe('adminOnly');
    expect(accessOf('constructor')).toBe('adminOnly');
  });

  test('every message the server handles has been classified', () => {
    const server = readFileSync(join(SRC, 'websocketServer.ts'), 'utf8');
    const types = readFileSync(join(SRC, 'types.ts'), 'utf8');
    const guards = new Set([...server.matchAll(/\bis[A-Z]\w+(?=\(data\b)/g)].map(m => m[0]));
    guards.delete('isScoreboardView'); // a field of castReceiverRegister
    expect(guards.size).toBeGreaterThan(100);
    // Guards name their type as a quoted literal, or as `case` labels.
    const unclassified: string[] = [];
    for (const guard of guards) {
      const start = types.indexOf(`export function ${guard}(`);
      const body = types.slice(start, types.indexOf('\n}\n', start));
      const literals = [...body.matchAll(/(?:(?:type|\.type) (?:!==|===) |case |in )'(\w+)'/g)].map(m => m[1]);
      expect(literals.length, guard).toBeGreaterThan(0);
      for (const type of literals) {
        if (accessOf(type) === 'adminOnly' && !ADMIN_ONLY.has(type)) unclassified.push(`${guard}: ${type}`);
      }
    }
    expect(unclassified).toEqual([]);
  });

  /** The ones that really are `adminOnly`, to tell them from unclassified. */
  const ADMIN_ONLY = new Set([
    'saveSlackConfig',
    'teamAuthIssue',
    'adminPushSubscribe',
    'adminPushUnsubscribe',
    'operatorSetCode',
    'operatorRevokeDevice',
    'createExternalAccessToken',
    'revokeExternalAccessToken',
    'saveAudioDeviceConfig',
    'testAudioDevice',
    'refreshAudioDevices',
    'clearMatchHistory',
    'deleteRecording',
    'deleteRecordingsBefore',
    'captureTimelapseFrame',
    'renderTimelapse',
    'testTimelapseLights',
    'deleteTimelapseRender',
    'gameUpload',
    'gameDelete',
  ]);
});

/** Every `useBackend` export a page's code imports, following relative imports. */
function backendImports(root: string): Set<string> {
  const seen = new Set<string>();
  const names = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    for (const [, imported, path] of source.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s+'(\.[^']+)'/g)) {
      const target = resolve(dirname(file), path.replace(/\.js$/, ''));
      if (target.endsWith(join('hooks', 'useBackend'))) {
        for (const m of imported.matchAll(/\b\w+\b/g)) names.add(m[0]);
        continue;
      }
      if (!target.startsWith(FRONTEND)) continue;
      const found = ['.tsx', '.ts'].map(ext => target + ext).find(existsSync);
      if (found) walk(found);
    }
  };
  walk(root);
  return names;
}

/** What each `useBackend` export sends, by the `type:` literals in its body. */
function sentByExport(): Map<string, string[]> {
  const source = readFileSync(join(FRONTEND, 'hooks', 'useBackend.ts'), 'utf8');
  const parts = source.split(/^export (?:async )?function /m).slice(1);
  return new Map(
    parts.map(part => [part.match(/^\w+/)![0], [...part.split(/^}/m)[0].matchAll(/\btype: '(\w+)'/g)].map(m => m[1])]),
  );
}

const OPEN_TIERS = new Set(['anyone', 'team']);

describe('pages with no login', () => {
  const sent = sentByExport();
  const sends = (root: string) =>
    [...backendImports(join(FRONTEND, 'roots', root))].flatMap(name => sent.get(name) ?? []);

  test('the walk really finds what a team page sends', () => {
    expect(sends('control.tsx')).toEqual(expect.arrayContaining(['stationReady', 'portBridge', 'drive']));
  });

  // Imported along the way, but in parts these pages never render. A new entry
  // here should be a surprise.
  const importedNotRendered = new Set([
    'updateMatchConfig', // MatchTimeline's editor: these pages pass `progress` or `readOnly`
    'applyConfig', // PendingRadioChangesPanel: these pages use only that file's text helpers
    'cancelPendingChange', // the same panel
    // The list of problems: with `problems="team"` the page gets only its text for teams
    'resolveProblem',
    'adminRestart',
    'installHostTools',
    'installSystemdService',
  ]);
  const gated = (root: string) => [
    ...new Set(sends(root).filter(t => !OPEN_TIERS.has(accessOf(t)) && !importedNotRendered.has(t))),
  ];

  // `team` is open too, until a team sets a password, and then a login for
  // that team is all it takes: a Driver Station laptop can log in like any.
  test('a team page, which a Driver Station runs, sends nothing gated', () => {
    expect(gated('control.tsx')).toEqual([]);
  });

  test('the match line page sends nothing gated', () => {
    expect(sends('line.tsx')).toEqual(expect.arrayContaining(['queueJoinLine', 'queueLeaveLine']));
    expect(gated('line.tsx')).toEqual([]);
  });

  test('the scoreboard sends nothing gated', () => {
    expect(gated('scores.tsx')).toEqual([]);
  });

  test('what any page sends on connecting is open from the internet', () => {
    const source = readFileSync(join(FRONTEND, 'hooks', 'useBackend.ts'), 'utf8');
    const onOpen = source.slice(source.indexOf('nws.onopen'), source.indexOf('nws.onerror'));
    const types = [...onOpen.matchAll(/\btype: '(\w+)'/g)].map(m => m[1]);
    expect(types.length).toBeGreaterThan(2);
    expect(types.filter(t => !isOpenToOutsiders(t))).toEqual([]);
  });

  test('the public match pages send nothing over the socket', () => {
    // The walk reaches MatchVideoCard, but formatBytes is all they take from it.
    for (const page of ['MatchSummaryPage', 'PracticeDayPage']) {
      const source = readFileSync(join(FRONTEND, 'components', `${page}.tsx`), 'utf8');
      expect(source).toContain("import { formatBytes } from './MatchVideoCard';");
      expect(source).not.toContain('useBackend');
    }
  });

  test('the login page sends only what a visitor keeps, but for claiming the field', () => {
    const names = backendImports(join(FRONTEND, 'components', 'AdminAuthGate.tsx'));
    const types = [...names].flatMap(name => sent.get(name) ?? []);
    expect(types.filter(t => !isOpenToOutsiders(t))).toEqual(['adminSetPassphrase']);
  });
});

// Tests log in over and over; the real cost has its own test in adminAuth.test.ts.
const CHEAP_HASH = { N: 2 ** 10, r: 8, p: 1 };

// A stand-in server: no radio, no Driver Station packets, nothing leaves this
// process. The stubs record what reached them.
describe('the WebSocket gate', () => {
  const DS_IP = '10.16.78.5';
  const SAME_NAME_IP = '10.55.65.9';
  const STAFF_IP = '10.55.65.20';

  const authDir = mkdtempSync(join(tmpdir(), 'pfms-ws-access-'));
  let adminAuth = new AdminAuth(join(authDir, 'unused.json'), CHEAP_HASH);
  let operatorAuth = new OperatorAuth(join(authDir, 'unused-operator.json'));
  let teamAuth = new TeamAuth(join(authDir, 'unused-team.json'));
  // One for the server's life: it subscribes to changes once.
  const teamRequests = new TeamAccessRequests();
  const externalAccess = new ExternalAccessStore(join(authDir, 'external-access.json'));
  let adminLogins = new LoginLimiter();
  let context: WebSocketContext;
  let url: string;
  /** The server's own heartbeat, to fire instead of waiting 10 s for it. */
  let heartbeat: () => void;
  let engineCalls: string[] = [];
  const open: WebSocket[] = [];

  const stateListeners: ((state: unknown) => void)[] = [];
  let connectedStations: Record<string, { ip: string; lastSeen: number }> = {};
  const hostnames: Record<string, string> = {};

  const engineState = () => ({ type: 'matchState', connectedStations });
  const matchEngine = new Proxy(
    {
      getState: engineState,
      addStateListener: (fn: (state: unknown) => void) => stateListeners.push(fn),
      isMatchActive: () => false,
    } as Record<string | symbol, unknown>,
    {
      get: (target, key) =>
        target[key] ??
        ((...args: unknown[]) => {
          engineCalls.push(String(key));
          void args;
        }),
    },
  ) as unknown as MatchEngine;

  const radioManager = {
    addStatusListener() {},
    addPendingCommitListener() {},
    addLastLinkedListener() {},
    addReconfigureListener() {},
    getStatusHistory: () => [],
    getPendingState: () => ({}),
    getLastLinkedTimestamps: () => ({}),
    getReconfigureState: () => ({ type: 'radioReconfigure', active: false, expectedMs: 40_000, changes: [] }),
    getTeamForStation: () => null,
    getStationConfig: () => undefined,
    applyPendingChanges: async () => {},
    cancelPendingChange() {},
  } as unknown as RadioManager;

  const hostnameResolver = {
    getState: () => ({ type: 'hostnames', hostnames }),
    track() {},
  } as unknown as HostnameResolver;

  const teamLinks = new TeamLinkStore({ filePath: join(authDir, 'team-links.json') });

  beforeAll(async () => {
    const timers = spyOn(globalThis, 'setInterval');
    context = setupWebSocket({
      radioManager,
      matchEngine,
      port: 0,
      trustedProxyMatcher: new CIDRMatcher(['127.0.0.0/8', '::ffff:127.0.0.0/104', '::1/128']),
      // Read once at startup, so this forwards to whichever the test set up.
      adminAuth: {
        isConfigured: () => adminAuth.isConfigured(),
        isLocked: () => adminAuth.isLocked(),
        login: (passphrase: string) => adminAuth.login(passphrase),
        validateToken: (token: string) => adminAuth.validateToken(token),
        setPassphrase: (passphrase: string, force?: boolean) => adminAuth.setPassphrase(passphrase, force),
      } as AdminAuth,
      operatorAuth: new Proxy({} as OperatorAuth, {
        get: (_, key: keyof OperatorAuth) => {
          const member = operatorAuth[key];
          return typeof member === 'function' ? member.bind(operatorAuth) : member;
        },
      }),
      teamAuth: new Proxy({} as TeamAuth, {
        get: (_, key: keyof TeamAuth) => {
          const member = teamAuth[key];
          return typeof member === 'function' ? member.bind(teamAuth) : member;
        },
      }),
      teamRequests,
      externalAccessStore: externalAccess,
      strangerAdminLogins: {
        take: (address: string) => adminLogins.take(address),
        clear: (address: string) => adminLogins.clear(address),
      } as LoginLimiter,
      hostnameResolver,
      teamLinks,
    });
    heartbeat = timers.mock.calls.find(([, ms]) => ms === 10_000)![0] as () => void;
    timers.mockRestore();
    context.onFieldClient(ws => ws.send(JSON.stringify({ type: 'addedByIndexTs' })));
    if (!context.server.listening) await new Promise(r => context.server.once('listening', r));
    url = `ws://127.0.0.1:${(context.server.address() as AddressInfo).port}/ws`;
  });

  afterAll(() => {
    for (const ws of open) ws.terminate();
    context.server.close();
    rmSync(authDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    engineCalls = [];
    connectedStations = { slot2: { ip: DS_IP, lastSeen: Date.now() } };
    Object.assign(hostnames, { [DS_IP]: 'TEAM1678-DS', [SAME_NAME_IP]: 'team1678-ds' });
    adminAuth = new AdminAuth(join(authDir, 'unused.json'), CHEAP_HASH);
    operatorAuth = new OperatorAuth(join(authDir, `operator-${Math.random()}.json`));
    teamAuth = new TeamAuth(join(authDir, `team-${Math.random()}.json`));
    adminLogins = new LoginLimiter();
  });

  type Reply = {
    type?: string;
    error?: string;
    station?: string | null;
    by?: string;
    required?: boolean;
    authenticated?: boolean;
    passphraseConfigured?: boolean;
    device?: { id: string };
    token?: string;
    tokenRejected?: boolean;
    retryAfterMs?: number;
    secret?: string;
    devices?: { id: string; name: string }[];
    team?: number;
    loggedIn?: boolean;
  };

  async function client(ip: string, headers: Record<string, string> = {}) {
    const ws = new WebSocket(url, { headers: { 'x-forwarded-for': ip, ...headers } });
    open.push(ws);
    const replies: Reply[] = [];
    /** Every message's type in order. The radio's status history is an array. */
    const heard: string[] = [];
    let closedWith: number | undefined;
    ws.on('close', code => (closedWith = code));
    ws.on('message', raw => {
      const parsed = JSON.parse(String(raw));
      if (Array.isArray(parsed)) {
        heard.push('radioStatusHistory');
        return;
      }
      if (parsed.type) heard.push(parsed.type);
      // The heartbeat and the list of problems keep their own time, so they are
      // never an answer: they can land inside any `send`.
      if (parsed.type !== 'serverInfo' && parsed.type !== 'problemsState') replies.push(parsed);
    });
    await new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    /** Wait for the server to have answered everything sent so far (it answers
     *  messages in order, and every socket gets an answer to a bad one). */
    const settled = async (before: number) => {
      ws.send('not json');
      while (!replies.slice(before).some(r => r.error === 'Invalid JSON')) await Bun.sleep(2);
    };
    // The connection's opening burst must not land among a test's replies.
    await settled(0);
    const send = async (msg: object) => {
      const before = replies.length;
      ws.send(JSON.stringify(msg));
      await settled(before);
      return replies.slice(before).filter(r => r.error !== 'Invalid JSON');
    };
    const dsState = () => replies.filter(r => r.type === 'dsClientState').at(-1);
    const operatorState = () => replies.filter(r => r.type === 'operatorAuthResult').at(-1);
    /** The code check is slow on purpose, so a login answers later than `send`. */
    const login = async (code: string) => {
      const before = replies.length;
      ws.send(JSON.stringify({ type: 'operatorLogin', code, name: 'Test phone' }));
      while (!replies.slice(before).some(r => r.type === 'operatorAuthResult')) await Bun.sleep(2);
      return replies.slice(before).find(r => r.type === 'operatorAuthResult')!;
    };
    /** So is a passphrase check. */
    const adminLogin = async (passphrase: string) => {
      const before = replies.length;
      ws.send(JSON.stringify({ type: 'adminLogin', passphrase }));
      while (!replies.slice(before).some(r => r.type === 'adminAuthResult')) await Bun.sleep(2);
      return replies.slice(before).find(r => r.type === 'adminAuthResult')!;
    };
    const closed = async () => {
      while (closedWith === undefined) await Bun.sleep(2);
      return closedWith;
    };
    return { ws, send, dsState, operatorState, login, adminLogin, replies, heard, closed };
  }

  const claimField = async () => {
    adminAuth = new AdminAuth(join(authDir, `claimed-${Math.random()}.json`), CHEAP_HASH);
    await adminAuth.setPassphrase('correct horse');
  };
  const unclaimField = () => {
    adminAuth = new AdminAuth(join(authDir, `unclaimed-${Math.random()}.json`), CHEAP_HASH);
  };

  test('a heartbeat while a message is answered is not part of the answer', async () => {
    const staff = await client(STAFF_IP);
    heartbeat();
    expect(await staff.send({ type: 'adminStopMatch' })).toEqual([]);
  });

  test('a Driver Station is told so, and refused match control', async () => {
    const ds = await client(DS_IP);
    expect(ds.dsState()).toEqual({ type: 'dsClientState', station: 'slot2', by: 'ip' });
    const replies = await ds.send({ type: 'matchCreate' });
    expect(replies[0].error).toContain('Driver Station');
    expect(engineCalls).toEqual([]);
  });

  test("a Driver Station's team page still works", async () => {
    const ds = await client(DS_IP);
    expect(await ds.send({ type: 'stationReady', station: 'slot2', ready: true })).toEqual([]);
    expect(engineCalls).toEqual(['setReady']);
  });

  test('stops are never refused, Driver Station or not', async () => {
    const ds = await client(DS_IP);
    for (const type of ['adminStopMatch', 'matchAbortCountdown', 'stationPauseMatch']) {
      expect(await ds.send({ type })).toEqual([]);
    }
    expect(await ds.send({ type: 'adminGlobalEStop' })).toEqual([]);
    expect(await ds.send({ type: 'adminStationEStop', station: 'slot1' })).toEqual([]);
    expect(await ds.send({ type: 'adminStationDisable', station: 'slot1' })).toEqual([]);
    expect(engineCalls).toEqual([
      'stopMatch',
      'abortCountdown',
      'pauseMatch',
      'fieldEStop',
      'stationEStop',
      'stationDisable',
    ]);
  });

  test('any other device can run the match', async () => {
    const staff = await client(STAFF_IP);
    expect(staff.dsState()).toEqual({ type: 'dsClientState', station: null });
    expect(await staff.send({ type: 'matchCreate' })).toEqual([]);
    expect(engineCalls).toEqual(['createMatch']);
  });

  test("a page asking for the chart timeline is sent what was broadcast before it opened, its team's only", async () => {
    const t = Date.now();
    const linked = (ssid: string) => ({
      ssid,
      isLinked: true,
      signalDbm: -52,
      noiseDbm: -95,
      connectionQuality: 'good',
    });
    const stationStatuses = { slot1: linked('1967-Elsa'), slot2: null, slot3: null, slot4: linked('254') };
    context.broadcast({ timestamp: t - 1_000, radioUpdate: { status: 'ACTIVE', stationStatuses } });
    context.broadcast({ type: 'telemetry', station: 'slot1', timestamp: t - 500, batteryVoltage: 12.4 });
    context.broadcast({ type: 'telemetry', station: 'slot4', timestamp: t - 500, batteryVoltage: 11.9 });

    const page = await client(STAFF_IP);
    const answer = await page.send({ type: 'subscribe', topic: 'timeline', teams: [1967] });
    const snapshot = answer[0] as unknown as TimelineSnapshot;
    expect(snapshot.type).toBe('timelineSnapshot');
    expect(Object.keys(snapshot.stations)).toEqual(['slot1']);
    expect(snapshot.stations.slot1).toMatchObject({
      ssid: '1967-Elsa',
      numeric: { battery: { t: [t - 500], v: [12.4] }, signalDbm: { v: [-52] } },
      wifi: { v: ['good'] },
    });

    // Sent once: what follows is the ordinary live messages.
    const before = page.heard.length;
    context.broadcast({ type: 'telemetry', station: 'slot1', timestamp: t, batteryVoltage: 12.3 });
    await page.send({ type: 'dsClientDismiss' });
    expect(page.heard.slice(before)).toContain('telemetry');
    expect(page.heard.slice(before)).not.toContain('timelineSnapshot');
  });

  test("a laptop's other interface is refused until it says it isn't the DS", async () => {
    const laptop = await client(SAME_NAME_IP);
    expect(laptop.dsState()).toEqual({ type: 'dsClientState', station: 'slot2', by: 'hostname' });
    expect((await laptop.send({ type: 'matchCreate' }))[0].error).toContain('looks like a Driver Station');
    await laptop.send({ type: 'dsClientDismiss' });
    expect(laptop.dsState()).toEqual({ type: 'dsClientState', station: null });
    expect(await laptop.send({ type: 'matchCreate' })).toEqual([]);
    expect(engineCalls).toEqual(['createMatch']);
  });

  describe('with an operator code', () => {
    const CODE = 'correct horse';
    const STOPS = [
      { type: 'adminStopMatch' },
      { type: 'matchAbortCountdown' },
      { type: 'stationPauseMatch' },
      { type: 'adminGlobalEStop' },
      { type: 'adminStationEStop', station: 'slot1' },
      { type: 'adminStationDisable', station: 'slot1' },
    ];

    beforeEach(async () => {
      await operatorAuth.setCode(CODE);
    });

    test('a page learns on connecting that it needs a login', async () => {
      const phone = await client(STAFF_IP);
      expect(phone.operatorState()).toMatchObject({ required: true, authenticated: false });
    });

    test('a device with no login cannot run the field', async () => {
      const phone = await client(STAFF_IP);
      for (const type of ['matchCreate', 'stationStartMatch']) {
        expect((await phone.send({ type }))[0]?.error).toBe('Operator login required');
      }
      expect(engineCalls).toEqual([]);
    });

    test('every stop still works with no login', async () => {
      const phone = await client(STAFF_IP);
      for (const stop of STOPS) expect(await phone.send(stop)).toEqual([]);
      expect(engineCalls).toEqual([
        'stopMatch',
        'abortCountdown',
        'pauseMatch',
        'fieldEStop',
        'stationEStop',
        'stationDisable',
      ]);
    });

    test('clearing an e-stop needs no login, so a Driver Station can', async () => {
      const ds = await client(DS_IP);
      expect(await ds.send({ type: 'adminClearEStop', station: 'slot2' })).toEqual([]);
      expect(await ds.send({ type: 'adminClearFieldEStop' })).toEqual([]);
      expect(engineCalls).toEqual(['clearEStop', 'clearFieldEStop']);
    });

    test('every stop still works after a wrong code', async () => {
      const phone = await client(STAFF_IP);
      expect((await phone.login('wrong code'))?.error).toContain("isn't right");
      for (const stop of STOPS) expect(await phone.send(stop)).toEqual([]);
      expect(engineCalls).toHaveLength(STOPS.length);
    });

    test('a team page works with no login', async () => {
      const ds = await client(DS_IP);
      expect(await ds.send({ type: 'stationReady', station: 'slot2', ready: true })).toEqual([]);
      expect(engineCalls).toEqual(['setReady']);
    });

    test('the right code unlocks the device, and its token survives a reconnect', async () => {
      const phone = await client(STAFF_IP);
      const { token, authenticated } = await phone.login(CODE);
      expect(authenticated).toBe(true);
      expect(await phone.send({ type: 'matchCreate' })).toEqual([]);

      const reconnected = await client(STAFF_IP);
      expect(reconnected.operatorState()?.authenticated).toBe(false);
      await reconnected.send({ type: 'operatorCheckAuth', token });
      expect(reconnected.operatorState()?.authenticated).toBe(true);
      expect(await reconnected.send({ type: 'matchCreate' })).toEqual([]);
      expect(engineCalls).toEqual(['createMatch', 'createMatch']);
    });

    test('an operator login does not get past the Driver Station guard', async () => {
      const ds = await client(DS_IP);
      await ds.login(CODE);
      expect((await ds.send({ type: 'matchCreate' }))[0]?.error).toContain('Driver Station');
      expect(engineCalls).toEqual([]);
    });

    test('an admin login needs no operator login', async () => {
      await claimField();
      const admin = await client(STAFF_IP);
      await admin.adminLogin('correct horse');
      expect(await admin.send({ type: 'matchCreate' })).toEqual([]);
      expect(engineCalls).toEqual(['createMatch']);
    });

    test('a logged-in device pairs a new one with a QR code that works once', async () => {
      const phone = await client(STAFF_IP);
      await phone.login(CODE);
      const [pairing] = await phone.send({ type: 'operatorPairStart', name: 'Head ref' });

      const fresh = await client('10.55.65.21');
      await fresh.send({ type: 'operatorPairRedeem', secret: pairing.secret });
      expect(fresh.operatorState()).toMatchObject({ authenticated: true, device: { name: 'Head ref' } });
      expect(await fresh.send({ type: 'matchCreate' })).toEqual([]);

      const late = await client('10.55.65.22');
      const [refused] = await late.send({ type: 'operatorPairRedeem', secret: pairing.secret });
      expect(refused.error).toContain('expired or was already used');
      expect(refused.authenticated).toBe(false);
    });

    test('a device with no login cannot start a pairing', async () => {
      await claimField();
      await operatorAuth.setCode(CODE);
      const phone = await client(STAFF_IP);
      expect((await phone.send({ type: 'operatorPairStart' }))[0]?.error).toBe('Admin authentication required');
    });

    test('revoking a device takes its rights on the spot', async () => {
      await claimField();
      const phone = await client(STAFF_IP);
      await phone.login(CODE);
      const admin = await client('10.55.65.23');
      await admin.adminLogin('correct horse');
      const [{ id }] = operatorAuth.listDevices();
      await admin.send({ type: 'operatorRevokeDevice', id });

      expect(phone.operatorState()).toMatchObject({ authenticated: false, tokenRejected: true });
      expect((await phone.send({ type: 'matchCreate' }))[0]?.error).toBe('Operator login required');
    });

    test('only an admin can set the code or see the device list', async () => {
      await claimField();
      const phone = await client(STAFF_IP);
      await phone.login(CODE);
      expect((await phone.send({ type: 'operatorSetCode', code: null }))[0]?.error).toContain('Admin');
      expect((await phone.send({ type: 'operatorRevokeDevice' }))[0]?.error).toContain('Admin');
      expect(phone.replies.some(r => r.type === 'operatorDevicesState')).toBe(false);
    });

    test('the queue card on /match takes an operator login', async () => {
      await claimField();
      const phone = await client(STAFF_IP);
      expect((await phone.send({ type: 'queueSkip', id: 'x' }))[0]?.error).toBe('Admin authentication required');
      await phone.login(CODE);
      // Past the gate: this stand-in server just has no queue.
      expect((await phone.send({ type: 'queueSkip', id: 'x' }))[0]?.error).toBe('The match queue is not available');
    });

    test('with no code there is nothing to pair with', async () => {
      await claimField();
      const admin = await client(STAFF_IP);
      await admin.adminLogin('correct horse');
      await admin.send({ type: 'operatorSetCode', code: null });
      expect((await admin.send({ type: 'operatorPairStart' }))[0]?.error).toBe('Set an operator code first');
    });

    test('with no code the field is back to how it was', async () => {
      await claimField();
      const admin = await client(STAFF_IP);
      await admin.adminLogin('correct horse');
      await admin.send({ type: 'operatorSetCode', code: null });

      const phone = await client('10.55.65.21');
      expect(phone.operatorState()?.required).toBe(false);
      expect(await phone.send({ type: 'matchCreate' })).toEqual([]);
      expect((await phone.send({ type: 'queueSkip', id: 'x' }))[0]?.error).toBe('Admin authentication required');
    });
  });

  test('an address match cannot be dismissed', async () => {
    const ds = await client(DS_IP);
    await ds.send({ type: 'dsClientDismiss' });
    expect(ds.dsState()).toEqual({ type: 'dsClientState', station: 'slot2', by: 'ip' });
    expect((await ds.send({ type: 'matchCreate' }))[0].error).toContain('Driver Station');
  });

  test('the verdict follows a DS starting and stopping', async () => {
    const laptop = await client(STAFF_IP);
    connectedStations = { slot4: { ip: STAFF_IP, lastSeen: Date.now() } };
    for (const fn of stateListeners) fn(engineState());
    await laptop.send({ type: 'teamPrefsGet', team: 1678 });
    expect(laptop.dsState()).toEqual({ type: 'dsClientState', station: 'slot4', by: 'ip' });
    connectedStations = {};
    for (const fn of stateListeners) fn(engineState());
    await laptop.send({ type: 'teamPrefsGet', team: 1678 });
    expect(laptop.dsState()).toEqual({ type: 'dsClientState', station: null });
  });

  test('an admin login overrides the Driver Station check', async () => {
    await claimField();
    const ds = await client(DS_IP);
    const token = (await adminAuth.login('correct horse'))!;
    await ds.send({ type: 'adminCheckAuth', token });
    expect(await ds.send({ type: 'matchCreate' })).toEqual([]);
    expect(engineCalls).toEqual(['createMatch']);
  });

  describe('once the field has a passphrase', () => {
    beforeEach(claimField);

    test.each([
      [{ type: 'createApiKey', label: 'x' }],
      [{ type: 'revokeApiKey', id: 'x' }],
      [{ type: 'approvePendingDevice', id: 'x', label: 'x' }],
      [{ type: 'scoreReset' }],
      [{ type: 'removeSavedTeam', ssid: 'x' }],
      [{ type: 'stopCast' }],
      [{ type: 'testSlackConnection' }],
    ])('%j needs an admin login', async msg => {
      const anyone = await client(STAFF_IP);
      expect((await anyone.send(msg))[0].error).toBe('Admin authentication required');
    });

    test('a team can still bind a port from its page', async () => {
      const ds = await client(DS_IP);
      const replies = await ds.send({ type: 'portBridge', station: 'slot2', portVlanId: 2 });
      // This test server has no port bridging: reaching that answer is the point.
      expect(replies[0].error).toBe('Port bridging is not configured on this server');
    });
  });

  describe('with a team password', () => {
    const prefs = { type: 'teamPrefsSet', team: 1678, nudge: { slack: true } };

    test("a team's settings are open until it sets one", async () => {
      const ds = await client(DS_IP);
      expect(await ds.send(prefs)).toEqual([]);
    });

    test('then they take a login for that team, and nothing else does', async () => {
      const set = await teamAuth.setPassword(1678, 'gearbox42!');
      const other = await teamAuth.setPassword(254, 'cheesypoofs');
      if (!set || !('token' in set) || !other || !('token' in other)) throw new Error('set failed');

      const ds = await client(DS_IP);
      expect((await ds.send(prefs))[0].error).toContain('Team 1678 has a password');
      // Stops and the rest of the team page stay open.
      expect(await ds.send({ type: 'stationReady', station: 'slot2', ready: true })).toEqual([]);
      expect(await ds.send({ type: 'adminGlobalEStop' })).toEqual([]);

      // Another team's login doesn't count.
      expect(await ds.send({ type: 'teamAuth', team: 254, token: other.token })).toEqual([
        { type: 'teamAuthResult', team: 254, loggedIn: true },
      ]);
      expect((await ds.send(prefs))[0].error).toContain('Team 1678 has a password');

      expect(await ds.send({ type: 'teamAuth', team: 1678, token: set.token })).toEqual([
        { type: 'teamAuthResult', team: 1678, loggedIn: true },
      ]);
      expect(await ds.send(prefs)).toEqual([]);

      // Signed out from elsewhere: refused again at once.
      teamAuth.removeDevice(1678, set.device.id);
      expect((await ds.send(prefs))[0].error).toContain('Team 1678 has a password');
    });

    test("a 99xx spare linked to a team takes that team's login for its settings", async () => {
      const set = await teamAuth.setPassword(1678, 'gearbox42!');
      if (!set || !('token' in set)) throw new Error('set failed');
      const sparePrefs = { type: 'teamPrefsSet', team: 9978, nudge: { slack: true } };
      // Not linked: the spare is its own (password-less) team.
      expect(await (await client(DS_IP)).send(sparePrefs)).toEqual([]);

      teamLinks.link(9978, 1678, 'staff');
      try {
        const ds = await client(DS_IP);
        expect((await ds.send(sparePrefs))[0].error).toContain('Team 1678 has a password');
        await ds.send({ type: 'teamAuth', team: 1678, token: set.token });
        expect(await ds.send(sparePrefs)).toEqual([]);
      } finally {
        teamLinks.unlink(9978);
      }
    });

    test('a wrong token logs nothing in', async () => {
      await teamAuth.setPassword(1678, 'gearbox42!');
      const ds = await client(DS_IP);
      expect(await ds.send({ type: 'teamAuth', team: 1678, token: 'nope' })).toEqual([
        { type: 'teamAuthResult', team: 1678, loggedIn: false },
      ]);
      expect((await ds.send(prefs))[0].error).toContain('Team 1678 has a password');
    });

    test('admin may change any team, and reset it', async () => {
      await claimField();
      await teamAuth.setPassword(1678, 'gearbox42!');
      const admin = await client(STAFF_IP);
      expect((await admin.adminLogin('correct horse')).authenticated).toBe(true);
      expect(await admin.send(prefs)).toEqual([]);
      await admin.send({ type: 'teamAuthReset', team: 1678 });
      expect(teamAuth.hasPassword(1678)).toBe(false);
    });

    test('letting a device in takes an admin login', async () => {
      await claimField();
      await teamAuth.setPassword(1678, 'gearbox42!');
      const asked = teamRequests.create(1678, 'Chrome on Windows', DS_IP, 'Alex')!;
      const anyone = await client(STAFF_IP);
      const refused = await anyone.send({ type: 'teamAuthDecide', id: asked.request.id, approve: true });
      expect(refused[0].error).toBe('Admin authentication required');
      expect(teamRequests.get(1678, asked.secret)?.state).toBe('pending');

      const admin = await client(STAFF_IP);
      expect((await admin.adminLogin('correct horse')).authenticated).toBe(true);
      await admin.send({ type: 'teamAuthDecide', id: asked.request.id, approve: true });
      expect(teamRequests.get(1678, asked.secret)?.state).toBe('approved');
      teamRequests.clearTeam(1678);
    });

    test('resetting a team takes an admin login', async () => {
      await claimField();
      await teamAuth.setPassword(1678, 'gearbox42!');
      const anyone = await client(STAFF_IP);
      expect((await anyone.send({ type: 'teamAuthReset', team: 1678 }))[0].error).toBe('Admin authentication required');
      expect(teamAuth.hasPassword(1678)).toBe(true);
    });
  });

  describe('before the field has a passphrase', () => {
    beforeEach(unclaimField);

    test('setup can still lock scoring with a key', async () => {
      const anyone = await client(STAFF_IP);
      const replies = await anyone.send({ type: 'scoreReset' });
      expect(replies).toEqual([]);
    });

    test('the always-a-login messages stay refused', async () => {
      const anyone = await client(STAFF_IP);
      expect((await anyone.send({ type: 'clearMatchHistory' }))[0].error).toBe('Admin authentication required');
    });
  });

  describe('from outside the field', () => {
    const VISITOR = '203.0.113.7';
    /** What pFMS gets for a visitor through Cloudflare who forged a LAN address. */
    const FORGED = `${STAFF_IP}, ${VISITOR}, 172.70.176.14`;
    const REFUSED = 'This only works from the field network';
    const KEPT = [
      'adminLogin',
      'adminCheckAuth',
      'operatorCheckAuth',
      'operatorPairRedeem',
      'dsClientDismiss',
      'teamAuth',
      'castReceiverRegister',
    ];

    test('the list of what stays open is exactly this', () => {
      expect(messageTypes().filter(isOpenToOutsiders).sort()).toEqual([...KEPT].sort());
    });

    test.each([
      ['a visitor', VISITOR],
      ['a visitor forging a LAN address', FORGED],
    ])('%s is refused every other message, whatever its tier', async (_, xff) => {
      const visitor = await client(xff);
      const refused: string[] = [];
      for (const type of messageTypes().filter(t => !KEPT.includes(t))) {
        if ((await visitor.send({ type }))[0]?.error === REFUSED) refused.push(type);
      }
      expect(refused).toEqual(messageTypes().filter(t => !KEPT.includes(t)));
      expect(engineCalls).toEqual([]);
    });

    test('nobody can claim an unclaimed field from the internet', async () => {
      unclaimField();
      const visitor = await client(VISITOR);
      expect((await visitor.send({ type: 'adminSetPassphrase', passphrase: 'mine now' }))[0].error).toBe(REFUSED);
      expect(adminAuth.isConfigured()).toBe(false);
    });

    test('the external login still works, and then everything does', async () => {
      await claimField();
      const visitor = await client(VISITOR);
      const replies = [await visitor.adminLogin('correct horse')];
      expect(replies.find(r => r.type === 'adminAuthResult')?.authenticated).toBe(true);
      expect(await visitor.send({ type: 'adminGlobalEStop' })).toEqual([]);
      expect(engineCalls).toEqual(['fieldEStop']);
    });

    test('a wrong passphrase gets nothing', async () => {
      await claimField();
      const visitor = await client(VISITOR);
      await visitor.adminLogin('wrong');
      expect((await visitor.send({ type: 'adminGlobalEStop' }))[0].error).toBe(REFUSED);
    });

    describe('guessing the admin passphrase', () => {
      const guess = (visitor: Awaited<ReturnType<typeof client>>, passphrase = 'wrong') =>
        visitor.adminLogin(passphrase);
      const spendTries = async (visitor: Awaited<ReturnType<typeof client>>) => {
        for (let i = 0; i < 5; i++) expect((await guess(visitor)).retryAfterMs).toBeUndefined();
      };

      test('a stranger gets five tries, and even the right passphrase then waits', async () => {
        await claimField();
        const visitor = await client('203.0.113.20');
        await spendTries(visitor);
        const blocked = await guess(visitor, 'correct horse');
        expect(blocked.authenticated).toBe(false);
        expect(blocked.retryAfterMs).toBeGreaterThan(0);
        expect(blocked.token).toBeUndefined();
      });

      test('a new socket or a new forged address gets no fresh tries', async () => {
        await claimField();
        const via = (forged: string) => `${forged}, 203.0.113.21, 172.70.176.15`;
        // Through Cloudflare this is the edge, until Caddy passes its client_ip.
        await spendTries(await client(via('10.0.0.1')));
        expect((await guess(await client(via('10.0.0.2')))).retryAfterMs).toBeGreaterThan(0);
      });

      test('a good login starts the count again', async () => {
        await claimField();
        const visitor = await client('203.0.113.22');
        for (let i = 0; i < 4; i++) await guess(visitor);
        expect((await guess(visitor, 'correct horse')).authenticated).toBe(true);
        const again = await client('203.0.113.22');
        await spendTries(again);
      });

      test('on site is never counted', async () => {
        await claimField();
        const staff = await client('10.55.65.21');
        for (let i = 0; i < 8; i++) expect((await guess(staff)).retryAfterMs).toBeUndefined();
        expect((await guess(staff, 'correct horse')).authenticated).toBe(true);
      });

      test('an access cookie is never counted, so a flood cannot lock its holder out', async () => {
        await claimField();
        const { token } = externalAccess.createToken('Mentor');
        const stranger = await client('203.0.113.23');
        await spendTries(stranger);
        const mentor = await client('203.0.113.23', { cookie: `pfms_access=${token}` });
        expect((await guess(mentor, 'correct horse')).authenticated).toBe(true);
      });

      test("another site's page on a laptop at the field is counted", async () => {
        await claimField();
        const page = await client('10.55.65.22', { origin: 'https://evil.example' });
        await spendTries(page);
        expect((await guess(page)).retryAfterMs).toBeGreaterThan(0);
      });

      test('a flood from many addresses stops strangers, and nobody else', async () => {
        await claimField();
        const { token } = externalAccess.createToken('Mentor');
        for (let i = 0; i < 6; i++) await spendTries(await client(`198.51.100.${i}`));
        expect((await guess(await client('203.0.113.24'), 'correct horse')).retryAfterMs).toBeGreaterThan(0);
        expect((await guess(await client(STAFF_IP), 'correct horse')).authenticated).toBe(true);
        const mentor = await client('203.0.113.24', { cookie: `pfms_access=${token}` });
        expect((await guess(mentor, 'correct horse')).authenticated).toBe(true);
      });
    });

    test('a page that opens with a stored token gets no error', async () => {
      const visitor = await client(VISITOR);
      for (const msg of [
        { type: 'adminCheckAuth', token: 'stale' },
        { type: 'operatorCheckAuth', token: 'stale' },
        { type: 'dsClientDismiss' },
      ]) {
        expect((await visitor.send(msg)).filter(r => r.error)).toEqual([]);
      }
    });

    test('an operator login carries on from outside, as far as the tiers allow', async () => {
      await claimField();
      await operatorAuth.setCode('field code');
      const phone = await client(STAFF_IP);
      const { token } = await phone.login('field code');
      const away = await client(VISITOR);
      await away.send({ type: 'operatorCheckAuth', token });
      expect(await away.send({ type: 'matchCreate' })).toEqual([]);
      expect(engineCalls).toEqual(['createMatch']);
      expect((await away.send({ type: 'updateSetupSettings' }))[0].error).toBe('Admin authentication required');
    });

    test('a QR code can be redeemed on cellular', async () => {
      await operatorAuth.setCode('field code');
      const { secret } = operatorAuth.startPairing('Admin');
      const phone = await client(VISITOR);
      const replies = await phone.send({ type: 'operatorPairRedeem', secret, name: 'Phone' });
      expect(replies.find(r => r.token)).toBeTruthy();
    });

    test('a typed operator code is refused, so a stranger cannot spend the overall limit', async () => {
      await operatorAuth.setCode('field code');
      const visitor = await client(VISITOR);
      expect((await visitor.send({ type: 'operatorLogin', code: 'guess', name: 'x' }))[0].error).toBe(REFUSED);
    });

    describe('with the access cookie', () => {
      const cookie = (token: string) => ({ cookie: `other=1; pfms_access=${token}` });

      test('a holder can do what someone on site can', async () => {
        const { token } = externalAccess.createToken('Mentor');
        const mentor = await client(VISITOR, cookie(token));
        expect(await mentor.send({ type: 'adminGlobalEStop' })).toEqual([]);
        expect(await mentor.send({ type: 'matchCreate' })).toEqual([]);
        expect(engineCalls).toEqual(['fieldEStop', 'createMatch']);
      });

      test('the tiers still apply to a holder', async () => {
        await claimField();
        const { token } = externalAccess.createToken('Mentor');
        const mentor = await client(VISITOR, cookie(token));
        expect((await mentor.send({ type: 'updateSetupSettings' }))[0].error).toBe('Admin authentication required');
      });

      test('a made-up cookie is nothing', async () => {
        const visitor = await client(VISITOR, cookie('made-up'));
        expect((await visitor.send({ type: 'adminGlobalEStop' }))[0].error).toBe(REFUSED);
      });

      test('revoking a token cuts off a socket already open', async () => {
        const { token, id } = externalAccess.createToken('Mentor');
        const mentor = await client(VISITOR, cookie(token));
        expect(await mentor.send({ type: 'adminStopMatch' })).toEqual([]);
        externalAccess.revokeToken(id);
        expect(await mentor.closed()).toBe(4401);
        const back = await client(VISITOR, cookie(token));
        expect((await back.send({ type: 'adminStopMatch' }))[0].error).toBe(REFUSED);
      });

      test("another site's page gets nothing from a visitor's cookie", async () => {
        const { token } = externalAccess.createToken('Mentor');
        const page = await client(VISITOR, { ...cookie(token), origin: 'https://evil.example' });
        expect((await page.send({ type: 'adminGlobalEStop' }))[0].error).toBe(REFUSED);
      });
    });

    describe('what a stranger is sent', () => {
      // On site, and to anyone with a credential, in this order. If this list
      // grows, the new message reaches on-site pages but not strangers.
      const FIELD_STATE = [
        'radioStatusHistory',
        'matchState',
        'hostnames',
        'operatorAuthResult',
        'problemsState',
        'teamAuthStatus',
        'routePreferenceState',
        'dsClientState',
        'castReceiverList',
        'pendingCommitState',
        'radioReconfigure',
        'lastLinkedState',
        'serverInfo',
        'teamLinksState',
        'externalAccessState',
        'addedByIndexTs',
      ];
      const SOME_BROADCASTS = [
        'matchState',
        'scoreState',
        'telemetry',
        'stationChecks',
        'queueState',
        'radioStatus',
        'supportState',
        'setupConfigState',
        'externalAccessState',
        'hostnames',
        'made-up-new-message',
      ];
      const hearBroadcasts = async (who: Awaited<ReturnType<typeof client>>) => {
        const before = who.heard.length;
        for (const type of SOME_BROADCASTS) context.broadcast({ type });
        await who.send({ type: 'unsubscribe' });
        return who.heard.slice(before);
      };
      const ALL_OF_THEM = expect.arrayContaining(SOME_BROADCASTS);

      test.each([
        ['a visitor', VISITOR],
        ['a visitor forging a LAN address', FORGED],
      ])('%s gets only its heartbeat', async (_, xff) => {
        const visitor = await client(xff);
        expect(visitor.heard).toEqual(['serverInfo']);
      });

      test("another site's page on a laptop at the field gets only its heartbeat", async () => {
        const page = await client(STAFF_IP, { origin: 'https://evil.example' });
        expect(page.heard).toEqual(['serverInfo']);
      });

      test('nothing is broadcast to a stranger, new messages included', async () => {
        const visitor = await client(VISITOR);
        expect(await hearBroadcasts(visitor)).toEqual([]);
      });

      test('nor route, Driver Station, operator or topic updates', async () => {
        const visitor = await client(VISITOR);
        const before = visitor.heard.length;
        context.broadcastRouteState();
        for (const listener of stateListeners) listener(engineState());
        await operatorAuth.setCode('field code');
        const phone = await client(STAFF_IP);
        await phone.login('field code');
        context.broadcast({ type: 'matchHistoryState', matches: [] });
        await visitor.send({ type: 'dsClientDismiss' });
        expect(visitor.heard.slice(before)).toEqual([]);
      });

      test('a stranger cannot subscribe to a topic', async () => {
        const visitor = await client(VISITOR);
        expect((await visitor.send({ type: 'subscribe', topic: 'matchHistory' }))[0].error).toBe(REFUSED);
        const before = visitor.heard.length;
        context.broadcast({ type: 'matchHistoryState', matches: [] });
        await visitor.send({ type: 'dsClientDismiss' });
        expect(visitor.heard.slice(before)).toEqual([]);
      });

      test('the heartbeat still reaches a stranger, or its page would reconnect', async () => {
        const visitor = await client(VISITOR);
        heartbeat();
        await visitor.send({ type: 'dsClientDismiss' });
        expect(visitor.heard).toEqual(['serverInfo', 'serverInfo']);
      });

      test('the login page gets what it needs', async () => {
        await claimField();
        const visitor = await client(VISITOR);
        const [check] = await visitor.send({ type: 'adminCheckAuth', token: '' });
        expect(check).toEqual({ type: 'adminAuthResult', authenticated: false, passphraseConfigured: true });
        expect((await visitor.adminLogin('wrong')).authenticated).toBe(false);
        const [stale] = await visitor.send({ type: 'operatorCheckAuth', token: 'stale' });
        expect(stale.tokenRejected).toBe(true);
        expect(visitor.heard).toEqual(['serverInfo', 'adminAuthResult', 'adminAuthResult', 'operatorAuthResult']);
      });

      test('a wrong passphrase or token shows nothing', async () => {
        await claimField();
        const visitor = await client(VISITOR);
        await visitor.adminLogin('wrong');
        await visitor.send({ type: 'adminCheckAuth', token: 'stale' });
        await visitor.send({ type: 'operatorCheckAuth', token: 'stale' });
        expect(await hearBroadcasts(visitor)).toEqual([]);
      });

      describe('logging in on the same socket', () => {
        const expectFullState = async (who: Awaited<ReturnType<typeof client>>) => {
          expect(who.heard).toEqual(expect.arrayContaining(FIELD_STATE));
          expect(await hearBroadcasts(who)).toEqual(ALL_OF_THEM);
          expect((await who.send({ type: 'subscribe', topic: 'matchHistory' })).filter(r => r.error)).toEqual([]);
          const before = who.heard.length;
          context.broadcast({ type: 'matchHistoryState', matches: [] });
          await who.send({ type: 'unsubscribe', topic: 'usage' });
          expect(who.heard.slice(before)).toContain('matchHistoryState');
        };

        test('the admin passphrase', async () => {
          await claimField();
          const visitor = await client(VISITOR);
          expect((await visitor.adminLogin('correct horse')).authenticated).toBe(true);
          await expectFullState(visitor);
        });

        test('a stored admin token', async () => {
          await claimField();
          const token = (await adminAuth.login('correct horse'))!;
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'adminCheckAuth', token });
          await expectFullState(visitor);
        });

        test('a stored operator token', async () => {
          await operatorAuth.setCode('field code');
          const { token } = await (await client(STAFF_IP)).login('field code');
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'operatorCheckAuth', token });
          await expectFullState(visitor);
        });

        test('a pairing QR', async () => {
          await operatorAuth.setCode('field code');
          const { secret } = operatorAuth.startPairing('Admin');
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'operatorPairRedeem', secret, name: 'Phone' });
          await expectFullState(visitor);
        });

        test('the state is sent once, however many credentials arrive', async () => {
          await claimField();
          await operatorAuth.setCode('field code');
          const adminToken = (await adminAuth.login('correct horse'))!;
          const { token } = await (await client(STAFF_IP)).login('field code');
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'adminCheckAuth', token: adminToken });
          await visitor.send({ type: 'operatorCheckAuth', token });
          expect(visitor.heard.filter(t => t === 'addedByIndexTs')).toHaveLength(1);
        });
      });

      describe('revoking access', () => {
        test('an operator device revoked on /admin', async () => {
          await operatorAuth.setCode('field code');
          const { token, device } = await (await client(STAFF_IP)).login('field code');
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'operatorCheckAuth', token });

          await claimField();
          const admin = await client(STAFF_IP);
          await admin.adminLogin('correct horse');
          await admin.send({ type: 'operatorRevokeDevice', id: device!.id });

          expect(await visitor.closed()).toBe(4401);
          expect(visitor.replies.at(-1)?.tokenRejected).toBe(true);
          const back = await client(VISITOR);
          await back.send({ type: 'operatorCheckAuth', token });
          expect(await hearBroadcasts(back)).toEqual([]);
        });

        test('clearing the operator code', async () => {
          await operatorAuth.setCode('field code');
          const { token } = await (await client(STAFF_IP)).login('field code');
          const visitor = await client(VISITOR);
          await visitor.send({ type: 'operatorCheckAuth', token });
          await claimField();
          const admin = await client(STAFF_IP);
          await admin.adminLogin('correct horse');
          await admin.send({ type: 'operatorSetCode', code: null });
          expect(await visitor.closed()).toBe(4401);
        });

        test('a socket that logged in stays cut off when reviewed again', async () => {
          const { token, id } = externalAccess.createToken('Mentor');
          const mentor = await client(VISITOR, { cookie: `pfms_access=${token}` });
          expect(mentor.heard).toEqual(expect.arrayContaining(FIELD_STATE));
          expect(await hearBroadcasts(mentor)).toEqual(ALL_OF_THEM);
          externalAccess.revokeToken(id);
          await mentor.closed();
          const before = mentor.heard.length;
          context.broadcast({ type: 'matchState' });
          await Bun.sleep(20);
          expect(mentor.heard.slice(before)).toEqual([]);
        });

        test('changing the passphrase ends sessions from outside, and leaves on site alone', async () => {
          await claimField();
          const away = await client(VISITOR);
          await away.adminLogin('correct horse');
          const staff = await client(STAFF_IP);
          await staff.adminLogin('correct horse');
          const changer = await client(STAFF_IP);
          await changer.adminLogin('correct horse');

          changer.ws.send(JSON.stringify({ type: 'adminSetPassphrase', passphrase: 'a new passphrase' }));
          expect(await away.closed()).toBe(4401);
          expect((await staff.send({ type: 'scoreReset' })).filter(r => r.error)).toEqual([]);
        });

        test('an access cookie outlasts the end of an admin session, as a credential of its own', async () => {
          await claimField();
          const { token } = externalAccess.createToken('Mentor');
          const mentor = await client(VISITOR, { cookie: `pfms_access=${token}` });
          await mentor.adminLogin('correct horse');
          const changer = await client(STAFF_IP);
          await changer.adminLogin('correct horse');
          changer.ws.send(JSON.stringify({ type: 'adminSetPassphrase', passphrase: 'a new passphrase' }));
          while (!mentor.replies.some(r => r.type === 'adminAuthResult' && !r.authenticated)) await Bun.sleep(2);
          expect((await mentor.send({ type: 'updateSetupSettings' }))[0].error).toBe('Admin authentication required');
          expect(await hearBroadcasts(mentor)).toEqual(ALL_OF_THEM);
        });
      });

      test('a credential changes nothing about the guard on stops being open on site', async () => {
        const visitor = await client(VISITOR);
        expect((await visitor.send({ type: 'adminGlobalEStop' }))[0].error).toBe(REFUSED);
        const staff = await client(STAFF_IP);
        expect(await staff.send({ type: 'adminGlobalEStop' })).toEqual([]);
        expect(engineCalls).toEqual(['fieldEStop']);
      });

      test('on site, with no login, a connection gets everything, in the same order', async () => {
        const staff = await client(STAFF_IP);
        expect(staff.heard).toEqual(FIELD_STATE);
        expect(await hearBroadcasts(staff)).toEqual(ALL_OF_THEM);
      });

      test('a cookie holder gets the same as someone on site', async () => {
        const { token } = externalAccess.createToken('Mentor');
        const mentor = await client(VISITOR, { cookie: `pfms_access=${token}` });
        expect(mentor.heard).toEqual(FIELD_STATE);
      });
    });

    test('the public scoreboard socket is untouched', async () => {
      const ws = new WebSocket(url.replace(/\/ws$/, '/ws/scores'), { headers: { 'x-forwarded-for': VISITOR } });
      open.push(ws);
      const replies: Reply[] = [];
      ws.on('message', raw => replies.push(JSON.parse(String(raw))));
      await new Promise(res => ws.once('open', res));
      ws.send(JSON.stringify({ type: 'castReceiverRegister', name: 'TV', swapped: false }));
      while (!replies.some(r => r.type === 'castReceiverId')) await Bun.sleep(2);
      expect(replies.some(r => r.type === 'matchState')).toBe(true);
    });

    describe('the queue on the public scoreboard socket', () => {
      /** A /ws/scores page from `xff`; what it heard once a queue was broadcast. */
      const scoresPage = async (xff: string, headers: Record<string, string> = {}) => {
        const ws = new WebSocket(url.replace(/\/ws$/, '/ws/scores'), {
          headers: { 'x-forwarded-for': xff, ...headers },
        });
        open.push(ws);
        const heard: string[] = [];
        ws.on('message', raw => heard.push(JSON.parse(String(raw)).type));
        await new Promise(res => ws.once('open', res));
        while (!heard.includes('serverInfo')) await Bun.sleep(2);
        context.broadcast({ type: 'queueState', entries: [], line: [] });
        context.broadcast({ type: 'matchState' });
        while (heard.filter(t => t === 'matchState').length < 2) await Bun.sleep(2);
        return heard;
      };

      test('reaches a display on the field network', async () => {
        const heard = await scoresPage(STAFF_IP);
        expect(heard).toContain('queueState');
        expect(heard).not.toContain('queueOffSite');
      });

      test.each([
        ['from the internet', VISITOR, {}],
        ['forging a LAN address', FORGED, {}],
        ["on another site's page at the field", STAFF_IP, { origin: 'https://evil.example' }],
      ])('stays off a scoreboard %s, which is told why', async (_, xff, headers) => {
        const heard = await scoresPage(xff, headers);
        expect(heard).not.toContain('queueState');
        expect(heard).toContain('queueOffSite');
      });
    });
  });

  describe('on site', () => {
    const STOPS = [
      { type: 'adminStopMatch' },
      { type: 'matchAbortCountdown' },
      { type: 'stationPauseMatch' },
      { type: 'adminStationDisable', station: 'slot1' },
      { type: 'adminGlobalEStop' },
      { type: 'adminStationEStop', station: 'slot1' },
      { type: 'adminClearFieldEStop' },
      { type: 'adminClearEStop', station: 'slot1' },
    ];

    test.each([
      ['a locked operator page', STAFF_IP],
      ['a Driver Station laptop', DS_IP],
      ['a VPN peer', '10.20.0.50'],
      ['this host', '127.0.0.1'],
      ['a device with a ULA address', 'fd12:3456:789a::1'],
      ['a link-local neighbour', 'fe80::1'],
    ])('stops and clears need no login from %s', async (_, ip) => {
      await claimField();
      await operatorAuth.setCode('field code');
      const device = await client(ip);
      for (const stop of STOPS) expect(await device.send(stop)).toEqual([]);
      expect(engineCalls).toHaveLength(STOPS.length);
    });

    test('a team page still works', async () => {
      const ds = await client(DS_IP);
      expect(await ds.send({ type: 'stationReady', station: 'slot2', ready: true })).toEqual([]);
      expect((await ds.send({ type: 'subscribe', topic: 'usage' })).filter(r => r.error)).toEqual([]);
    });

    test("the field's own page connects, whatever name it was opened by", async () => {
      const opened: Record<string, string>[] = [
        { origin: url.replace('ws://', 'http://').replace(/\/ws$/, '') },
        { origin: 'http://pfms.example', 'x-forwarded-host': 'pfms.example' },
      ];
      for (const headers of opened) {
        const page = await client(STAFF_IP, headers);
        expect(await page.send({ type: 'adminGlobalEStop' })).toEqual([]);
      }
    });

    test.each([['https://evil.example'], ['http://pfms.example.evil.example'], ['null']])(
      'a page from %s on a laptop at the field is an outsider',
      async origin => {
        const page = await client(STAFF_IP, { origin });
        expect((await page.send({ type: 'adminGlobalEStop' }))[0].error).toBe('This only works from the field network');
        expect(engineCalls).toEqual([]);
      },
    );
  });
});

describe('teamsOfMessage for spare robot links', () => {
  test('linking and unlinking need the real team’s login, not the spare’s', () => {
    expect(teamsOfMessage({ type: 'linkTeam', robotTeam: 9940, team: 5940 }, () => null)).toEqual([5940]);
    expect(teamsOfMessage({ type: 'unlinkTeam', robotTeam: 9940, team: 5940 }, () => null)).toEqual([5940]);
  });

  test('both are in the team tier', () => {
    expect(accessOf('linkTeam')).toBe('team');
    expect(accessOf('unlinkTeam')).toBe('team');
  });
});
