/** Who gets to see which problem, and when a page must be left alone. */
import type { Problem, ProblemsState } from './types.js';

/** Robots get enabled again and again: a page isn't free the moment one
 *  stops. */
export const HOLD_LINGER_MS = 30_000;

/**
 * The list as one client may see it. `full` is an admin, or anyone on site
 * while the field has no passphrase. Others on site get everything about what
 * anyone at the field can fix, and for the rest that it is wrong, without the
 * details of this host. Clients from outside get no list at all.
 */
export function problemsFor(list: Problem[], full: boolean, hold: boolean): ProblemsState {
  return {
    type: 'problemsState',
    full,
    hold,
    problems: full ? list : list.map(p => (p.staff ? withoutButtons(p) : titleOnly(p))),
  };
}

/** The buttons and the pages they lead to need an admin login. */
function withoutButtons({ resolve: _, command: __, actions: ___, ...rest }: Problem): Problem {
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
