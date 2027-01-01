import { describe, expect, test } from 'bun:test';
import { DriveSessions, DS_STALE_TIMEOUT_MS, type BlockRule, type DnatRule } from './driveSessions.js';
import type { StationName } from './types.js';

/** A field: radio config, kernel, route preferences and match engine, all
 *  in memory, with a clock the test moves. */
function field(radio: Partial<Record<StationName, string>> = {}) {
  let clock = 1_000_000;
  const dnat = new Map<string, number>(); // "slot|team|ip" → copies in the kernel
  const blocks = new Set<string>(); // "slot|ip"
  const routes = new Map<string, StationName>();
  const engine = new Map<StationName, string>();
  const calls = { addDnat: 0, removeDnat: 0 };
  const failRemove = { times: 0 };
  /** Robots only their logged-in laptops reach, and those laptops. */
  const locked = new Map<string, Set<string>>();
  const log: string[] = [];
  const k = (r: DnatRule) => `${r.station}|${r.team}|${r.dsIp}`;

  const ds = new DriveSessions({
    robotOn: s => radio[s] ?? null,
    mayReach: (robot, ip) => locked.get(robot)?.has(ip) ?? true,
    addDnat: async r => {
      calls.addDnat++;
      dnat.set(k(r), (dnat.get(k(r)) ?? 0) + 1);
    },
    removeDnat: async (r, copies) => {
      calls.removeDnat++;
      if (failRemove.times > 0) {
        failRemove.times--;
        throw new Error('iptables busy');
      }
      const left = (dnat.get(k(r)) ?? 0) - copies;
      if (left > 0) dnat.set(k(r), left);
      else dnat.delete(k(r));
    },
    addBlock: async r => void blocks.add(`${r.station}|${r.dsIp}`),
    removeBlock: async r => void blocks.delete(`${r.station}|${r.dsIp}`),
    routeOf: ip => routes.get(ip) ?? null,
    setRoute: async (ip, station) => void routes.set(ip, station),
    clearRoute: async ip => void routes.delete(ip),
    engineSetDs: (s, ip) => void engine.set(s, ip),
    engineClearDs: s => void engine.delete(s),
    changed: () => {},
    info: m => log.push(m),
    warn: m => log.push(m),
    error: m => log.push(m),
    now: () => clock,
  });

  return {
    ds,
    radio,
    dnat,
    blocks,
    routes,
    engine,
    calls,
    failRemove,
    log,
    /** Only these laptops reach the robot from now on. */
    lock(robot: string, ...ips: string[]) {
      locked.set(robot, new Set(ips));
      ds.accessChanged();
    },
    unlock(robot: string) {
      locked.delete(robot);
      ds.accessChanged();
    },
    /** Apply a radio change, the way Apply now does. */
    apply(change: Partial<Record<StationName, string | null>>) {
      for (const [s, ssid] of Object.entries(change) as [StationName, string | null][]) {
        if (ssid) radio[s] = ssid;
        else delete radio[s];
      }
      ds.configChanged();
    },
    advance(ms: number) {
      clock += ms;
    },
    /** Let the kernel sync finish. */
    settle: () => ds.sync(),
  };
}

// Laptop addresses on the guest Wi-Fi, from the 2026-09-27 journal.
const LAPTOP_840 = '10.55.48.12';
const LAPTOP_751 = '10.55.165.238';
const LAPTOP_4159 = '10.55.59.170';

describe('a laptop drives its team’s robot', () => {
  test('the first handshake starts driving: DNAT, route and match engine all point at it', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    expect([...f.dnat.keys()]).toEqual([`slot4|840|${LAPTOP_840}`]);
    expect(f.routes.get(LAPTOP_840)).toBe('slot4');
    expect(f.engine.get('slot4')).toBe(LAPTOP_840);
    expect(f.ds.sessionsByStation().slot4?.dsIp).toBe(LAPTOP_840);
  });

  test('a burst of handshakes installs one DNAT rule, not one per message', async () => {
    const f = field({ slot4: '840-FuriousG' });
    for (let i = 0; i < 5; i++) f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    expect(f.calls.addDnat).toBe(1);
    expect(f.dnat.get(`slot4|840|${LAPTOP_840}`)).toBe(1);
  });

  test('a laptop with no robot on the field drives nothing', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_751, 751);
    await f.settle();
    expect(f.dnat.size).toBe(0);
    expect(f.ds.laptopOn('slot4')).toBeUndefined();
  });
});

