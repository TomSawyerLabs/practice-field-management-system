import type { TeamAuth } from './teamAuth.js';

export interface RobotAccessOptions {
  auth: TeamAuth;
  /** The field-wide setting (`teamLoginRequired`): every robot is reachable
   *  only by its team's logged-in laptops, whether or not the team chose to
   *  lock its network, or has a password yet. */
  loginRequired: () => boolean;
  /** Whose robot this is: a 99xx spare belongs to the team it's linked to
   *  today (src/teamLinkStore.ts), every other robot to its own number. */
  ownerOf: (robotTeam: number) => number;
}

/**
 * Who may reach a team's robots. The one answer behind the firewall
 * (src/teamLock.ts), the drive sessions (src/driveSessions.ts) and the pages,
 * so a laptop the firewall turns away can't hold a robot some other way.
 *
 * Teams here are **robot** numbers, the ones in `10.TE.AM.x`. Logins belong to
 * the robot's owner, which is another number for a linked spare.
 */
export class RobotAccess {
  private listeners: ((change: { network: boolean }) => void)[] = [];

  constructor(private readonly opts: RobotAccessOptions) {
    opts.auth.onChange(({ network }) => this.emit(network));
  }

  /** Called after anything here may have changed. `network` is set when who
   *  reaches which robot may have. */
  onChange(listener: (change: { network: boolean }) => void): void {
    this.listeners.push(listener);
  }

  /** The field-wide setting, a spare's link, or (with no change to who
   *  reaches what: `network` false) the robots on the field changed. */
  refresh({ network = true } = {}): void {
    this.emit(network);
  }

  private emit(network: boolean): void {
    for (const l of this.listeners) l({ network });
  }

  loginRequired(): boolean {
    return this.opts.loginRequired();
  }

  ownerOf(robotTeam: number): number {
    return this.opts.ownerOf(robotTeam);
  }

  /** Only logged-in laptops reach this robot. */
  isLocked(robotTeam: number): boolean {
    return this.loginRequired() || this.opts.auth.isLocked(this.ownerOf(robotTeam));
  }

  /** Addresses of the laptops logged in as the robot's team. */
  allowedAddresses(robotTeam: number): string[] {
    return this.opts.auth.allowedAddresses(this.ownerOf(robotTeam));
  }

  /** Whether a laptop at this address may reach the robot. Matches the rules
   *  TeamLock writes: the robot's own subnet always may. */
  mayReach(robotTeam: number, address: string): boolean {
    if (!this.isLocked(robotTeam)) return true;
    return inTeamSubnet(robotTeam, address) || this.allowedAddresses(robotTeam).includes(address);
  }

  /** Traffic from these addresses reached the robot: their bindings live on. */
  sawTraffic(robotTeam: number, addresses: Iterable<string>): void {
    this.opts.auth.sawTraffic(this.ownerOf(robotTeam), addresses);
  }
}

function inTeamSubnet(team: number, address: string): boolean {
  return address.startsWith(`10.${Math.floor(team / 100)}.${team % 100}.`);
}
