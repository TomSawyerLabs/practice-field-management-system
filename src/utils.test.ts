import { describe, expect, test } from 'bun:test';
import CIDRMatcher from 'cidr-matcher';
import { isUpdateSetupSettings } from './types.js';
import type { DiscoveredHost, QueueEntry } from './types.js';
import {
  describeIp,
  getRealClientIp,
  hostTeamsInEffect,
  isRobotOfTeams,
  queueInUse,
  robotNameOf,
  teamLabelAmong,
  teamOfSsid,
  teamSubnet,
} from './utils.js';
import { accessOf } from './wsAccess.js';

describe('describeIp', () => {
  const host = (ip: string, more: Partial<DiscoveredHost> = {}): DiscoveredHost => ({
    ip,
    alive: true,
    firstSeen: 0,
    lastSeen: 0,
    onlineSince: 0,
    ...more,
  });
  const web = (label: string): Partial<DiscoveredHost> => ({ services: [{ kind: 'web', port: 80, label }] });

  test('the robot controller is named for what its page says it is', () => {
    expect(describeIp(host('10.28.54.2', web('roboRIO')))).toBe('roboRIO');
    expect(describeIp(host('10.28.54.2', web('SystemCore')))).toBe('SystemCore');
    expect(describeIp(host('10.28.54.2', web('Systemcore')))).toBe('SystemCore');
  });
  test('a controller that has not said is neither', () => {
    expect(describeIp(host('10.28.54.2'))).toBe('Robot controller');
    expect(describeIp(host('10.28.54.2', { services: [{ kind: 'ssh' }] }))).toBe('Robot controller');
  });
  test('other addresses by their place in the subnet', () => {
    expect(describeIp(host('10.28.54.1'))).toBe('Radio');
    expect(describeIp(host('10.28.54.150'))).toBe('DHCP client');
    expect(describeIp(host('10.28.54.11'))).toBeNull();
    expect(describeIp(host('10.0.0.2', { source: 'conntrack' }))).toBe('Guest Network');
  });
});

describe('teamOfSsid', () => {
  test('reads the number before the first hyphen', () => {
    expect(teamOfSsid('1234-Comp')).toBe(1234);
    expect(teamOfSsid('5940')).toBe(5940);
  });
  test('null for nothing, or no leading number', () => {
    expect(teamOfSsid('')).toBeNull();
    expect(teamOfSsid(undefined)).toBeNull();
    expect(teamOfSsid('robot-1234')).toBeNull();
  });
});

describe('host teams', () => {
  const settings = { hostTeams: [1967, 5940] };
  const queue = (lineOpen: boolean, ...statuses: QueueEntry['status'][]) => ({
    settings: {
      lineOpen,
      lineAccess: 'anyone' as const,
      online: false,
      shape: { red: 3, blue: 3 },
      noShowMinutes: null,
      allowShort: true,
    },
    entries: statuses.map(status => ({ status }) as QueueEntry),
  });

  test('every robot of a host team counts, and no other', () => {
    expect(isRobotOfTeams('1967-Elsa', settings.hostTeams)).toBe(true);
    expect(isRobotOfTeams('5940', settings.hostTeams)).toBe(true);
    expect(isRobotOfTeams('254', settings.hostTeams)).toBe(false);
    expect(isRobotOfTeams('robot-1967', settings.hostTeams)).toBe(false);
  });

  test('the queue is in use with its line open, or a match lined up or playing', () => {
    expect(queueInUse(queue(true))).toBe(true);
    expect(queueInUse(queue(false, 'queued'))).toBe(true);
    expect(queueInUse(queue(false, 'onDeck'))).toBe(true);
    expect(queueInUse(queue(false, 'playing'))).toBe(true);
    expect(queueInUse(queue(false))).toBe(false);
    expect(queueInUse(queue(false, 'played', 'skipped'))).toBe(false);
  });

  test('nobody is the host while the queue is in use, and the list is back once it is done', () => {
    expect(hostTeamsInEffect(settings, queue(true))).toEqual([]);
    expect(hostTeamsInEffect(settings, queue(false, 'queued', 'played'))).toEqual([]);
    expect(hostTeamsInEffect(settings, queue(false, 'played'))).toEqual([1967, 5940]);
  });

  test('a page with no queue state yet, or a field with no host team', () => {
    expect(hostTeamsInEffect(settings, null)).toEqual([1967, 5940]);
    expect(hostTeamsInEffect({}, queue(false))).toEqual([]);
  });

  test('only an admin can change them, and only to real team numbers', () => {
    expect(accessOf('updateSetupSettings')).toBe('admin');
    const update = (settings: unknown) => isUpdateSetupSettings({ type: 'updateSetupSettings', settings });
    expect(update({ hostTeams: [1967, 5940] })).toBe(true);
    expect(update({ hostTeams: [] })).toBe(true);
    expect(update({ hostTeams: [1967.5] })).toBe(false);
    expect(update({ hostTeams: [0] })).toBe(false);
    expect(update({ hostTeams: '1967' })).toBe(false);
  });
});

