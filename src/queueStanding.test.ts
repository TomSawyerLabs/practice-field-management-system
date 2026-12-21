import { describe, expect, test } from 'bun:test';
import { queueStanding, wifiQrText } from './queueStanding.js';
import type { QueueEntry, QueueState } from './types.js';

const match = (number: number, status: QueueEntry['status'], red: number[], blue: number[]): QueueEntry => ({
  id: `m${number}`,
  number,
  source: 'line',
  red,
  blue,
  status,
});
const queue = (entries: QueueEntry[], line: number[] = [], noShows?: number[]): QueueState => ({
  type: 'queueState',
  entries,
  line: line.map(team => ({ team, joinedAt: 0 })),
  settings: {
    lineOpen: true,
    lineAccess: 'anyone',
    online: false,
    shape: { red: 3, blue: 3 },
    noShowMinutes: null,
    allowShort: true,
  },
  noShows,
});

describe('where a team stands', () => {
  const q = queue(
    [
      match(1, 'played', [9], [8]),
      match(2, 'playing', [1], [2]),
      match(3, 'onDeck', [3], [4]),
      match(4, 'queued', [5], [6, 1]),
    ],
    [9, 7],
    [4],
  );

  test('in a match: the next one it is in, not the one it is playing', () => {
    expect(queueStanding(q, 2)).toMatchObject({ in: 'match', number: 2, alliance: 'blue', when: 'playing now' });
    expect(queueStanding(q, 3)).toMatchObject({ in: 'match', number: 3, alliance: 'red', onDeck: true, noShow: false });
    expect(queueStanding(q, 4)).toMatchObject({ number: 3, noShow: true });
    expect(queueStanding(q, 1)).toMatchObject({ number: 4, alliance: 'blue', when: 'after 1 more match' });
  });

  test('in the line, or nowhere; a match already played does not count', () => {
    expect(queueStanding(q, 9)).toEqual({ in: 'line', position: 1, alliance: undefined });
    expect(queueStanding(q, 7)).toMatchObject({ position: 2 });
    expect(queueStanding(q, 77)).toEqual({ in: 'nothing' });
  });
});

describe('the Wi-Fi QR code', () => {
  test('escapes what the format uses', () => {
    expect(wifiQrText({ ssid: 'Shop; Guest', password: 'a:b"c\\d,' })).toBe(
      'WIFI:T:WPA;S:Shop\\; Guest;P:a\\:b\\"c\\\\d\\,;;',
    );
  });
  test('an open network has no password', () => {
    expect(wifiQrText({ ssid: 'Guest', password: '' })).toBe('WIFI:T:nopass;S:Guest;;');
  });
});