describe('a slot changes hands (2026-09-27, slot4: 840 → 751)', () => {
  test('the new team’s only laptop drives, and is never called a duplicate', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();

    f.apply({ slot4: '751-robotRadio' });
    // 840's laptop is still on the guest Wi-Fi, handshaking every few seconds.
    f.ds.heard(LAPTOP_840, 840);
    f.ds.heard(LAPTOP_840);
    f.ds.heard(LAPTOP_751, 751);
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();

    expect(f.ds.laptopOn('slot4')).toBe(LAPTOP_751);
    expect(f.ds.blockedByStation()).toEqual({});
    expect(f.blocks.size).toBe(0);
    expect([...f.dnat.keys()]).toEqual([`slot4|751|${LAPTOP_751}`]);
    expect(f.engine.get('slot4')).toBe(LAPTOP_751);
    expect(f.routes.has(LAPTOP_840)).toBe(false);
    expect(f.routes.get(LAPTOP_751)).toBe('slot4');
    expect(f.log.some(l => l.startsWith('Blocked duplicate DS'))).toBe(false);
  });

  test('the new laptop handshaking before the old session is cleaned up still wins', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();

    f.radio.slot4 = '751-robotRadio'; // radio changed, listener not run yet
    f.ds.heard(LAPTOP_751, 751);
    f.ds.heard(LAPTOP_840);
    f.ds.configChanged();
    await f.settle();

    expect(f.ds.laptopOn('slot4')).toBe(LAPTOP_751);
    expect(f.engine.get('slot4')).toBe(LAPTOP_751);
    expect([...f.dnat.keys()]).toEqual([`slot4|751|${LAPTOP_751}`]);
  });

  test('a laptop that was waiting for its robot takes it the moment the change applies', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    f.ds.heard(LAPTOP_4159, 4159); // 4159 asked for the slot; held by the match
    await f.settle();

    f.apply({ slot4: '4159' });
    await f.settle();
    expect(f.ds.laptopOn('slot4')).toBe(LAPTOP_4159);
  });

  test('the slot’s old rule is removed before the new one goes in', async () => {
    const f = field({ slot1: '972-radio5' });
    f.ds.heard('10.55.153.222', 972);
    await f.settle();
    const order: string[] = [];
    f.log.length = 0;
    f.apply({ slot1: '751-robotRadio' });
    f.ds.heard(LAPTOP_751, 751);
    await f.settle();
    for (const l of f.log) if (l.startsWith('DNAT rule')) order.push(l.split(':')[0]);
    expect(order).toEqual(['DNAT rule removed', 'DNAT rule added']);
  });
});

describe('a robot moves to another slot', () => {
  test('keeps its laptop; the rules follow the robot', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();

    f.apply({ slot4: null, slot1: '840-FuriousG' });
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
    expect([...f.dnat.keys()]).toEqual([`slot1|840|${LAPTOP_840}`]);
    expect(f.engine.has('slot4')).toBe(false);
    expect(f.engine.get('slot1')).toBe(LAPTOP_840);
    expect(f.routes.get(LAPTOP_840)).toBe('slot1');
  });
});

describe('two laptops for one robot', () => {
  test('the second is blocked until the first goes quiet', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    f.ds.heard('10.55.1.1', 840);
    await f.settle();
    expect(f.ds.blockedByStation()).toEqual({ slot4: ['10.55.1.1'] });
    expect(f.blocks.has('slot4|10.55.1.1')).toBe(true);

    // The first laptop closes; the second keeps talking.
    f.advance(DS_STALE_TIMEOUT_MS / 2);
    f.ds.heard('10.55.1.1', 840);
    f.advance(DS_STALE_TIMEOUT_MS / 2 + 1);
    f.ds.heard('10.55.1.1', 840);
    f.ds.sweep();
    f.ds.heard('10.55.1.1', 840);
    await f.settle();
    expect(f.ds.laptopOn('slot4')).toBe('10.55.1.1');
    expect(f.blocks.size).toBe(0);
    expect([...f.dnat.keys()]).toEqual([`slot4|840|10.55.1.1`]);
  });
});