describe('teamLabelAmong', () => {
  const elsa = { teamNumber: 1967, robot: '1967-Elsa' };
  const lupe = { teamNumber: 1967, robot: '1967-Lupe' };
  const other = { teamNumber: 5940, robot: '5940' };

  test('just the number when the team has one robot here', () => {
    expect(teamLabelAmong(elsa, [elsa, other])).toBe('1967');
  });

  test("the robot's name when the team has two robots here", () => {
    expect(teamLabelAmong(elsa, [elsa, lupe, other])).toBe('1967 Elsa');
    expect(teamLabelAmong(lupe, [elsa, lupe, undefined])).toBe('1967 Lupe');
  });

  test('a robot without a suffix is named by its whole SSID; no team is null', () => {
    expect(robotNameOf('1967')).toBe('1967');
    expect(teamLabelAmong({ teamNumber: null, robot: null }, [elsa])).toBeNull();
    // Recorded before robots were tracked: no name to add
    expect(teamLabelAmong({ teamNumber: 1967 }, [{ teamNumber: 1967 }, lupe])).toBe('1967');
  });
});

describe('teamSubnet', () => {
  test('splits the team number into the 10.TE.AM octets', () => {
    expect(teamSubnet(1967)).toBe('10.19.67');
    expect(teamSubnet(254)).toBe('10.2.54');
    expect(teamSubnet(8)).toBe('10.0.8');
    expect(teamSubnet(10000)).toBe('10.100.0');
  });
});

describe('getRealClientIp', () => {
  // The live list: Caddy on loopback, and 10/8 for proxies on other hosts.
  const trusted = new CIDRMatcher(['127.0.0.1/8', '::1/128', '10.0.0.0/8']);
  const peer = '::ffff:127.0.0.1';
  const read = (xff: string | string[] | undefined, from = peer) =>
    getRealClientIp(from, { 'x-forwarded-for': xff }, trusted);

  test('a client one proxy away', () => {
    expect(read('203.0.113.7')).toBe('203.0.113.7');
    expect(read('10.55.65.20')).toBe('10.55.65.20');
  });

  test('what Caddy forwards from Cloudflare: a forged address on the left is not believed', () => {
    // Seen on a real Caddy with trusted_proxies_strict: it keeps what its
    // trusted upstream sent, and appends that upstream.
    expect(read('10.20.0.50, 203.0.113.7, 198.51.100.14')).toBe('198.51.100.14');
    expect(read('127.0.0.1, 172.70.176.14')).toBe('172.70.176.14');
  });

  test('proxies we trust are walked past', () => {
    expect(read('203.0.113.7, 10.0.100.5')).toBe('203.0.113.7');
    expect(read('10.20.0.50, 203.0.113.7, 10.0.100.5')).toBe('203.0.113.7');
  });

  test('all trusted: the client is the leftmost', () => {
    expect(read('10.55.65.20, 10.0.100.5')).toBe('10.55.65.20');
  });

  test('repeated headers count as one list', () => {
    expect(read(['10.20.0.50', '203.0.113.7'])).toBe('203.0.113.7');
  });

  test('junk is an untrusted address, never a way through', () => {
    expect(read('10.20.0.50, unknown')).toBe('unknown');
    expect(read('10.20.0.50, [::1]:443')).toBe('[::1]:443');
  });

  test('an empty header falls back to the peer', () => {
    expect(read(' , ')).toBe(peer);
  });

  test('only a trusted peer is asked', () => {
    expect(read('10.20.0.50', '203.0.113.7')).toBe('203.0.113.7');
    expect(getRealClientIp('10.55.65.20', { 'x-forwarded-for': '203.0.113.7' })).toBe('10.55.65.20');
  });
});
