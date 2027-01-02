import { afterEach, describe, expect, test } from 'bun:test';
import { problems } from './problems.js';
import { StopCuts } from './stopCuts.js';
import type { StationName } from './types.js';

let cuts: StopCuts;
afterEach(() => cuts.stop());

const shown = () => problems.list().filter(p => p.id.startsWith('stop-cut'));

function setup(kept: StationName[] = []) {
  const net = { broken: false, available: true, calls: [] as string[] };
  cuts = new StopCuts(
    {
      setCut: async (station, on) => {
        net.calls.push(`${station} ${on ? 'on' : 'off'}`);
        if (net.broken) throw new Error('iptables is busy');
      },
      available: () => net.available,
      robotOn: s => (s === 'slot1' ? '254' : s),
    },
    kept,
  );
  return net;
}

describe('StopCuts', () => {
  test('changes only what is different, and starts from what startup kept', async () => {
    const net = setup(['slot2']);
    cuts.update(s => s === 'slot1');
    cuts.update(s => s === 'slot1');
    await cuts.settled();
    expect(net.calls).toEqual(['slot1 on', 'slot2 off']);
    expect(shown()).toEqual([]);
  });

  test('a cut that fails is tried again until it is in place, and shown until then', async () => {
    const net = setup();
    net.broken = true;
    cuts.update(s => s === 'slot1');
    await cuts.settled();
    expect(shown()).toMatchObject([{ severity: 'critical', staff: true, title: "A stop didn't fully work: 254" }]);
    net.broken = false;
    await Bun.sleep(1200);
    expect(net.calls).toEqual(['slot1 on', 'slot1 on']);
    expect(shown()).toEqual([]);
  });

  test('a cut that cannot be lifted is a different problem', async () => {
    const net = setup(['slot1']);
    net.broken = true;
    cuts.update(() => false);
    await cuts.settled();
    expect(shown().map(p => p.id)).toEqual(['stop-cut-lift']);
    cuts.update(s => s === 'slot1'); // stopped again, and it never stopped being cut
    await cuts.settled();
    expect(shown()).toEqual([]);
  });

  test('an emptied firewall gets every cut back, once there is a field network', async () => {
    const net = setup();
    net.available = false;
    cuts.update(s => s === 'slot3');
    await cuts.settled();
    expect(net.calls).toEqual([]);
    net.available = true;
    cuts.flushed();
    await cuts.settled();
    cuts.flushed();
    await cuts.settled();
    expect(net.calls).toEqual(['slot3 on', 'slot3 on']);
  });
});