describe('a second laptop whose TCP connection flaps (114, 2026-10-28)', () => {
  const DRIVER = '10.55.150.65';
  const SECOND = '10.55.231.82';
  const FLAP_MS = 6_000;

  /** Both laptops on the robot, the second one blocked. */
  async function blockedSecond(radio: Partial<Record<StationName, string>> = { slot3: '114-Eaglestrike' }) {
    const f = field(radio);
    f.ds.heard(DRIVER, 114);
    f.ds.heard(SECOND, 114);
    await f.settle();
    expect(f.blocks.has(`slot3|${SECOND}`)).toBe(true);
    return f;
  }

  /** One flap of the second laptop: its connection closes, and it handshakes
   *  again ~6 s later. The driver keeps talking unless told it went quiet. */
  async function flap(f: Awaited<ReturnType<typeof blockedSecond>>, { driverQuiet = false } = {}) {
    f.ds.disconnected(SECOND);
    await f.settle();
    if (!driverQuiet) expect(f.blocks.has(`slot3|${SECOND}`)).toBe(true);
    f.advance(FLAP_MS);
    if (!driverQuiet) f.ds.heard(DRIVER, 114);
    f.ds.sweep();
    await f.settle();
    if (!driverQuiet) expect(f.blocks.has(`slot3|${SECOND}`)).toBe(true);
    f.ds.heard(SECOND, 114);
    await f.settle();
  }

  test('stays off the robot through every gap, for the whole 3 minutes', async () => {
    const f = await blockedSecond();
    for (let i = 0; i < 34; i++) await flap(f);
    expect(f.ds.blockedByStation()).toEqual({ slot3: [SECOND] });
    expect(f.ds.laptopOn('slot3')).toBe(DRIVER);
    expect(f.log.filter(l => l.startsWith('Blocked duplicate DS'))).toHaveLength(1);
    expect(f.log.filter(l => l.startsWith('Unblocked duplicate DS'))).toHaveLength(0);
  });

  test('takes the robot once the driver goes quiet', async () => {
    const f = await blockedSecond();
    await flap(f);
    for (let t = 0; t <= DS_STALE_TIMEOUT_MS + FLAP_MS; t += FLAP_MS) await flap(f, { driverQuiet: true });
    expect(f.ds.laptopOn('slot3')).toBe(SECOND);
    expect(f.blocks.size).toBe(0);
    expect([...f.dnat.keys()]).toEqual([`slot3|114|${SECOND}`]);
  });

  test('is freed when the driver stops driving', async () => {
    const f = await blockedSecond();
    f.ds.drive(DRIVER, null);
    await f.settle();
    expect(f.blocks.size).toBe(0);
  });

  test('is freed when the robot leaves the field', async () => {
    const f = await blockedSecond();
    f.apply({ slot3: null });
    await f.settle();
    expect(f.blocks.size).toBe(0);
    expect(f.ds.blockedByStation()).toEqual({});
  });

  test('a close after the driver went stale frees it before the next sweep', async () => {
    const f = await blockedSecond();
    f.advance(DS_STALE_TIMEOUT_MS / 2);
    f.ds.heard(SECOND, 114);
    f.advance(DS_STALE_TIMEOUT_MS / 2 + 1);
    f.ds.disconnected(SECOND);
    await f.settle();
    expect(f.blocks.size).toBe(0);
  });

  test('a laptop that really left is unblocked once it has been quiet long enough', async () => {
    const f = await blockedSecond();
    f.ds.disconnected(SECOND);
    f.advance(DS_STALE_TIMEOUT_MS / 2);
    f.ds.heard(DRIVER, 114);
    f.advance(DS_STALE_TIMEOUT_MS / 2 + 1);
    f.ds.heard(DRIVER, 114);
    f.ds.sweep();
    await f.settle();
    expect(f.blocks.size).toBe(0);
    expect(f.ds.laptopOn('slot3')).toBe(DRIVER);
  });

  test('switched to another team, it drives that team’s robot and leaves the old one', async () => {
    const f = await blockedSecond({ slot3: '114-Eaglestrike', slot5: '840-FuriousG' });
    f.ds.heard(SECOND, 840);
    await f.settle();
    expect(f.blocks.size).toBe(0);
    expect(f.ds.laptopOn('slot5')).toBe(SECOND);
  });

  test('switched to a team with no robot here, it is released too', async () => {
    const f = await blockedSecond();
    f.ds.heard(SECOND, 751);
    await f.settle();
    expect(f.blocks.size).toBe(0);
  });
});

