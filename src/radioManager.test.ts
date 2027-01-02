import { afterEach, beforeAll, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useNetworkBackend } from './networkManager.js';
import { createDryRunBackend } from './node-ip/index.js';
import type RadioManager from './radioManager.js';
import { defaultSlotToRadio, StationNameList, type RadioHoldReason, type StationName } from './types.js';

// None of this touches a NIC — these tests are about what a request does to
// the active and held configs, and when — so the network manager runs on its
// dry-run backend. Not a mock.module: bun's module mocks outlast the file
// that makes them, and a stubbed networkManager broke every test file that
// ran after this one and imported it (networkManager.test,
// trunkInterface.test) — CI's file order put this one first.
let RadioManagerClass: typeof RadioManager;
beforeAll(async () => {
  useNetworkBackend(createDryRunBackend());
  // Under the CommonJS tsconfig the dynamic import types as the namespace;
  // at runtime (ESM under Bun) `.default` is the class.
  RadioManagerClass = (await import('./radioManager.js')).default as unknown as typeof RadioManager;
});

/** A radio manager with no radio and no trunk NIC: commits run through the
 *  queue but touch nothing. */
function manager(): RadioManager {
  const rm = new RadioManagerClass('http://127.0.0.1:1');
  rm.stopPolling();
  return rm;
}

const robot = { ssid: '1234-Comp', wpaKey: 'passphrase1' };
const other = { ssid: '5678', wpaKey: 'passphrase2' };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pfms-radio-'));
  process.env.ACTIVE_CONFIG_FILE = join(dir, 'active.json');
  process.env.STAGED_CONFIG_FILE = join(dir, 'staged.json');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('a request with nothing in the way', () => {
  test('is applied straight away', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStagedChanges()).toEqual({});
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('releasing an empty station is a no-op', async () => {
    const rm = manager();
    await rm.configure('slot1', { ssid: '', wpaKey: '' });
    expect(rm.getStationConfig('slot1')).toBeNull();
    expect(rm.getPendingState()).toEqual({ pending: false });
  });
});

describe('while robots are enabled', () => {
  test('the change is applied but the radio waits, then goes as soon as they are disabled', async () => {
    const rm = manager();
    let robotsEnabled = true;
    rm.setShouldDefer(() => robotsEnabled);

    await rm.configure('slot1', robot);
    // Applied: the team owns the station from pFMS's point of view…
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    // …but the radio hasn't been told, and clients can see which station is waiting.
    const waiting = rm.getPendingState();
    expect(waiting.pending).toBe(true);
    expect(waiting.deferred).toBe(true);
    expect(waiting.deferredChanges).toEqual({ slot1: { ssid: '1234-Comp', internetAccess: undefined, secured: true } });
    expect(waiting.hold).toBeUndefined();

    robotsEnabled = false;
    rm.retryDeferredCommit();
    await new Promise(r => setTimeout(r, 0));
    expect(rm.getPendingState()).toEqual({ pending: false });
  });
});

