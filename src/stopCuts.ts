/**
 * The network half of a stop: while a station is stopped out of a match, its
 * Driver Station's control packets are dropped before they reach the robot
 * (setStopCut in src/networkManager.ts). This keeps the firewall matching what
 * is wanted, tries again every second when it couldn't, and says so: a cut
 * that isn't there is a stopped robot that can still be driven.
 */
import { appError, appInfo } from './appLogger.js';
import { problems } from './problems.js';
import { StationNameList, type StationName } from './types.js';

const RETRY_MS = 1000;

export interface StopCutOptions {
  setCut: (station: StationName, on: boolean) => Promise<void>;
  /** There is a field network to cut (and this isn't a dry run). */
  available: () => boolean;
  /** How staff know the robot on a station: "1234", or the station's name. */
  robotOn: (station: StationName) => string;
}

export class StopCuts {
  private readonly wanted = new Map<StationName, boolean>();
  private readonly inPlace = new Map<StationName, boolean>();
  private readonly failed = new Map<StationName, string>();
  private chain: Promise<void> = Promise.resolve();
  private readonly timer: ReturnType<typeof setInterval>;

  /** `kept`: the cuts startup left in the firewall. */
  constructor(
    private readonly opts: StopCutOptions,
    kept: readonly StationName[] = [],
  ) {
    for (const station of kept) {
      this.wanted.set(station, true);
      this.inPlace.set(station, true);
    }
    this.timer = setInterval(() => {
      if (this.failed.size > 0) void this.sync();
    }, RETRY_MS);
    this.timer.unref?.();
  }

  /** Cut exactly the stations `want` says yes for. */
  update(want: (station: StationName) => boolean): void {
    let changed = false;
    for (const station of StationNameList) {
      if (want(station) === (this.wanted.get(station) ?? false)) continue;
      this.wanted.set(station, want(station));
      changed = true;
    }
    if (changed) void this.sync();
  }

  /** The firewall was emptied: put back what should be there. */
  flushed(): void {
    void this.sync(() => this.inPlace.clear());
  }

  /** In order, one at a time. Resolves when this pass is through. */
  private sync(first?: () => void): Promise<void> {
    this.chain = this.chain.then(async () => {
      first?.();
      if (!this.opts.available()) {
        this.failed.clear(); // nothing reaches a robot without a field network
      } else {
        for (const station of StationNameList) await this.apply(station);
      }
      this.show();
    });
    return this.chain;
  }

  private async apply(station: StationName): Promise<void> {
    const want = this.wanted.get(station) ?? false;
    if (want === (this.inPlace.get(station) ?? false)) {
      this.failed.delete(station);
      return;
    }
    try {
      await this.opts.setCut(station, want);
      this.inPlace.set(station, want);
      this.failed.delete(station);
      appInfo(`${station}: ${want ? 'cut DS→robot control traffic (stop)' : 'stop cleared, traffic restored'}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (this.failed.get(station) !== message) {
        appError(`${station}: failed to ${want ? 'apply' : 'lift'} the stop cut: ${message}`);
      }
      this.failed.set(station, message);
    }
  }

  private show(): void {
    const names = (stations: StationName[]) => stations.map(this.opts.robotOn).join(', ');
    const on = [...this.failed.keys()].filter(s => this.wanted.get(s));
    problems.set(
      'stop-cut',
      on.length > 0
        ? {
            severity: 'critical',
            staff: true,
            title: `A stop didn't fully work: ${names(on)}`,
            detail: "pFMS couldn't block the Driver Station from the robot, so the robot may still drive.",
            adminDetail: `The error: ${this.failed.get(on[0])}`,
            steps: [
              "Disable the robot at its Driver Station, or open the robot's main breaker.",
              'Once every robot is safe, if this is still here, have an admin restart pFMS.',
            ],
            note: 'pFMS tries again every second.',
            actions: [{ kind: 'restart' }],
          }
        : null,
    );
    const off = [...this.failed.keys()].filter(s => !this.wanted.get(s));
    problems.set(
      'stop-cut-lift',
      off.length > 0
        ? {
            severity: 'warning',
            staff: true,
            title: `A robot is still blocked after its stop was cleared: ${names(off)}`,
            detail: "pFMS couldn't let the Driver Station reach the robot again.",
            adminDetail: `The error: ${this.failed.get(off[0])}`,
            steps: ['If this is still here after a minute, have an admin restart pFMS.'],
            note: 'pFMS tries again every second.',
            actions: [{ kind: 'restart' }],
          }
        : null,
    );
  }

  /** For tests: wait for what was asked so far. */
  settled(): Promise<void> {
    return this.chain;
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