describe('a blocked laptop of a team with two robots', () => {
  const DRIVER = '10.55.3.3';
  const SECOND = '10.55.4.4';

  async function blockedOnComp() {
    const f = field({ slot2: '1234-Comp', slot5: '1234-Practice' });
    f.ds.drive(DRIVER, 'slot2');
    f.ds.heard(SECOND, 1234);
    f.ds.drive(SECOND, 'slot2');
    await f.settle();
    expect(f.blocks.has(`slot2|${SECOND}`)).toBe(true);
    return f;
  }

  test('driving the other robot lifts the block', async () => {
    const f = await blockedOnComp();
    f.ds.drive(SECOND, 'slot5');
    await f.settle();
    expect(f.ds.laptopOn('slot5')).toBe(SECOND);
    expect(f.blocks.size).toBe(0);
    expect(f.ds.blockedByStation()).toEqual({});
  });

  test('the stop button lifts the block', async () => {
    const f = await blockedOnComp();
    f.ds.drive(SECOND, null);
    await f.settle();
    expect(f.blocks.size).toBe(0);
  });

  test('a laptop already driving is refused the other robot, not blocked', async () => {
    const f = await blockedOnComp();
    f.ds.drive(SECOND, 'slot5');
    f.ds.drive(SECOND, 'slot2');
    await f.settle();
    expect(f.ds.laptopOn('slot5')).toBe(SECOND);
    expect(f.ds.laptopOn('slot2')).toBe(DRIVER);
    expect(f.blocks.size).toBe(0);
  });
});

describe('two robots of one team', () => {
  test('nothing is driven automatically; the Drive button picks', async () => {
    const f = field({ slot2: '1234-Comp', slot5: '1234-Practice' });
    f.ds.heard('10.55.2.2', 1234);
    await f.settle();
    expect(f.dnat.size).toBe(0);

    f.ds.drive('10.55.2.2', 'slot5');
    await f.settle();
    expect(f.ds.laptopOn('slot5')).toBe('10.55.2.2');
    expect(f.ds.stationDrivenBy('10.55.2.2', 1234)).toBe('slot5');

    f.ds.drive('10.55.2.2', 'slot2'); // switch robots
    await f.settle();
    expect(f.ds.laptopOn('slot5')).toBeUndefined();
    expect(f.ds.laptopOn('slot2')).toBe('10.55.2.2');
    expect([...f.dnat.keys()]).toEqual(['slot2|1234|10.55.2.2']);

    f.ds.drive('10.55.2.2', null);
    await f.settle();
    expect(f.dnat.size).toBe(0);
    expect(f.routes.size).toBe(0);
  });
});

describe('two robots of one team, after a laptop’s session lapses', () => {
  // 1967-Elsa's laptop at 12:11 on 2026-10-12: quiet for 20 s, then back.
  const ELSA_LAPTOP = '10.55.19.67';
  const OTHER_LAPTOP = '10.55.19.68';

  test('the laptop gets the robot it was driving back when its DS returns', async () => {
    const f = field({ slot1: '1967-Elsa', slot2: '1967-Olaf' });
    f.ds.heard(ELSA_LAPTOP, 1967);
    f.ds.drive(ELSA_LAPTOP, 'slot1');
    await f.settle();

    f.advance(DS_STALE_TIMEOUT_MS + 1);
    f.ds.sweep();
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();

    f.ds.heard(ELSA_LAPTOP, 1967);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(ELSA_LAPTOP);
    expect([...f.dnat.keys()]).toEqual(['slot1|1967|10.55.19.67']);
  });

  test('but not if another laptop has taken that robot meanwhile', async () => {
    const f = field({ slot1: '1967-Elsa', slot2: '1967-Olaf' });
    f.ds.heard(ELSA_LAPTOP, 1967);
    f.ds.drive(ELSA_LAPTOP, 'slot1');
    f.advance(DS_STALE_TIMEOUT_MS + 1);
    f.ds.sweep();
    f.ds.heard(OTHER_LAPTOP, 1967);
    f.ds.drive(OTHER_LAPTOP, 'slot1');
    await f.settle();

    f.ds.heard(ELSA_LAPTOP, 1967);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(OTHER_LAPTOP);
    // ...and it is not treated as a duplicate of that robot either
    expect(f.blocks.size).toBe(0);
  });

  test('nor after the laptop stopped driving on purpose', async () => {
    const f = field({ slot1: '1967-Elsa', slot2: '1967-Olaf' });
    f.ds.heard(ELSA_LAPTOP, 1967);
    f.ds.drive(ELSA_LAPTOP, 'slot1');
    f.ds.drive(ELSA_LAPTOP, null);
    f.ds.heard(ELSA_LAPTOP, 1967);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
  });
});

