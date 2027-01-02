/**
 * What the demo field remembers from before it was started: this morning's
 * matches and robots, a timelapse of them, and a few weeks of visits. Written
 * to pFMS's own files in the current directory, before pFMS starts.
 *
 * Its field camera is camera.ts; the timelapse is the film film.ts drew.
 */
import { copyFileSync, existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import type { Alliance, MatchHistoryEntry, StationName, UsageSession } from '../../src/types.ts';
import { REBUILT_2026 } from '../../src/game/builtin.ts';
import { TIMELAPSE_DEFAULTS } from '../../src/types.ts';
import { CAMERA_URL, LAPTOPS } from './teams.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const now = Date.now();
let seed = 20261;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a: number, b: number) => a + random() * (b - a);
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data, null, 2));
const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

write('setup-config.json', {
  version: 1,
  // The container has no sound card.
  steps: { audio: { status: 'skipped', at: now } },
  settings: {
    recordingStreams: [{ name: 'Field cam', url: CAMERA_URL, enabled: true }],
    timelapse: { ...TIMELAPSE_DEFAULTS, enabled: true },
  },
});

// ── This morning's matches ──────────────────────────────────────────

const TEAMS = [...new Set(LAPTOPS.map(l => l.team))];
const midnight = new Date(now).setHours(0, 0, 0, 0);
/** Robots were here from five hours ago, or midnight if that is later. */
const doorsOpen = Math.max(midnight + MINUTE, Math.floor((now - 5 * HOUR) / (30 * MINUTE)) * 30 * MINUTE);

const PERIODS: [name: string, from: number, to: number, off?: 'winner' | 'loser'][] = [
  ['auto', 0, 20],
  ['transition', 23, 33],
  ['shift1', 33, 58, 'winner'],
  ['shift2', 58, 83, 'loser'],
  ['shift3', 83, 108, 'winner'],
  ['shift4', 108, 133, 'loser'],
  ['endgame', 133, 163],
];

function match(matchNumber: number, startedAt: number): MatchHistoryEntry {
  const order = TEAMS.map((_, i) => TEAMS[(i * 5 + matchNumber * 2) % TEAMS.length]);
  const pace = { red: between(0.75, 1.5), blue: between(0.75, 1.5) };
  const total = { red: 0, blue: 0 };
  const periodBreakdown: Record<string, { red: number; blue: number }> = {};
  const scoreTimeline = [{ t: 0, red: 0, blue: 0 }];
  let winner: Alliance = 'red';
  for (const [name, from, to, off] of PERIODS) {
    const start = { ...total };
    for (let t = from + 3; t <= to; t += 1) {
      for (const a of ['red', 'blue'] as const) {
        const isOff = off && (off === 'winner') === (a === winner);
        if (!isOff && random() < 0.55) total[a] += Math.round(between(0, 3.2) * pace[a]);
      }
      scoreTimeline.push({ t, ...total });
    }
    periodBreakdown[name] = { red: total.red - start.red, blue: total.blue - start.blue };
    if (name === 'auto') winner = total.red >= total.blue ? 'red' : 'blue';
  }
  return {
    matchNumber,
    matchId: `demo-${matchNumber}`,
    startedAt,
    endedAt: startedAt + 163_000,
    durationSeconds: 163,
    endReason: 'normal',
    autoWinner: winner,
    game: { id: REBUILT_2026.id, name: REBUILT_2026.name, season: REBUILT_2026.season },
    teams: order.map((teamNumber, i) => ({
      station: `slot${i + 1}` as StationName,
      teamNumber,
      robot: String(teamNumber),
      alliance: i < 3 ? 'red' : 'blue',
      matchSlot: `${i < 3 ? 'red' : 'blue'}${(i % 3) + 1}` as MatchHistoryEntry['teams'][number]['matchSlot'],
    })),
    redScore: total.red,
    blueScore: total.blue,
    periodBreakdown,
    scoreTimeline,
  };
}

const matches: MatchHistoryEntry[] = [];
for (let t = doorsOpen + 95 * MINUTE; t < now - 12 * MINUTE; t += between(13, 21) * MINUTE)
  matches.push(match(matches.length + 1, Math.round(t)));
write('match-history.json', matches);

// ── Who was on the field, for the timelapse's timeline ──────────────

