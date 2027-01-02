/** Who gets to see which problem, and when a page must be left alone. */
import type { Problem, ProblemsState } from './types.js';

/** Robots get enabled again and again: a page isn't free the moment one
 *  stops. */
export const HOLD_LINGER_MS = 30_000;

/**
 * The list as one client may see it. `full` is an admin, or anyone on site
 * while the field has no passphrase. Others on site get what anyone at the
 * field can fix, and the title of what teams are told about, without the
 * details of this host. Of the rest they only get how many there are, for
 * someone who can log in. Clients from outside get no list at all.
 */
export function problemsFor(list: Problem[], full: boolean, hold: boolean): ProblemsState {
  if (full) return { type: 'problemsState', full, hold, problems: list };
  const problems = list.filter(p => p.staff || p.teams).map(p => (p.staff ? forAnyone(p) : titleOnly(p)));
  const others = list.length - problems.length;
  return { type: 'problemsState', full, hold, problems, ...(others > 0 && { others }) };
}

/** The buttons and the pages they lead to need an admin login. */
function forAnyone({ resolve: _, command: __, actions: ___, adminDetail: ____, ...rest }: Problem): Problem {
  return rest;
}

function titleOnly({ id, severity, title, teams, since }: Problem): Problem {
  return { id, severity, title, since, ...(teams && { teams }) };
}

/** Whether pages must stay uncovered: the field is in use, or just was. */
export class FieldHold {
  private lastBusy = -Infinity;

  check(busy: boolean, now = Date.now()): boolean {
    if (busy) this.lastBusy = now;
    return now - this.lastBusy < HOLD_LINGER_MS;
  }
}