describe('sessions end', () => {
  test('when the laptop goes quiet', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    f.advance(DS_STALE_TIMEOUT_MS + 1);
    f.ds.sweep();
    await f.settle();
    expect(f.ds.laptopOn('slot4')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
    expect(f.engine.size).toBe(0);
  });

  test('when the laptop’s DS is switched to another team', async () => {
    const f = field({ slot4: '840-FuriousG', slot1: '751-robotRadio' });
    f.ds.heard(LAPTOP_840, 840);
    f.ds.heard(LAPTOP_840, 751);
    await f.settle();
    expect(f.ds.laptopOn('slot4')).toBeUndefined();
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
  });

  test('telemetry-only messages keep a session alive but never start one', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard('10.84.0.2'); // a robot-network device we never heard a team from
    await f.settle();
    expect(f.dnat.size).toBe(0);

    f.ds.heard(LAPTOP_840, 840);
    f.advance(DS_STALE_TIMEOUT_MS - 1);
    f.ds.heard(LAPTOP_840);
    f.advance(DS_STALE_TIMEOUT_MS - 1);
    f.ds.sweep();
    expect(f.ds.laptopOn('slot4')).toBe(LAPTOP_840);
  });
});

describe('the kernel is reconciled, not edited in place', () => {
  test('a failed removal is retried on the next sync', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    f.failRemove.times = 5; // fails on every pass until the kernel recovers
    f.apply({ slot4: null });
    await f.settle();
    expect(f.dnat.size).toBe(1); // still in the kernel
    f.failRemove.times = 0;
    f.ds.sweep();
    await f.settle();
    expect(f.dnat.size).toBe(0);
  });

  test('a route preference dropped behind our back is put back', async () => {
    const f = field({ slot4: '840-FuriousG' });
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    f.routes.delete(LAPTOP_840);
    f.ds.sweep();
    await f.settle();
    expect(f.routes.get(LAPTOP_840)).toBe('slot4');
  });
});

describe('after a graceful restart', () => {
  test('a rule that still matches the robot on its slot becomes its session again', async () => {
    const f = field({ slot4: '840-FuriousG' });
    const rule: DnatRule = { station: 'slot4', team: 840, dsIp: LAPTOP_840 };
    f.dnat.set(`slot4|840|${LAPTOP_840}`, 1);
    f.routes.set(LAPTOP_840, 'slot4');
    f.ds.restore([rule], []);
    await f.settle();
    expect(f.ds.laptopOn('slot4')).toBe(LAPTOP_840);
    expect(f.calls.addDnat).toBe(0);
    expect(f.calls.removeDnat).toBe(0);
  });

  test('duplicate copies left by the old race are all removed once the robot has left', async () => {
    const f = field({ slot4: '751-robotRadio' });
    const rule: DnatRule = { station: 'slot4', team: 840, dsIp: LAPTOP_840 };
    f.dnat.set(`slot4|840|${LAPTOP_840}`, 4);
    f.ds.restore([rule, rule, rule, rule], []);
    await f.settle();
    expect(f.dnat.size).toBe(0);
    expect(f.ds.laptopOn('slot4')).toBeUndefined();
  });

  test('leftover duplicate-DS blocks are lifted', async () => {
    const f = field({ slot4: '4159' });
    const block: BlockRule = { station: 'slot4', dsIp: LAPTOP_4159 };
    f.blocks.add(`slot4|${LAPTOP_4159}`);
    f.ds.restore([], [block]);
    await f.settle();
    expect(f.blocks.size).toBe(0);
  });
});

