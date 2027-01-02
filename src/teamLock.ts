import type { NetworkBackend } from './node-ip/index.js';
import type { RobotAccess } from './robotAccess.js';
import type { TeamAuth } from './teamAuth.js';
import { StationNameList, type StationName } from './types.js';
import { problems } from './problems.js';
import { appInfo, appWarn } from './appLogger.js';

const prefix = process.env.IPTABLES_COMMENT_PREFIX || 'pfms-';

/** Every chain and comment here starts with this, which the flush of pFMS's
 *  other rules leaves alone (flushManagedNetworkState). */
export const lockCommentPrefix = `${prefix}lock`;
export const lockChain = (team: number) => `${lockCommentPrefix}-${team}`;
export const lockWebChain = (team: number) => `${lockCommentPrefix}web-${team}`;
const forwardJumpComment = (station: StationName) => `${lockCommentPrefix}-${station}`;
const portalComment = `${lockCommentPrefix}portal`;

/** A team's subnet, `10.TE.AM.0/24`. */
export function teamSubnet(team: number): string {
  return `10.${Math.floor(team / 100)}.${team % 100}.0/24`;
}

/**
 * The rules of a locked team's filter chain. Every packet from a laptop to the
 * team's robots passes through it (not only new connections: a Driver
 * Station's UDP stream never looks new to conntrack, and unbinding an address
 * has to cut its open flows too).
 *
 * - Packets answering something a robot started go through.
 * - The team's own subnet goes through: one team with robots on two stations.
 * - Each bound address goes through. Its rule's counter is the traffic clock
 *   that keeps the binding alive.
 * - Everything else is refused at once, so tools fail fast instead of hanging.
 */
export function lockRules(team: number, allowed: string[]): string[][] {
  return [
    ['-m', 'conntrack', '--ctdir', 'REPLY', '-j', 'RETURN'],
    ['-s', teamSubnet(team), '-j', 'RETURN'],
    ...allowed.map(address => ['-s', `${address}/32`, '-j', 'RETURN']),
    ['-p', 'tcp', '-j', 'REJECT', '--reject-with', 'tcp-reset'],
    ['-j', 'REJECT', '--reject-with', 'icmp-admin-prohibited'],
  ];
}

/** The rules of a locked team's nat chain: plain HTTP to its robots from
 *  anyone not let through goes to the login portal instead. */
export function lockWebRules(team: number, allowed: string[], portalPort: number): string[][] {
  return [
    ['-s', teamSubnet(team), '-j', 'RETURN'],
    ...allowed.map(address => ['-s', `${address}/32`, '-j', 'RETURN']),
    ['-p', 'tcp', '-j', 'REDIRECT', '--to-ports', String(portalPort)],
  ];
}

export interface TeamLockOptions {
  auth: TeamAuth;
  /** Which robots are locked, and who may reach them. */
  access: RobotAccess;
  net: () => NetworkBackend;
  /** The team on each station's bridge, or about to be: locked before the
   *  bridge comes up, nobody gets through first. */
  teamsOnStations: () => Partial<Record<StationName, number>>;
  bridgeName: (station: StationName) => string;
  portalPort: number;
  /** How long a binding lasts with no traffic: the guest DHCP lease. */
  idleMs: () => number;
}

/**
 * Puts each locked team's firewall in place and keeps it matching RobotAccess:
 * which robots are locked, which stations they're on, and which addresses
 * their team's logged-in devices are at. Nothing here decides who may log in.
 *
 * Every change goes through reconcile(), one at a time, and builds the whole
 * picture from scratch, so a missed event can only delay a fix, never leave a
 * wrong rule behind for good.
 */
export class TeamLock {
  /** What each chain was last written as, to skip identical rewrites. */
  private written = new Map<string, string>();
  /** Packets each bound address had passed at the last poll, per team. */
  private lastCounts = new Map<number, Map<string, number>>();
  private running: Promise<void> = Promise.resolve();
  private queued = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private active = false;

  constructor(private readonly opts: TeamLockOptions) {}

  /**
   * Start acting on the firewall. Until then reconcile() does nothing: after
   * a graceful reload the bridges may hold other teams than the config says,
   * and going by the config would tear down their locks. Call once it's known
   * which teams are on the stations.
   */
  activate(): Promise<void> {
    this.active = true;
    return this.reconcile();
  }

