/**
 * When the list of problems may open by itself, and what "Not now" hides.
 * Pure, so it can be tested; the component is components/Problems.tsx.
 */
import type { Problem, ProblemSeverity, ProblemsState } from '../../../src/types';

const HOUR = 3_600_000;

/** How long "Not now" keeps the list from opening for a problem. */
export const NOT_NOW_MS: Record<ProblemSeverity, number> = { critical: HOUR, warning: 24 * HOUR };

/** Someone who is clicking or typing must not have a dialog land under it. */
export const QUIET_MS = 2_000;

/** pFMS takes this long after a start to find out what is still wrong. Until
 *  then, a problem missing from the list may not be over. */
export const SETTLED_MS = 3 * 60_000;

/** Problem id → until when it stays quiet. */
export type NotNow = Record<string, number>;

export function readNotNow(stored: string | null): NotNow {
  try {
    const value: unknown = JSON.parse(stored ?? '');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as NotNow) : {};
  } catch {
    return {};
  }
}

export function sayNotNow(notNow: NotNow, shown: Problem[], now: number): NotNow {
  return { ...notNow, ...Object.fromEntries(shown.map(p => [p.id, now + NOT_NOW_MS[p.severity]])) };
}

/** Forget what ran out, and problems that are over: if one comes back, that
 *  is news. `upMs` is how long pFMS has been running. */
export function tidyNotNow(notNow: NotNow, problems: Problem[], now: number, upMs: number): NotNow {
  const here = new Set(problems.map(p => p.id));
  return Object.fromEntries(
    Object.entries(notNow).filter(([id, until]) => until > now && (here.has(id) || upMs < SETTLED_MS)),
  );
}

/** Whether the list should open by itself now. */
export function shouldOpen(
  state: ProblemsState | null,
  notNow: NotNow,
  page: { now: number; typing: boolean; dialogOpen: boolean; lastInputAt: number },
): boolean {
  if (!state?.full || state.hold) return false;
  if (page.typing || page.dialogOpen || page.now - page.lastInputAt < QUIET_MS) return false;
  return state.problems.some(p => !(notNow[p.id] > page.now));
}

/** The /csa page works some of these out itself, with more to say about them:
 *  its issue id → the problem it covers. Equal ids are the same thing. */
const SAME: Record<string, string> = { 'radio-unreachable': 'setup:radio' };

export function problemsBesides(problems: Problem[], issueIds: string[]): Problem[] {
  const covered = new Set(issueIds.flatMap(id => [id, SAME[id] ?? id]));
  return problems.filter(p => !covered.has(p.id));
}

export function worstOf(problems: Problem[]): ProblemSeverity {
  return problems.some(p => p.severity === 'critical') ? 'critical' : 'warning';
}
