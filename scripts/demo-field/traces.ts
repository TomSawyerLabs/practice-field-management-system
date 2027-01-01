/**
 * What the demo robots' batteries do: traces.json, real robots recorded by
 * pFMS (a recording's telemetry.csv, about four readings a second), replayed
 * as they were. Whose they are and when is left out on purpose. Only the
 * SystemCore robot's practice enables are made up, to fit its battery: pFMS
 * couldn't read that robot's own yet.
 */
import { readFileSync } from 'node:fs';

export type Trace = {
  /** When the robot was enabled, seconds from the start. */
  enabled: [from: number, to: number][];
  /** Each reading: when (1/100 s), the battery then, and the lowest since the
   *  reading before (1/100 V). */
  t: number[];
  volts: number[];
  low: number[];
};
/** Per robot SSID: driving for itself, and a whole match from auto to the end. */
export const TRACES: Record<string, { practice: Trace; match?: Trace }> = JSON.parse(
  readFileSync(new URL('./traces.json', import.meta.url), 'utf8'),
);

/**
 * Real round trips, one after another, for each robot (roundTrips.json), from
 * real robots too. `field`: a minute of control packets, 50 a second, each timed
 * from the field server to the robot and back, 1/10 ms. `laptop`: what its
 * Driver Station timed during the recorded match, two a second, ms; the
 * SystemCore robot's doesn't say.
 */
export const ROUND_TRIPS: { field: Record<string, number[]>; laptop: Record<string, number[] | undefined> } =
  JSON.parse(readFileSync(new URL('./roundTrips.json', import.meta.url), 'utf8'));

export const lengthOf = (trace: Trace) => trace.t.at(-1)! / 100;
export const enabledAt = (trace: Trace, seconds: number) =>
  trace.enabled.some(([from, to]) => seconds >= from && seconds < to);

/** The battery at a moment: from reading to reading, through the low between
 *  them, held long enough (40 ms) for two control packets to catch it. */
export function voltsAt(trace: Trace, seconds: number): number {
  const { t, volts, low } = trace;
  const at = seconds * 100;
  const next = t.findIndex(x => x > at);
  if (next < 1) return (next === 0 ? volts[0] : volts.at(-1)!) / 100;
  const middle = (t[next - 1] + t[next]) / 2;
  const [from, to, a, b] =
    at < middle ? [t[next - 1], middle - 2, volts[next - 1], low[next]] : [middle + 2, t[next], low[next], volts[next]];
  const along = Math.min(1, Math.max(0, (at - from) / Math.max(1, to - from)));
  return (a + (b - a) * along) / 100;
}

/** The battery before the trace's first enable, for as long as needed. */
export const restingAt = (trace: Trace, seconds: number) => voltsAt(trace, seconds % (trace.enabled[0][0] - 0.5));