describe('while a match exists (or an admin is holding changes)', () => {
  test('the request waits, is not applied, and says why', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');

    const result = await rm.configure('slot1', robot);
    expect(result).toEqual({ result: 'waiting', reason: 'match' });
    expect(rm.getStationConfig('slot1')).toBeNull();
    const state = rm.getPendingState();
    expect(state.pending).toBe(true);
    expect(state.hold).toBe('match');
    expect(state.changes).toEqual([
      {
        id: expect.any(String),
        kind: 'enable',
        ssid: '1234-Comp',
        station: 'slot1',
        internetAccess: undefined,
        secured: true,
      },
    ]);
    expect(state.stagedChanges).toEqual({ slot1: { ssid: '1234-Comp', internetAccess: undefined, secured: true } });
    expect(state.deferred).toBeUndefined();
  });

  test('a release waits too', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'admin');

    await rm.configure('slot1', { ssid: '', wpaKey: '' });
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp'); // still on the field
    const state = rm.getPendingState();
    expect(state.changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'team' },
    ]);
    expect(state.stagedChanges).toEqual({ slot1: null });
    expect(state.hold).toBe('admin');
  });

  test('the hold lifting applies nothing by itself — staff do', async () => {
    const rm = manager();
    let hold: RadioHoldReason | null = 'match';
    rm.setShouldHold(() => hold);
    await rm.configure('slot1', robot);

    hold = null;
    rm.retryHeldChanges();
    await new Promise(r => setTimeout(r, 0));
    expect(rm.getStationConfig('slot1')).toBeNull();
    expect(rm.getPendingState().hold).toBe('pending');

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('staff "Apply now" applies the whole list despite the hold', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('"Apply now" still waits for enabled robots', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    rm.setShouldDefer(() => true);
    await rm.configure('slot1', robot);

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    const state = rm.getPendingState();
    expect(state.deferred).toBe(true);
    expect(state.changes).toBeUndefined();
    expect(state.stagedChanges).toBeUndefined();
    expect(state.hold).toBeUndefined();
  });

  test('a team can withdraw a waiting request', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);

    rm.cancelStagedChange('slot1');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('releasing a robot that is not on the field only withdraws its request', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);

    const result = await rm.configure('slot1', { ssid: '', wpaKey: '' });
    expect(result).toEqual({ result: 'noop' });
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('a robot already on the field never changes station', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'match');

    const result = await rm.configure('slot2', robot);
    expect(result).toEqual({ result: 'noop' });
    expect(rm.getPendingState()).toEqual({ pending: false });
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')).toBeNull();
  });

  test('a new key for a robot on the field is a change in place', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'match');

    await rm.configure('slot3', { ssid: '1234-Comp', wpaKey: 'newkey123' });
    expect(rm.getPendingState().stagedChanges).toEqual({
      slot1: { ssid: '1234-Comp', internetAccess: undefined, secured: true },
    });
    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.wpaKey).toBe('newkey123');
    expect(rm.getStationConfig('slot3')).toBeNull();
  });

  test('waiting changes survive a restart', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);

    const restarted = manager();
    expect(restarted.getPendingState().changes).toEqual([
      {
        id: expect.any(String),
        kind: 'enable',
        ssid: '1234-Comp',
        station: 'slot1',
        internetAccess: undefined,
        secured: true,
      },
    ]);
  });

  test('the old per-station file is migrated', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    writeFileSync(
      process.env.STAGED_CONFIG_FILE!,
      JSON.stringify({ slot1: null, slot2: { ssid: '5678', wpaKey: 'passphrase2' } }),
    );

    const restarted = manager();
    expect(restarted.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'team' },
      {
        id: expect.any(String),
        kind: 'enable',
        ssid: '5678',
        station: 'slot2',
        internetAccess: undefined,
        secured: true,
      },
    ]);
  });
});

describe('the pending list simplifies itself', () => {
  test('asking again replaces the earlier request', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);
    await rm.configure('slot2', { ...robot, wpaKey: 'otherkey12' });

    const changes = rm.getPendingState().changes!;
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: 'enable', ssid: '1234-Comp', station: 'slot2' });
  });

  test('released then re-enabled while waiting is a no-op: the robot is kept', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', { ssid: '', wpaKey: '' });
    expect(rm.getPendingState().changes).toHaveLength(1);

    const result = await rm.configure('slot1', robot);
    expect(result).toEqual({ result: 'kept' });
    expect(rm.getPendingState()).toEqual({ pending: false });
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
  });

  test('enabled then released while waiting is a no-op', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);

    const result = await rm.configure('slot1', { ssid: '', wpaKey: '' });
    expect(result).toEqual({ result: 'noop' });
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('a request joins a batch that is already waiting, even with no hold', async () => {
    const rm = manager();
    let hold: RadioHoldReason | null = 'match';
    rm.setShouldHold(() => hold);
    await rm.configure('slot1', robot);

    hold = null;
    const result = await rm.configure('slot2', other);
    expect(result).toEqual({ result: 'waiting', reason: 'pending' });
    expect(rm.getStationConfig('slot2')).toBeNull();

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
  });
});