const timelapse = 'recordings/.timelapse';
const today = dayOf(doorsOpen);
mkdirSync(`${timelapse}/activity`, { recursive: true });
write(`${timelapse}/activity/meta.json`, { since: now - 60 * DAY });
const lines: object[] = [];
const visits: UsageSession[] = [];
/** Join spans that touch or overlap. */
const joined = (spans: [number, number][]) =>
  spans
    .sort((a, b) => a[0] - b[0])
    .reduce<[number, number][]>((out, [start, end]) => {
      const before = out.at(-1);
      if (before && start <= before[1]) before[1] = Math.max(before[1], end);
      else out.push([start, end]);
      return out;
    }, []);
TEAMS.forEach((team, i) => {
  const station = `slot${i + 1}` as StationName;
  // Every match is all six robots: here a little before and after it, and
  // enabled from start to end.
  const here: [number, number][] = matches.map(m => [m.startedAt - 4 * MINUTE, m.endedAt! + 2 * MINUTE]);
  const enabled: [number, number][] = matches.map(m => [m.startedAt, m.endedAt!]);
  let t = doorsOpen + between(2, 45) * MINUTE;
  while (t < now - 25 * MINUTE) {
    const end = Math.min(now - 9 * MINUTE, t + between(45, 110) * MINUTE);
    here.push([t, end]);
    for (let e = t + between(1, 4) * MINUTE; e < end - 3 * MINUTE; e += between(2, 9) * MINUTE) {
      const off = e + between(20, 140) * 1000;
      if (matches.every(m => off < m.startedAt - MINUTE || e > m.endedAt! + MINUTE / 2)) enabled.push([e, off]);
    }
    t = end + between(8, 25) * MINUTE;
  }
  for (const [start, end] of joined(here).map(s => s.map(Math.round))) {
    lines.push({ kind: 'robot', team, station, start, end });
    visits.push({ team, station, startedAt: start, lastSeenAt: end, endedAt: end });
  }
  for (const [start, end] of joined(enabled).map(s => s.map(Math.round)))
    lines.push({ kind: 'enable', team, station, start, end });
});
for (const m of matches)
  lines.push({
    kind: 'match',
    id: m.matchId,
    matchNumber: m.matchNumber,
    start: m.startedAt,
    end: m.endedAt,
    teams: m.teams.map(t => ({ team: t.teamNumber, alliance: t.alliance })),
    red: m.redScore,
    blue: m.blueScore,
  });
writeFileSync(`${timelapse}/activity/${today}.jsonl`, lines.map(l => JSON.stringify(l) + '\n').join(''));

// ── The timelapse itself, half an hour a file ───────────────────────

const film = `${process.env.FILM_DIR}/day.mp4`;
if (existsSync(film)) {
  mkdirSync(`${timelapse}/active/${today}`, { recursive: true });
  for (let t = doorsOpen; t + 30 * MINUTE <= now; t += 30 * MINUTE) {
    const d = new Date(t);
    const file = `${timelapse}/active/${today}/field-cam-${two(d.getHours())}${two(d.getMinutes())}00.mp4`;
    copyFileSync(film, file);
    // pFMS reads a chunk's end from when it was last written.
    utimesSync(file, new Date(t + 30 * MINUTE), new Date(t + 30 * MINUTE));
  }
}

// ── A few weeks of visits before today's, for /usage ────────────────

for (let back = 34; back >= 1; back--) {
  const day = new Date(midnight - back * DAY);
  const weekend = day.getDay() === 0 || day.getDay() === 6;
  if (!weekend && random() < 0.5) continue;
  const open = day.setHours(weekend ? 10 : 17, 0, 0, 0);
  TEAMS.forEach((team, i) => {
    if (random() < (weekend ? 0.3 : 0.62)) return;
    const startedAt = Math.round(open + between(0, 70) * MINUTE);
    const endedAt = Math.round(startedAt + between(50, weekend ? 330 : 170) * MINUTE);
    visits.push({ team, station: `slot${i + 1}` as StationName, startedAt, lastSeenAt: endedAt, endedAt });
  });
}
write('usage-data.json', visits);
console.log(`seeded ${matches.length} matches, ${lines.length} timeline spans, ${visits.length} visits`);
