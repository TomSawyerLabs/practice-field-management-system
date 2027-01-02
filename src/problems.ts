/**
 * What is wrong right now, for the UI to show to whoever can fix it.
 *
 * The code that notices a fault raises it here, and clears it once it's gone.
 * Nothing else keeps the list: a page that opens later gets what is raised
 * then, and a fixed problem disappears everywhere at once. Who gets to see
 * what is decided where it's sent (src/websocketServer.ts).
 *
 * Rule for a new `console.error` or `appWarn`: if it can happen while pFMS
 * runs and a person could do something about it, it also belongs here.
 */
import type { Problem } from './types.js';

export type ProblemInput = Omit<Problem, 'id' | 'since' | 'resolve'> & {
  /** Hold it back until it has lasted this long (ms), so a blip that fixes
   *  itself is never shown. */
  after?: number;
  /** A button that has pFMS fix it. Throw to say why it didn't work. */
  resolve?: { label: string; run: () => void | Promise<void> };
};

interface Raised {
  input: ProblemInput;
  since: number;
  visible: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

export class ProblemRegistry {
  private readonly raised = new Map<string, Raised>();
  private readonly listeners = new Set<() => void>();

  /** Say that `id` is wrong. Call it again at any time: the text is replaced
   *  and the start time stays. */
  raise(id: string, input: ProblemInput): void {
    const had = this.raised.get(id);
    if (had) {
      const same = JSON.stringify(wire(id, had)) === JSON.stringify(wire(id, { ...had, input }));
      had.input = input;
      if (had.visible && !same) this.changed();
      return;
    }
    const entry: Raised = { input, since: Date.now(), visible: !input.after };
    this.raised.set(id, entry);
    if (entry.visible) {
      this.changed();
      return;
    }
    entry.timer = setTimeout(() => {
      entry.visible = true;
      this.changed();
    }, input.after);
    entry.timer.unref?.();
  }

  clear(id: string): void {
    const had = this.raised.get(id);
    if (!had) return;
    clearTimeout(had.timer);
    this.raised.delete(id);
    if (had.visible) this.changed();
  }

  /** `raise` with something, `clear` with null. */
  set(id: string, input: ProblemInput | null): void {
    if (input) this.raise(id, input);
    else this.clear(id);
  }

  /** Raise exactly these among the ids starting with `prefix`. */
  setGroup(prefix: string, group: ReadonlyMap<string, ProblemInput>): void {
    for (const id of [...this.raised.keys()]) {
      if (id.startsWith(prefix) && !group.has(id)) this.clear(id);
    }
    for (const [id, input] of group) this.raise(id, input);
  }

  has(id: string): boolean {
    return this.raised.has(id);
  }

  /** Everything shown now: serious ones first, then oldest first. */
  list(): Problem[] {
    return [...this.raised]
      .filter(([, r]) => r.visible)
      .map(([id, r]) => wire(id, r))
      .sort((a, b) => rank(a) - rank(b) || a.since - b.since);
  }

  /** Run the button `id` offers. Rejects with the reason it didn't work. */
  async resolve(id: string): Promise<void> {
    const entry = this.raised.get(id);
    if (!entry) return; // already gone, which is what was asked for
    if (!entry.input.resolve) throw new Error("pFMS can't fix this one by itself");
    await entry.input.resolve.run();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (err) {
        console.error('Error in ProblemRegistry listener:', err);
      }
    }
  }
}

function wire(id: string, { input, since }: Raised): Problem {
  const { after: _, resolve, ...rest } = input;
  return { id, ...rest, ...(resolve && { resolve: resolve.label }), since };
}

const rank = (p: Problem) => (p.severity === 'critical' ? 0 : 1);

/** The running pFMS has one list. */
export const problems = new ProblemRegistry();