describe('applying reconciles the list with the field', () => {
  test('an enable whose station is spoken for lands on the next free one', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);
    await rm.configure('slot1', other); // both asked for slot1

    expect(rm.getPendingState().changes!.map(c => c.station)).toEqual(['slot1', 'slot2']);
    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
  });

  test('a station being released is reused in the same apply', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', { ssid: '', wpaKey: '' });
    await rm.configure('slot1', other);

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('5678');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('with the field full an enable keeps waiting', async () => {
    const rm = manager();
    const slots = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'] as const;
    for (const [i, slot] of slots.entries()) await rm.configure(slot, { ssid: `${1000 + i}-x`, wpaKey: 'passphrase' });
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);
    expect(rm.getPendingState().changes![0].station).toBeNull();

    await rm.applyPendingChanges();
    expect(rm.getPendingState().changes).toHaveLength(1);
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1000-x');
  });
});

describe('when a set-up match is abandoned', () => {
  test('robots waiting to join go through, and robots queued to leave stay for staff', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.stageReleaseAll('postMatch');
    rm.setShouldHold(() => 'match');
    await rm.configure('slot2', other);

    await rm.applyPendingJoins();
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'postMatch' },
    ]);
  });

  test('with no robot waiting to join, nothing changes', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.stageReleaseAll('postMatch');

    await rm.applyPendingJoins();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState().changes).toHaveLength(1);
  });
});

describe('after a match', () => {
  test('every robot on the field is queued to leave, and nothing leaves until staff apply', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);

    expect(rm.stageReleaseAll('postMatch')).toBe(2);
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    const state = rm.getPendingState();
    expect(state.hold).toBe('pending');
    expect(state.changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'postMatch' },
      { id: expect.any(String), kind: 'release', ssid: '5678', station: 'slot2', reason: 'postMatch' },
    ]);

    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')).toBeNull();
    expect(rm.getStationConfig('slot2')).toBeNull();
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('a robot that plays on stays: joining, or asking again, withdraws its release', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);
    rm.stageReleaseAll('postMatch');

    expect(rm.keepRobot('1234-Comp')).toBe(true); // joined the next match
    expect(await rm.configure('slot2', other)).toEqual({ result: 'kept' }); // pressed Keep / Enable Wi-Fi
    expect(rm.getPendingState()).toEqual({ pending: false });
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
  });

  test("a team's own release is left alone by the match-end one", async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', { ssid: '', wpaKey: '' });

    expect(rm.stageReleaseAll('postMatch')).toBe(0);
    expect(rm.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'team' },
    ]);
  });

  test("a new robot takes a leaving robot's station in the same apply", async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.stageReleaseAll('postMatch');
    await rm.configure('slot1', other); // waits: the release is already waiting

    expect(rm.getPendingState().stagedChanges).toEqual({
      slot1: { ssid: '5678', internetAccess: undefined, secured: true },
    });
    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('5678');
  });

  test('staff can withdraw one change from the list', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);
    rm.stageReleaseAll('postMatch');

    const [first] = rm.getPendingState().changes!;
    expect(rm.cancelPendingChange(first.id)).toBe(true);
    expect(rm.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '5678', station: 'slot2', reason: 'postMatch' },
    ]);
  });

  test('a field reset drops the list too', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    rm.stageReleaseAll('postMatch');

    await rm.clearAllConfigurations();
    expect(rm.getStationConfig('slot1')).toBeNull();
    expect(rm.getPendingState()).toEqual({ pending: false });
  });
});

describe('robots that stay', () => {
  const isHost = (ssid: string) => ssid.startsWith('1234');

  test('are not queued to leave when a match ends', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);

    expect(rm.stageReleaseAll('postMatch', isHost)).toBe(1);
    expect(rm.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '5678', station: 'slot2', reason: 'postMatch' },
    ]);
  });

  test('stay through a reset, and everything else goes', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);

    await rm.clearAllConfigurations(false, isHost);
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')).toBeNull();
  });

  test('keep their waiting changes through a reset, and only those', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    await rm.configure('slot2', other);
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', { ssid: '', wpaKey: '' });
    await rm.configure('slot2', { ssid: '', wpaKey: '' });

    await rm.clearAllConfigurations(false, isHost);
    expect(rm.getPendingState().changes).toEqual([
      { id: expect.any(String), kind: 'release', ssid: '1234-Comp', station: 'slot1', reason: 'team' },
    ]);
  });

  test('a reset with only them on the field leaves the radio alone', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    const commit = spyOn(rm, 'commitConfiguration');

    await rm.clearAllConfigurations(false, isHost);
    expect(commit).not.toHaveBeenCalled();
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('a reset naming nobody still empties the field', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);

    await rm.clearAllConfigurations();
    expect(rm.getStationConfig('slot1')).toBeNull();
  });
});

