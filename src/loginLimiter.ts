const ATTEMPT_WINDOW_MS = 60_000;

export type AttemptLimits = {
  perAddress: number;
  /** Catches attempts spread over many addresses. */
  overall: number;
};
const LOGIN_LIMITS: AttemptLimits = { perAddress: 5, overall: 30 };

/** Limits what strangers may try each minute, per client address and overall:
 *  typed logins, unless told other limits. */
export class LoginLimiter {
  private attempts = new Map<string, number[]>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly limits: AttemptLimits = LOGIN_LIMITS,
  ) {}

  /** Count an attempt. Returns how long to wait if it's over the limit, else null. */
  take(address: string): number | null {
    const now = this.now();
    const recent = (key: string) => (this.attempts.get(key) ?? []).filter(t => t > now - ATTEMPT_WINDOW_MS);
    const mine = recent(address);
    const overall = recent('*');

    const full = mine.length >= this.limits.perAddress ? mine : overall.length >= this.limits.overall ? overall : null;
    if (full) return full[0]! + ATTEMPT_WINDOW_MS - now;

    if (this.attempts.size > 1000) this.attempts.clear();
    this.attempts.set(address, [...mine, now]);
    this.attempts.set('*', [...overall, now]);
    return null;
  }

  /** A login worked: this address starts afresh. */
  clear(address: string): void {
    this.attempts.delete(address);
  }
}
