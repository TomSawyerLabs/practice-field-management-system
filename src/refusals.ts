/**
 * The match engine says why it won't do something in the log's words ("Cannot
 * ready slot2 in phase postMatch"). This puts them in the words of whoever
 * pressed the button: robots by number, and what the field is doing.
 */
import type { MatchPhase, StationName } from './types.js';

const PHASES: Record<MatchPhase, string> = {
  idle: 'when no match is set up',
  created: 'before the match starts',
  countdown: 'during the countdown',
  auto: 'during auto',
  autoPause: 'between auto and teleop',
  paused: 'while the match is paused',
  teleop: 'during teleop',
  endgame: 'during endgame',
  postMatch: 'after the match has ended',
};

export function readableRefusal(reason: string, robotOn: (station: StationName) => number | null): string {
  const text = reason
    .replace(/\bin phase (\w+)/g, (all, phase) => PHASES[phase as MatchPhase] ?? all)
    .replace(/\b(?:[Ss]tation )?(slot[1-6])\b/g, (_, station: StationName) => {
      const team = robotOn(station);
      return team === null ? `station ${station.slice(4)}` : `team ${team}`;
    })
    .replace(/\be-stop/g, 'E-Stop')
    .replace(/\b([Cc])annot\b/g, "$1an't")
    .replace(/ — /g, ': ');
  return text[0].toUpperCase() + text.slice(1);
}