describe('who a station is for', () => {
  test('the projected team follows the list; the active team does not', async () => {
    const rm = manager();
    await rm.configure('slot1', robot); // 1234 on the radio
    rm.setShouldHold(() => 'match');

    await rm.configure('slot1', { ssid: '', wpaKey: '' }); // release waiting
    expect(rm.getTeamForStation('slot1')).toBe(1234);
    expect(rm.getProjectedTeamForStation('slot1')).toBeNull();

    await rm.configure('slot1', other); // 5678 wants slot1: free once 1234 leaves
    expect(rm.getProjectedTeamForStation('slot1')).toBe(5678);

    rm.cancelStagedChange('slot1'); // withdraws the enable landing there and the release of the robot there
    expect(rm.getProjectedTeamForStation('slot1')).toBe(1234);
  });
});

// ── Radio self-repair ───────────────────────────────────────────────
//
// The status poll compares what the radio reports with activeConfig and
// re-pushes when they stay apart. Drive the check directly with fake status
// updates and a stubbed commit, stepping the clock, so the policy is tested
// without a radio: first repair after the debounce, then backing off until
// the radio agrees.

type Sync = {
  checkRadioConfigSync(update: unknown): void;
  commitConfiguration(): Promise<void>;
};

/** A radio status report naming these SSIDs (slot order), rest empty. */
function radioReports(...ssids: (string | null)[]) {
  const stationStatuses: Record<string, { ssid: string } | null> = {};
  ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'].forEach((slot, i) => {
    stationStatuses[slot] = ssids[i] ? { ssid: ssids[i]! } : null;
  });
  return { status: 'ACTIVE', stationStatuses };
}

describe('radio self-repair', () => {
  let now: number;
  let commits: number;
  let rm: RadioManager;
  let sync: Sync;

  const tick = (ms: number) => {
    now += ms;
    setSystemTime(new Date(now));
  };

  beforeEach(async () => {
    now = Date.parse('2026-09-27T22:28:00Z');
    setSystemTime(new Date(now));
    commits = 0;
    rm = manager();
    sync = rm as unknown as Sync;
    sync.commitConfiguration = async () => {
      commits++;
    };
    await rm.configure('slot1', robot);
    commits = 0; // configure() committed once itself
  });
  afterEach(() => {
    setSystemTime();
  });

  test('a radio that agrees is left alone', () => {
    for (let i = 0; i < 10; i++) {
      sync.checkRadioConfigSync(radioReports('1234-Comp'));
      tick(5_000);
    }
    expect(commits).toBe(0);
  });

  test('the first repair comes after the debounce', () => {
    sync.checkRadioConfigSync(radioReports(null)); // radio empty
    tick(10_000);
    sync.checkRadioConfigSync(radioReports(null));
    expect(commits).toBe(0);
    tick(6_000); // 16 s in: past the 15 s debounce
    sync.checkRadioConfigSync(radioReports(null));
    expect(commits).toBe(1);
  });

  test('repeats back off while the radio keeps disagreeing', () => {
    const disagree = () => sync.checkRadioConfigSync(radioReports('9999-stale'));
    // First repair at the debounce.
    disagree();
    tick(16_000);
    disagree();
    expect(commits).toBe(1);
    // Still wrong straight after: nothing for a minute…
    disagree();
    tick(30_000);
    disagree();
    expect(commits).toBe(1);
    tick(31_000);
    disagree();
    expect(commits).toBe(2);
    // …then two minutes…
    disagree();
    tick(61_000);
    disagree();
    expect(commits).toBe(2);
    tick(60_000);
    disagree();
    expect(commits).toBe(3);
    // …then four.
    disagree();
    tick(3 * 60_000 + 59_000);
    disagree();
    expect(commits).toBe(3);
    tick(2_000);
    disagree();
    expect(commits).toBe(4);
  });

  test('the wait is capped', () => {
    const disagree = () => sync.checkRadioConfigSync(radioReports(null));
    // Burn through 15 s, 1, 2, 4, 8 min of waits.
    for (const wait of [15_000, 60_000, 120_000, 240_000, 480_000]) {
      disagree();
      tick(wait + 1_000);
      disagree();
    }
    expect(commits).toBe(5);
    // Next would be 16 min uncapped; the cap is 10.
    disagree();
    tick(10 * 60_000 + 1_000);
    disagree();
    expect(commits).toBe(6);
  });

  test('agreement resets the backoff', () => {
    const disagree = () => sync.checkRadioConfigSync(radioReports(null));
    disagree();
    tick(16_000);
    disagree();
    expect(commits).toBe(1);
    disagree();
    tick(61_000);
    disagree();
    expect(commits).toBe(2);
    // The radio catches up.
    sync.checkRadioConfigSync(radioReports('1234-Comp'));
    // A fresh wipe is repaired after the plain debounce again.
    disagree();
    tick(16_000);
    disagree();
    expect(commits).toBe(3);
  });

  test('an unsettled radio restarts the clock but keeps the backoff', () => {
    const disagree = () => sync.checkRadioConfigSync(radioReports(null));
    disagree();
    tick(16_000);
    disagree();
    expect(commits).toBe(1);
    // Our push puts the radio into CONFIGURING for a while.
    sync.checkRadioConfigSync({ status: 'CONFIGURING', stationStatuses: {} });
    tick(40_000);
    // Back, still wrong: the minute starts now, not from before the push.
    disagree();
    tick(59_000);
    disagree();
    expect(commits).toBe(1);
    tick(2_000);
    disagree();
    expect(commits).toBe(2);
  });
});