describe('a second laptop for a driven robot is a duplicate', () => {
  test('only while the first laptop is actively driving', () => {
    const f = field({ slot1: '840' });
    f.ds.heard(LAPTOP_840, 840);
    const second = '10.55.14.73';
    expect(f.ds.isDuplicateOn('slot1', second)).toBe(true);
    expect(f.ds.isDuplicateOn('slot1', LAPTOP_840)).toBe(false);
    // The driver's laptop goes quiet: the second one may take over.
    f.advance(DS_STALE_TIMEOUT_MS + 1);
    expect(f.ds.isDuplicateOn('slot1', second)).toBe(false);
  });

  test('nobody is a duplicate on a station nobody drives', () => {
    const f = field({ slot1: '840' });
    expect(f.ds.isDuplicateOn('slot1', LAPTOP_840)).toBe(false);
  });
});

describe("a robot only its team's logged-in laptops reach", () => {
  const STRANGER = '10.55.14.73';

  test("a stranger's Driver Station set to the team's number gets nothing", async () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.ds.heard(STRANGER, 840);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
    expect(f.engine.has('slot1')).toBe(false);
    expect(f.ds.isShutOut(STRANGER)).toBe(true);
    expect(f.ds.shutOutByStation()).toEqual({ slot1: [STRANGER] });
  });

  test("and doesn't make the team's own laptop the duplicate", async () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.ds.heard(STRANGER, 840);
    expect(f.ds.isDuplicateOn('slot1', LAPTOP_840)).toBe(false);
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
    // The firewall already keeps the stranger out, so it isn't blocked too.
    f.ds.heard(STRANGER, 840);
    await f.settle();
    expect(f.blocks.size).toBe(0);
    expect(f.ds.blockedByStation()).toEqual({});
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
  });

  test('drive from its page is refused too', async () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.ds.drive(STRANGER, 'slot1');
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
  });

  test('locking it ends the session of a laptop that is not logged in', async () => {
    const f = field({ slot1: '840' });
    f.ds.heard(STRANGER, 840);
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(STRANGER);
    expect(f.blocks.has(`slot1|${LAPTOP_840}`)).toBe(true);

    f.lock('840', LAPTOP_840);
    await f.settle();
    // The team's laptop, held off as the duplicate until now, takes over.
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
    expect(f.blocks.size).toBe(0);
    expect([...f.dnat.keys()]).toEqual([`slot1|840|${LAPTOP_840}`]);
  });

  test('a laptop already talking to us drives as soon as it logs in', async () => {
    const f = field({ slot1: '840' });
    f.lock('840');
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    f.lock('840', LAPTOP_840);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
    expect(f.ds.isShutOut(LAPTOP_840)).toBe(false);
  });

  test('logging out ends its session, and unlocking gives it back', async () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.ds.heard(LAPTOP_840, 840);
    await f.settle();
    f.lock('840');
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
    f.unlock('840');
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBe(LAPTOP_840);
  });

  test('a restart does not bring back a session it may not have', async () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.dnat.set(`slot1|840|${STRANGER}`, 1);
    f.ds.restore([{ station: 'slot1', team: 840, dsIp: STRANGER }], []);
    await f.settle();
    expect(f.ds.laptopOn('slot1')).toBeUndefined();
    expect(f.dnat.size).toBe(0);
  });

  test('a laptop is shut out only when it reaches none of the robots it speaks for', () => {
    const f = field({ slot1: '840', slot2: '751' });
    f.lock('840', LAPTOP_840);
    expect(f.ds.isShutOut(STRANGER)).toBe(false); // never heard, no team
    expect(f.ds.isShutOut(STRANGER, 840)).toBe(true);
    expect(f.ds.isShutOut(STRANGER, 751)).toBe(false);
    expect(f.ds.isShutOut(STRANGER, 4159)).toBe(false); // no such robot here
  });

  test('one that went quiet is no longer listed', () => {
    const f = field({ slot1: '840' });
    f.lock('840', LAPTOP_840);
    f.ds.heard(STRANGER, 840);
    f.advance(DS_STALE_TIMEOUT_MS + 1);
    f.ds.sweep();
    expect(f.ds.shutOutByStation()).toEqual({});
  });
});
