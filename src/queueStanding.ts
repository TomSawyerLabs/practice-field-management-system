import type { Alliance, QueueState } from './types.js';

/** Where a team is in the match queue. */
export type QueueStanding =
  | {
      in: 'match';
      number: number;
      alliance: Alliance;
      when: string;
      scheduledAt?: number;
      onDeck: boolean;
      noShow: boolean;
    }
  | { in: 'line'; position: number; alliance?: Alliance }
  | { in: 'nothing' };

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

export function queueStanding(queue: QueueState, team: number): QueueStanding {
  const playing = queue.entries.find(e => e.status === 'playing' && (e.red.includes(team) || e.blue.includes(team)));
  const upcoming = queue.entries.filter(e => e.status === 'queued' || e.status === 'onDeck');
  const index = upcoming.findIndex(e => e.red.includes(team) || e.blue.includes(team));
  const entry = upcoming[index] ?? playing;
  if (entry) {
    const onDeck = entry.status === 'onDeck';
    return {
      in: 'match',
      number: entry.number,
      alliance: entry.red.includes(team) ? 'red' : 'blue',
      when:
        entry.status === 'playing'
          ? 'playing now'
          : onDeck
            ? 'on deck now'
            : index === 0
              ? 'next up'
              : `after ${index} more ${index === 1 ? 'match' : 'matches'}`,
      scheduledAt: entry.scheduledAt,
      onDeck,
      noShow: queue.noShows?.includes(team) ?? false,
    };
  }
  const position = queue.line.findIndex(l => l.team === team) + 1;
  if (position > 0) return { in: 'line', position, alliance: queue.line[position - 1].alliance };
  return { in: 'nothing' };
}

/** The text of a QR code that joins a Wi-Fi network when scanned. */
export function wifiQrText({ ssid, password }: { ssid: string; password: string }): string {
  const escape = (s: string) => s.replace(/[\\;,:"]/g, c => `\\${c}`);
  return password ? `WIFI:T:WPA;S:${escape(ssid)};P:${escape(password)};;` : `WIFI:T:nopass;S:${escape(ssid)};;`;
}