describe('robot link log lines', () => {
  let describeLinkUp: typeof import('./radioManager.js').describeLinkUp;
  let describeLinkDown: typeof import('./radioManager.js').describeLinkDown;
  beforeAll(async () => {
    ({ describeLinkUp, describeLinkDown } = await import('./radioManager.js'));
  });

  test('a link names the robot, station, MAC and signal', () => {
    expect(describeLinkUp('slot2', '5940-sigma', { macAddress: '48:DA:35:B1:6B:DF', signalDbm: -52 })).toBe(
      'Robot linked to the field radio: 5940-sigma on slot2 (48:DA:35:B1:6B:DF, -52 dBm)',
    );
    expect(describeLinkUp('slot2', '5940-sigma', undefined)).toBe(
      'Robot linked to the field radio: 5940-sigma on slot2',
    );
  });

  test('a drop says how long the robot was linked', () => {
    expect(describeLinkDown('slot2', '5940-sigma', Date.now() - 12 * 60_000)).toBe(
      'Robot dropped off the field radio: 5940-sigma on slot2 after 12m',
    );
    expect(describeLinkDown('slot2', '5940-sigma', undefined)).toBe(
      'Robot dropped off the field radio: 5940-sigma on slot2',
    );
  });
});

describe('in a dry run (2026-10-12: local dry runs wiped the field radio)', () => {
  const realFetch = globalThis.fetch;
  const savedDryRun = process.env.DRY_RUN;
  let sent: string[];

  beforeEach(() => {
    sent = [];
    process.env.DRY_RUN = '1';
    // Stands in for the network: a radio at a non-local address, which a
    // dry run must only ever read.
    globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      sent.push(`${(init?.method ?? 'GET').toUpperCase()} ${String(input)}`);
      const stations = { red1: null, red2: null, red3: null, blue1: null, blue2: null, blue3: null };
      return new Response(
        JSON.stringify({
          channel: 13,
          channelBandwidth: '40MHz',
          redVlans: '10_20_30',
          blueVlans: '40_50_60',
          status: 'ACTIVE',
          stationStatuses: stations,
          syslogIpAddress: '10.0.100.40',
          version: 'VH-113_AP_PRACTICE_TEST',
        }),
      );
    }, realFetch);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (savedDryRun === undefined) delete process.env.DRY_RUN;
    else process.env.DRY_RUN = savedDryRun;
  });

  test('pFMS reads the real radio but never writes to it', async () => {
    const rm = new RadioManagerClass('http://192.0.2.2');
    rm.stopPolling();
    await (rm as unknown as { updateStatus(): Promise<void> }).updateStatus();
    await rm.commitConfiguration(); // the config-sync repair's path, with nothing configured here
    await rm.setSyslogIP('10.0.100.5');
    await rm.configure('slot1', robot);
    await rm.scan();
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(s => !s.startsWith('GET ') || s.includes('/scan/'))).toEqual([]);
  });
});