  /** Bring the firewall in line. Calls made while one runs fold into one more. */
  reconcile(): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.queued) return this.running;
    this.queued = true;
    this.running = this.running.then(async () => {
      this.queued = false;
      try {
        await this.apply();
        problems.clear('team-lock');
      } catch (err) {
        const { message } = err as Error;
        appWarn(`Team network lock: could not update the firewall: ${message}`);
        problems.raise('team-lock', {
          severity: 'critical',
          title: "Team logins aren't protecting robots properly",
          detail: `pFMS couldn't update the firewall, so a locked robot may be open to other laptops, or closed to its own team's. The error: ${message}`,
          steps: ['Try again now.', 'If it keeps failing, restart pFMS.'],
          note: 'pFMS tries again every minute.',
          actions: [{ kind: 'restart' }],
          resolve: {
            label: 'Try again now',
            run: async () => {
              await this.reconcile();
              if (problems.has('team-lock')) throw new Error("The firewall still can't be updated");
            },
          },
        });
      }
    });
    return this.running;
  }

  /** Read the traffic counters, keep bindings with traffic alive, and end
   *  the rest once idle. Every minute while running. */
  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.poll(), 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async poll(): Promise<void> {
    const { auth, access, net } = this.opts;
    try {
      for (const team of this.lockedRobots().keys()) {
        const rows = await net().chainCounters('filter', lockChain(team));
        const before = this.lastCounts.get(team) ?? new Map<string, number>();
        const now = new Map<string, number>();
        const seen: string[] = [];
        for (const row of rows) {
          if (row.target !== 'RETURN') continue;
          const address = row.source.replace(/\/32$/, '');
          if (address.includes('/')) continue; // the team's subnet
          now.set(address, row.packets);
          if (row.packets > (before.get(address) ?? 0)) seen.push(address);
        }
        this.lastCounts.set(team, now);
        if (seen.length) access.sawTraffic(team, seen);
      }
    } catch (err) {
      appWarn(`Team network lock: could not read traffic counters: ${(err as Error).message}`);
    }
    // Ending a binding is a change, which reconciles.
    auth.expireBindings(this.opts.idleMs());
    // A spare's link to its team ends with the day, which nothing announces.
    await this.reconcile();
  }

  /** The locked robots, and the stations each is on. */
  private lockedRobots(): Map<number, StationName[]> {
    const stationsOf = new Map<number, StationName[]>();
    const on = this.opts.teamsOnStations();
    for (const station of StationNameList) {
      const team = on[station];
      if (team && this.opts.access.isLocked(team)) stationsOf.set(team, [...(stationsOf.get(team) ?? []), station]);
    }
    return stationsOf;
  }

  private async apply(): Promise<void> {
    const { access, bridgeName, portalPort } = this.opts;
    const net = this.opts.net();
    const stationsOf = this.lockedRobots();

    // 1. Chains first, so no jump ever points at one that is missing or stale.
    for (const [team] of stationsOf) {
      const allowed = access.allowedAddresses(team).sort();
      await this.write('filter', lockChain(team), lockRules(team, allowed), team);
      await this.write('nat', lockWebChain(team), lockWebRules(team, allowed, portalPort));
    }

    // 2. Jumps. Inserted at the top, ahead of the station's own ACCEPT.
    const wantForward = new Map<string, { station: StationName; team: number }>();
    for (const [team, stations] of stationsOf) {
      for (const station of stations) wantForward.set(forwardJumpComment(station), { station, team });
    }
    const existing = await net.listRulesByComment(lockCommentPrefix);
    for (const rule of existing) {
      const jump = rule.spec[rule.spec.indexOf('-j') + 1];
      const keep =
        rule.comment === portalComment
          ? stationsOf.size > 0
          : rule.table === 'filter'
            ? wantForward.get(rule.comment) && jump === lockChain(wantForward.get(rule.comment)!.team)
            : stationsOf.has(Number(rule.comment.slice(lockWebChain(0).length - 1))) &&
              jump === lockWebChain(Number(rule.comment.slice(lockWebChain(0).length - 1)));
      if (!keep) await net.deleteRule(rule);
    }
    for (const [comment, { station, team }] of wantForward) {
      await net.iptables({
        action: '-I',
        chain: 'FORWARD',
        outInterface: bridgeName(station),
        jump: lockChain(team),
        comment,
      });
    }
    for (const team of stationsOf.keys()) {
      await net.iptables({
        action: '-I',
        table: 'nat',
        chain: 'PREROUTING',
        destination: teamSubnet(team),
        protocol: 'tcp',
        destinationPort: 80,
        jump: lockWebChain(team),
        comment: lockWebChain(team),
      });
    }
    // The portal answers on the host itself; let what the REDIRECT sent
    // there in, whatever the host's own INPUT policy is.
    if (stationsOf.size > 0) {
      await net.iptables({
        action: '-I',
        chain: 'INPUT',
        protocol: 'tcp',
        destinationPort: portalPort,
        ctState: 'DNAT',
        jump: 'ACCEPT',
        comment: portalComment,
      });
    }

    // 3. Chains nothing jumps to any more.
    for (const [table, chainOf] of [
      ['filter', lockChain],
      ['nat', lockWebChain],
    ] as const) {
      const want = new Set([...stationsOf.keys()].map(chainOf));
      for (const chain of await net.listChains(table, chainOf(0).slice(0, -1))) {
        if (want.has(chain)) continue;
        await net.deleteChain(table, chain);
        this.written.delete(`${table}/${chain}`);
        appInfo(`Team network lock: removed ${chain}`);
      }
    }
  }

  private async write(table: string, chain: string, rules: string[][], countsFor?: number): Promise<void> {
    const key = `${table}/${chain}`;
    const text = JSON.stringify(rules);
    if (this.written.get(key) === text) return;
    await this.opts.net().replaceChain(table, chain, rules);
    this.written.set(key, text);
    // A rewrite starts the counters again.
    if (countsFor !== undefined) this.lastCounts.delete(countsFor);
    appInfo(`Team network lock: ${chain} lets through ${rules.length - (table === 'filter' ? 4 : 2)} laptop(s)`);
  }
}