/** Six robots, one per station. */
async function fillField(rm: RadioManager): Promise<void> {
  for (const [i, slot] of StationNameList.entries()) {
    await rm.configure(slot, { ssid: `${1000 + i}-x`, wpaKey: 'passphrase' });
  }
}

describe('a team in line at a full field (2026-11-03: 114 held a slot for 2 h, off the Wi-Fi)', () => {
  test('waits without touching the radio, and says the field is full', async () => {
    const rm = manager();
    await fillField(rm);
    const commits = spyOn(rm as unknown as { doCommitConfiguration(): Promise<void> }, 'doCommitConfiguration');

    expect(await rm.configure('slot1', robot)).toEqual({ result: 'waiting', reason: 'full' });
    expect(commits).not.toHaveBeenCalled();
    const state = rm.getPendingState();
    expect(state.pending).toBe(true);
    expect(state.hold).toBe('full');
    expect(state.changes?.map(c => [c.ssid, c.station])).toEqual([['1234-Comp', null]]);
  });

  test('does not hold up other requests: a release goes straight through and the waiting robot takes the slot', async () => {
    const rm = manager();
    await fillField(rm);
    await rm.configure('slot1', robot);

    expect(await rm.configure('slot3', { ssid: '', wpaKey: '' })).toEqual({ result: 'applied' });
    expect(rm.getStationConfig('slot3')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState()).toEqual({ pending: false });
  });

  test('the team can leave the line without touching anything else waiting', async () => {
    const rm = manager();
    await fillField(rm);
    rm.setShouldHold(() => 'admin');
    await rm.configure('slot2', { ssid: '', wpaKey: '' }); // 1001-x's release waits for staff
    await rm.configure('slot1', robot);
    await rm.configure('slot1', other); // 5678: no room even after 1001-x leaves

    expect(rm.leaveLine('5678')).toBe(true);
    expect(rm.leaveLine('1001-x')).toBe(false); // a release is not a place in line
    expect(rm.getPendingState().changes?.map(c => c.ssid)).toEqual(['1001-x', '1234-Comp']);
  });

  test('staff applying a release later in the list still make room for it', async () => {
    const rm = manager();
    await fillField(rm);
    rm.setShouldHold(() => 'match');
    await rm.configure('slot1', robot);
    await rm.configure('slot2', { ssid: '', wpaKey: '' });

    expect(rm.getPendingState().changes?.find(c => c.ssid === '1234-Comp')?.station).toBe('slot2');
    await rm.applyPendingChanges();
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1234-Comp');
  });
});

describe('releasing a robot off the Wi-Fi for a team in line', () => {
  const realFetch = globalThis.fetch;
  const savedDryRun = process.env.DRY_RUN;
  const t0 = new Date('2026-11-03T20:00:00-08:00').getTime();
  const minute = 60_000;
  let linked: Set<StationName>;
  let rm: RadioManager;

  /** Poll the fake radio at a moment in time. */
  async function poll(at: number): Promise<void> {
    setSystemTime(new Date(at));
    await (rm as unknown as { updateStatus(): Promise<void> }).updateStatus();
    await new Promise(r => setTimeout(r, 0));
  }

  beforeEach(async () => {
    process.env.DRY_RUN = '1'; // the radio at 192.0.2.2 is only ever read
    linked = new Set(StationNameList);
    // A radio carrying whatever pFMS configured, with the robots in `linked` on it.
    globalThis.fetch = Object.assign(async () => {
      const stations: Record<string, unknown> = {};
      for (const slot of StationNameList) {
        const ssid = rm.getStationConfig(slot)?.ssid;
        stations[defaultSlotToRadio[slot]] = ssid
          ? {
              ssid,
              hashedWpaKey: 'hash',
              wpaKeySalt: 'salt',
              isLinked: linked.has(slot),
              macAddress: '',
              dataAgeMs: 0,
              signalDbm: -50,
              noiseDbm: -95,
              signalNoiseRatio: 45,
              rxRateMbps: 0,
              rxPackets: 0,
              rxBytes: 0,
              txRateMbps: 0,
              txPackets: 0,
              txBytes: 0,
              bandwidthUsedMbps: 0,
              connectionQuality: '',
            }
          : null;
      }
      return new Response(
        JSON.stringify({
          channel: 13,
          channelBandwidth: '40MHz',
          redVlans: '10_20_30',
          blueVlans: '40_50_60',
          status: 'ACTIVE',
          stationStatuses: stations,
          syslogIpAddress: '10.0.100.40',
          version: 'VH-113_AP_PRACTICE_TEST',
        }),
      );
    }, realFetch);
    rm = new RadioManagerClass('http://192.0.2.2');
    rm.stopPolling();
    setSystemTime(new Date(t0));
    await fillField(rm);
    rm.setIdleReleasePolicy(() => ({ minutes: 5, exempt: ssid => ssid.startsWith('1005') }));
    await poll(t0);
  });
  afterEach(() => {
    setSystemTime();
    globalThis.fetch = realFetch;
    if (savedDryRun === undefined) delete process.env.DRY_RUN;
    else process.env.DRY_RUN = savedDryRun;
  });

  test('a robot off long enough gives its slot to the waiting robot at once', async () => {
    linked.delete('slot2');
    await poll(t0 + minute);
    await poll(t0 + 7 * minute);

    expect(await rm.configure('slot1', robot)).toEqual({ result: 'applied' });
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState().idleReleases).toEqual([
      { ssid: '1001-x', at: t0 + 7 * minute, offlineMs: 7 * minute, forSsid: '1234-Comp' }, // last seen linked at t0
    ]);
  });

  test('a waiting robot gets the slot once a robot has been off for the limit', async () => {
    linked.delete('slot2');
    await poll(t0 + minute);
    expect(await rm.configure('slot1', robot)).toEqual({ result: 'waiting', reason: 'full' });

    await poll(t0 + 4 * minute);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1001-x'); // last seen linked at t0: 4 min, not yet

    await poll(t0 + 5 * minute);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1234-Comp');
    expect(rm.getPendingState().changes).toBeUndefined();
  });

  test('the robot off the longest goes first, one per waiting robot', async () => {
    linked.delete('slot4');
    await poll(t0 + minute);
    linked.delete('slot3');
    await poll(t0 + 2 * minute);
    await rm.configure('slot1', robot);

    await poll(t0 + 10 * minute);
    expect(rm.getStationConfig('slot4')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot3')?.ssid).toBe('1002-x');
  });

  test('never a robot on the Wi-Fi, nor a host robot', async () => {
    linked.delete('slot6'); // 1005-x: exempt
    await poll(t0 + minute);
    await rm.configure('slot1', robot);

    await poll(t0 + 60 * minute);
    expect(rm.getStationConfig('slot6')?.ssid).toBe('1005-x');
    expect(rm.getPendingState().changes?.map(c => c.ssid)).toEqual(['1234-Comp']);
  });

  test('nobody waiting: an idle robot keeps its slot', async () => {
    linked.delete('slot2');
    await poll(t0 + minute);
    await poll(t0 + 60 * minute);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1001-x');
  });

  test('not while the policy says no (a match on the field, the setting off)', async () => {
    rm.setIdleReleasePolicy(() => null);
    linked.delete('slot2');
    await poll(t0 + minute);
    await rm.configure('slot1', robot);

    await poll(t0 + 60 * minute);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1001-x');
  });

  test('time before the radio answered does not count as off the Wi-Fi', async () => {
    // A restart (or a radio outage) forgets when robots were last linked.
    rm = new RadioManagerClass('http://192.0.2.2');
    rm.stopPolling();
    rm.setIdleReleasePolicy(() => ({ minutes: 5, exempt: () => false }));
    linked.delete('slot2');
    await poll(t0 + 60 * minute); // first poll: the radio comes up now
    await rm.configure('slot1', robot);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1001-x');

    await poll(t0 + 66 * minute);
    expect(rm.getStationConfig('slot2')?.ssid).toBe('1234-Comp');
  });
});

describe('robots that connected by themselves', () => {
  test('go on together, in one radio change, on separate stations', async () => {
    const rm = manager();
    const commit = spyOn(rm, 'commitConfiguration');
    await rm.enableTogether([robot, other]);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rm.getStationConfig('slot1')?.ssid).toBe('1234-Comp');
    expect(rm.getStationConfig('slot2')?.ssid).toBe('5678');
  });

  test('wait like any request when a hold is on', async () => {
    const rm = manager();
    rm.setShouldHold(() => 'admin');
    await rm.enableTogether([robot]);
    expect(rm.getStationConfig('slot1')).toBeNull();
    expect(rm.getPendingState().hold).toBe('admin');
  });

  test('a robot already on the field is left alone', async () => {
    const rm = manager();
    await rm.configure('slot1', robot);
    const commit = spyOn(rm, 'commitConfiguration');
    await rm.enableTogether([robot]);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('what a reconfigure tells the teams', () => {
  let mod: {
    reconfigureChanges: typeof import('./radioManager.js').reconfigureChanges;
    expectedReconfigureMs: typeof import('./radioManager.js').expectedReconfigureMs;
    DEFAULT_RECONFIGURE_MS: number;
  };
  beforeAll(async () => {
    const { reconfigureChanges, expectedReconfigureMs, DEFAULT_RECONFIGURE_MS } = await import('./radioManager.js');
    mod = { reconfigureChanges, expectedReconfigureMs, DEFAULT_RECONFIGURE_MS };
  });

  test('only stations whose robot changes are listed', () => {
    const changes = mod.reconfigureChanges(
      { slot1: { ssid: '1234' }, slot2: { ssid: '5678' }, slot4: { ssid: '9999-beta' } },
      { slot1: { ssid: '1234' }, slot2: { ssid: '4321' }, slot3: { ssid: '254' }, slot5: { ssid: '' } },
    );
    expect(changes).toEqual([
      { station: 'slot2', from: '4321', to: '5678' },
      { station: 'slot3', from: '254' },
      { station: 'slot4', to: '9999-beta' },
    ]);
  });

  test('a radio that has not reported yet reads as empty', () => {
    expect(mod.reconfigureChanges({ slot6: { ssid: '1234' } }, undefined)).toEqual([{ station: 'slot6', to: '1234' }]);
  });

  test('the countdown is the median of recent reconfigures, 40 s before any', () => {
    expect(mod.expectedReconfigureMs([])).toBe(mod.DEFAULT_RECONFIGURE_MS);
    expect(mod.expectedReconfigureMs([30_000, 90_000, 32_000])).toBe(32_000);
    expect(mod.expectedReconfigureMs([30_000, 34_000])).toBe(32_000);
  });

  test('a manager starts idle with the default countdown', () => {
    const state = manager().getReconfigureState();
    expect(state).toEqual({ type: 'radioReconfigure', active: false, expectedMs: 40_000, changes: [] });
  });
});

describe('the network-ready listener', () => {
  test('hears each commit once the bridges are up, though the radio refused the change', async () => {
    // Its own tagged interface makes this one run the network step; the
    // backend is the dry-run one, nothing answers at this address, and on
    // PRACTICE firmware no dnsmasq starts.
    const rm = new RadioManagerClass('http://127.0.0.1:1', 'pfms-test0', 'PRACTICE');
    rm.stopPolling();
    const heard: string[] = [];
    rm.addNetworkReadyListener(() => heard.push(rm.getStationConfig('slot1')?.ssid ?? 'empty'));
    rm.addCommitCompleteListener(() => heard.push('commit complete'));
    await rm.configure('slot1', robot).catch(() => {});
    for (let i = 0; i < 200 && heard.length === 0; i++) await Bun.sleep(5);
    expect(heard[0]).toBe('1234-Comp');
  });
});
