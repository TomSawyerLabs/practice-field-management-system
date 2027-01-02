import { skippedInDryRunOnce } from './dryRun.js';
import dgram from 'dgram';
import { randomBytes, randomUUID } from 'node:crypto';
import { makeDSPacket, Control, UdpSendPort, type OutboundTag, type DsProtocol } from './fmsServer.js';
import {
  Alliance,
  MatchPhase,
  MatchConfig,
  MatchSlot,
  MatchState,
  MatchEndReason,
  EStopSource,
  ChallengeTally,
  challengePenalties,
  CHALLENGE_DEFAULT_DURATION,
  CHALLENGE_MIN_DURATION,
  CHALLENGE_MAX_DURATION,
  isChallengeConfig,
  isCountUpTiming,
  isFmsHandoff,
  RelayHandoff,
  StationName,
  StationNameList,
  StationNumber,
  StationControlState,
  StaffRole,
  StaffRoleList,
  StaffRoleState,
  defaultSlotToRadio,
} from './types.js';
import { appError, appRefuse, appWarn } from './appLogger.js';
import { fixedGameProvider, gameOf, hasAutoWinner, type GameProvider, type GameRules } from './game/rules.js';
import type { GameDefinition } from './game/types.js';
import type { SavedStops } from './stopStore.js';

const TICK_INTERVAL_MS = 250;
const HEARTBEAT_INTERVAL_MS = 200;
/** How long no DS→robot control packets must be seen before the field decides
 *  nothing is commanding a robot (see reviewStopWaits). */
export const DS_CONTROL_QUIET_MS = 2000;
/** A disabled packet this recent before an e-stop already shows the DS stopped. */
const STOP_SEEN_SLACK_MS = 250;
const STOP_WAIT_POLL_MS = 100;
/** After a restart nothing has been heard yet: the packet capture is starting
 *  and Driver Stations are reconnecting. Until this long after the stops are
 *  restored, silence says nothing about a DS (see dsStopped). */
export const RESTORED_STOP_QUIET_MS = 10_000;
/** How long after an e-stop a robot may still say it's enabled before anyone is
 *  warned. A DS in a match obeys its next disabled packet, and a DS out of one
 *  has its control traffic cut within about a second, then the robot disables
 *  about 100 ms later, so a normal stop is long over by this. */
export const STOP_ENABLED_GRACE_MS = 2_000;
/** A robot not heard saying "enabled" for this long is no longer known to be.
 *  Replies have gaps of up to about 0.75 s, and a cut robot sends none. */
const ROBOT_ENABLED_FRESH_MS = 2_000;

/** A DS counts as FMS-attached if a UDP status heartbeat (2 Hz) arrived this
 *  recently. Only an attached DS obeys match control, so Ready is gated on it. */
const DS_ATTACHED_TIMEOUT_MS = 5_000;
/** After the FMS enables a station, ignore DS "disabled" status reports for
 *  this long. The DS status heartbeat is 2 Hz, so right after an enable a
 *  stale packet still carrying the pre-enable state can arrive — without the
 *  grace it would instantly re-latch the disable that was just cleared. */
const FMS_ENABLE_GRACE_MS = 2_000;
/** An admin Disable landing this soon after an admin Enable on the same
 *  station is treated as a double click and ignored. */
const ADMIN_DISABLE_DEBOUNCE_MS = 1_500;
/** A staff role counts as connected if its page sent a heartbeat this recently.
 *  Staff pages heartbeat every ~2s, so this tolerates a couple of missed beats. */
const STAFF_CONNECTED_TIMEOUT_MS = 6_000;
/** Post-match scoring delay for balls in flight (up to 3s per rules) */
const POST_MATCH_COUNT_SECONDS = 3;
/** Warning countdown before a paused match re-enables robots. Must match the
 *  cue timing baked into sounds/resume321.wav (tones at 0/1/2s, "live" tone
 *  at 3s) and the browser mirror in frontend/src/hooks/useMatchAudio.ts. */
const RESUME_COUNTDOWN_SECONDS = 3;
/** The 3-2-1 before robots go live. `totalMatchTime` starts ticking here, so
 *  anything measuring the run itself subtracts it. */
const COUNTDOWN_SECONDS = 3;
/** After a start countdown is cancelled, starting again is refused for this
 *  long. The abort buzzer (3.9 s) holds the field speaker's exclusive audio
 *  device, so a countdown started any sooner silently loses its 3-2-1; and a
 *  fixed, visible pause beats a quick re-tap racing the abort. */
export const RESTART_COOLDOWN_MS = 5000;

/** Phases in which robots are actually driving. */
function robotsEnabledPhase(phase: MatchPhase): boolean {
  return phase === 'auto' || phase === 'teleop' || phase === 'endgame';
}
/** How long a finished match lingers in postMatch before auto-clearing to idle.
 *  Self-service practice matches are often started and abandoned; without this,
 *  the field (and scoring, which follows the postMatch→idle transition) stays
 *  stuck in match mode until someone clicks "clear". E-stop endings are exempt —
 *  those require a human to clear. */
const POST_MATCH_AUTO_CLEAR_MS = 2 * 60_000;
/** How long a set-up match may sit with no team joined before it cancels
 *  itself. A match that exists holds every team's Wi-Fi request, so one that
 *  was set up and walked away from locks arriving teams off the field (team
 *  840 on 2026-10-01: three requests held by a match set up eight minutes
 *  earlier and never touched again). */
export const SETUP_AUTO_CANCEL_MS = 10 * 60_000;

/** A regulation match of `game`, on the game's official timing (fixed — not
 *  user-adjustable). Only the challenge format picks its own durations. */
function officialConfig(game: GameDefinition): MatchConfig {
  return {
    ...game.timing,
    skipAuto: false,
    autoWinner: game.autoWinner?.default ?? 'scores',
    game,
  };
}

/** Timing for a challenge run: one enabled window and nothing else. No auto
 *  (so no auto winner, no shifts, no game-data byte) and no endgame — with
 *  `endgameDuration: 0` the teleop→endgame check can never fire, since it
 *  only runs while `remainingTime > 0`. The host's window is the one number
 *  that isn't fixed, clamped so a typo can't strand the field. */
function emptyChallengeTally(): Record<Alliance, ChallengeTally> {
  return { red: { laps: 0, penalties: 0 }, blue: { laps: 0, penalties: 0 } };
}

const CHALLENGE_TIMINGS = ['window', 'stopwatch', 'relay'] as const;
const RELAY_HANDOFFS: RelayHandoff[] = ['manual', 'staff', 'ds'];

function challengeConfig(requestedConfig: Partial<MatchConfig>): MatchConfig {
  const duration = requestedConfig.teleopDuration;
  const requested = Number.isFinite(duration) ? Math.round(duration!) : CHALLENGE_DEFAULT_DURATION;
  // challengePenalties clamps to sane bounds and fills in the defaults.
  const { penaltyLaps, penaltySeconds } = challengePenalties({
    penaltyLaps: requestedConfig.challengePenaltyLaps,
    penaltySeconds: requestedConfig.challengePenaltySeconds,
  });
  return {
    autoDuration: 0,
    teleopDuration: Math.min(CHALLENGE_MAX_DURATION, Math.max(CHALLENGE_MIN_DURATION, requested)),
    endgameDuration: 0,
    pauseDuration: 0,
    skipAuto: true,
    autoWinner: 'scores',
    format: 'challenge',
    challengeTiming: CHALLENGE_TIMINGS.find(t => t === requestedConfig.challengeTiming) ?? 'window',
    relayHandoff: RELAY_HANDOFFS.find(h => h === requestedConfig.relayHandoff) ?? 'staff',
    challengePenaltyLaps: penaltyLaps,
    challengePenaltySeconds: penaltySeconds,
  };
}

export type TeamResolver = (station: StationName) => number | null;
/** The SSID of the robot on a station ("1967-Elsa"), or null. */
export type RobotResolver = (station: StationName) => string | null;

/** 24 random bytes as base64url (32 chars): unguessable, URL- and QR-safe. */
export function mintShareToken(): string {
  return randomBytes(24).toString('base64url');
}

export class MatchEngine {
  private phase: MatchPhase = 'idle';
  private config: MatchConfig | null = null;
  /** Which game a new match runs, and the rules for any game a match was
   *  set up with. Swapped for the registry at startup (see index.ts). */
  private games: GameProvider = fixedGameProvider();
  private pendingConfig: MatchConfig = officialConfig(this.games.current());
  private remainingTime = 0;
  private totalMatchTime = 0;
  private tickTimer: NodeJS.Timeout | null = null;
  private autoClearTimer: NodeJS.Timeout | null = null;
  private setupAutoCancelTimer: NodeJS.Timeout | null = null;
  /** Epoch ms when the set-up match cancels itself, while that clock runs. */
  private setupExpiresAt: number | null = null;
  private lastTickTime = 0;
  private prePausePhase: MatchPhase | null = null;
  /** Epoch ms when a pending resume completes, or null when not resuming. */
  private resumeAt: number | null = null;
  private resumeTimer: NodeJS.Timeout | null = null;
  /** True once the host opens the ready check — no station/staff may ready before it. */
  private readyRequested = false;
  /** Per-role staff readiness (ready + host "ignore" flag) for the current match. */
  private staffReady = new Map<StaffRole, { ready: boolean; ignored: boolean }>();
  /** Stations field staff readied with "Ready anyway" while the DS was not
   *  attached. Exempt from the DS-offline un-ready sweep so the override
   *  sticks; forgotten as soon as the station is no longer ready. */
  private forcedReady = new Set<StationName>();
  /** Last presence heartbeat per staff role — drives the connected flag. */
  private lastStaffHeartbeat = new Map<StaffRole, number>();
  /** Match starts are rejected until this time (see holdStart) */
  private startHoldUntil = 0;
  /** Set when a countdown is cancelled — see RESTART_COOLDOWN_MS. */
  private restartCooldown: { until: number; cancelledBy: StationName | null } | null = null;
  private sequenceNumbers = new Map<StationName, number>();
  private stationStates = new Map<StationName, StationControlState>();
  private dsConnections = new Map<StationName, { ip: string; lastSeen: number }>();
  /** Per-DS-address control endpoint, learned from the TCP handshake. The 2027
   *  DS names an ephemeral UDP port (new one on every reconnect); the legacy
   *  DS is addressed at the fixed UdpSendPort. Absent = legacy. */
  private dsEndpoints = new Map<string, { protocol: DsProtocol; udpPort: number }>();
  /** Dampens the per-reconnect control-port change log for the 2027 DS */
  private endpointChurn = new Map<string, { count: number; lastReport: number }>();
  /** Last "ip:port/protocol" match control was sent to, per station, so the
   *  first packet to a new destination is logged (proves the FMS→DS path). */
  private lastControlTarget = new Map<StationName, string>();
  /** Joined stations already warned, this match, that there is no Driver
   *  Station to send control packets to. Cleared when one turns up, so a
   *  second drop warns again. */
  private warnedNoDs = new Set<StationName>();
  /** Last FMS UDP status heartbeat per station — only an FMS-attached DS sends these */
  private lastDsHeartbeat = new Map<StationName, number>();
  /** Recent DS status arrival times per station (last few), so a steady
   *  stream can be told apart from one stray packet. */
  private recentDsHeartbeats = new Map<StationName, number[]>();
  /** When the FMS last enabled each station — gates the DS-disable re-latch grace */
  private lastFmsEnable = new Map<StationName, number>();
  /** Whether the DS has reported itself enabled since the last FMS enable.
   *  The 2027 DS does not set the status "enabled" bit the way the NI DS
   *  does (2026-09-12: 5940's robot ran, yet every status said disabled),
   *  so for it a "disabled" report only counts as the team pressing Disable
   *  if the DS reported enabled first — a real enabled→disabled transition. */
  private dsEnabledSeen = new Map<StationName, boolean>();
  /** Stations whose comms-loss "disabled" report has been logged this match (log once, not at 2 Hz). */
  private commsLossLogged = new Set<StationName>();
  /** When the admin console last enabled each station, so a Disable that
   *  lands right behind it can be recognised as a double click. */
  private lastAdminEnable = new Map<StationName, number>();
  /** Which FMS enable (timestamp) the first-status diagnostic was logged for */
  private dsStatusLoggedFor = new Map<StationName, number>();
  /** Socket control packets are sent from. Replaced by the FMS server's
   *  10.0.100.5:1160 listener at startup (see setUdpSocket); the initial
   *  ephemeral-port socket only exists so tests can run without the server. */
  private udpSocket: dgram.Socket;
  private listeners: ((state: MatchState) => void)[] = [];
  private matchNumber = 0;
  /** Unique id for the current match — assigned at startMatch, cleared when the field returns to idle/created. */
  private matchId: string | null = null;
  /** Share token for the current match's public summary page (see publicMatchApi). */
  private shareToken: string | null = null;
  private endReason: MatchEndReason | undefined;
  /** When the field E-Stop was latched (epoch ms), or null. Independent of
   *  the match: only staff clearing it (clearFieldEStop / clearEStop()) lets
   *  it go. While set, every station counts as e-stopped (isEStopped). */
  private fieldEStopSince: number | null = null;
  private teamResolver: TeamResolver;
  /** The team a station is about to be configured for once held Wi-Fi
   *  changes apply — a match holds them, so this is who actually presses
   *  Join. Falls back to teamResolver when not supplied. */
  private projectedTeamResolver: TeamResolver;
  /** When each station's team took the slot, supplied by index.ts from the
   *  radio's active config. Null = no team, or a config that predates this. */
  private connectedAtResolver?: (station: StationName) => number | null;
  /** Why a station's robot may not be enabled (field control-system policy),
   *  supplied by index.ts. Null/undefined = allowed. */
  private enableBlocked?: (station: StationName) => string | null;
  /** Stations e-stopped out of a match, and when that began. */
  private outOfMatchStops = new Map<StationName, number>();
  /** Those whose Driver Station hasn't been seen to stop yet: index.ts cuts its
   *  control traffic, and clearing is refused (see reviewStopWaits). */
  private stopWaits = new Set<StationName>();
  /** When each e-stop on a station began, field or its own. */
  private eStopSince = new Map<StationName, number>();
  /** When each robot last said it was enabled, in its own UDP 1150 replies or
   *  its DS's status. Those can disagree, and "enabled" has to win. */
  private robotEnabledAt = new Map<StationName, number>();
  /** E-stopped robots still saying they're enabled, past the grace period. */
  private enabledThroughStops = new Set<StationName>();
  private stopWaitTimer: ReturnType<typeof setInterval> | null = null;
  /** Where every change to the stops goes, and what it last got. */
  private saveStops?: (stops: SavedStops) => void;
  private savedStopsJson = '';
  /** Silence from a DS counts for nothing before this (RESTORED_STOP_QUIET_MS). */
  private dsSilenceCountsFrom = 0;
  /** The newest DS→robot control packet the packet capture saw per station. */
  private lastDsControl = new Map<StationName, { at: number; enabled: boolean | null }>();
  /** Why a station's robot is held disabled OUTSIDE a match (policy block or
   *  the admin out-of-match switch), supplied by index.ts. Reported to the
   *  team's station page for unjoined stations only; never gates an enable
   *  here — the FMS hold loop in index.ts does the holding. */
  private outOfMatchHold?: (station: StationName) => string | null;
  /** Maps physical station → alliance match slot during an active match */
  private portToSlot = new Map<StationName, MatchSlot>();
  /** Which alliance won auto (computed after auto ends) */
  private autoWinnerAlliance: Alliance | null = null;
  /** Challenge tally for the run being set up or running. Reset per match. */
  private challengeTally: Record<Alliance, ChallengeTally> = emptyChallengeTally();
  /** `totalMatchTime` at the instant the robots went live, or null before
   *  the horn. Finish times and splits are measured from here. */
  private runStartedAt: number | null = null;
  /** Relay running order per alliance — match-slot order, frozen at start.
   *  Leg i is run by `relayOrder[alliance][i]`. */
  private relayOrder: Record<Alliance, StationName[]> = { red: [], blue: [] };
  /** Optional callback to get auto-period scores for auto winner determination.
   *  Returns { red: number, blue: number } totals. */
  private autoScoreResolver?: () => { red: number; blue: number };

  /** The robot (SSID) alongside each resolver above, same views. */
  private robotResolver: RobotResolver;
  private projectedRobotResolver: RobotResolver;

  constructor(
    teamResolver?: TeamResolver,
    projectedTeamResolver?: TeamResolver,
    robotResolver?: RobotResolver,
    projectedRobotResolver?: RobotResolver,
  ) {
    this.teamResolver = teamResolver ?? (() => null);
    this.projectedTeamResolver = projectedTeamResolver ?? this.teamResolver;
    this.robotResolver = robotResolver ?? (() => null);
    this.projectedRobotResolver = projectedRobotResolver ?? this.robotResolver;
    this.udpSocket = dgram.createSocket('udp4');
    for (const station of StationNameList) {
      this.stationStates.set(station, {
        teamNumber: null,
        enabled: false,
        eStop: false,
        aStop: false,
        mode: 'teleOp',
        joined: false,
        ready: false,
        alliance: null,
        matchSlot: null,
        disabledBy: null,
      });
      this.sequenceNumbers.set(station, 0);
    }
    for (const role of StaffRoleList) {
      this.staffReady.set(role, { ready: false, ignored: false });
    }
    setInterval(() => this.sendJoinedHeartbeat(), HEARTBEAT_INTERVAL_MS);

    // Sweep stale staff presence — a role whose page closed drops to
    // disconnected, and if it was required-but-ready its stale ready is cleared.
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const role of StaffRoleList) {
        const last = this.lastStaffHeartbeat.get(role);
        const connected = last !== undefined && now - last < STAFF_CONNECTED_TIMEOUT_MS;
        if (!connected && this.lastStaffHeartbeat.has(role)) {
          this.lastStaffHeartbeat.delete(role);
          const s = this.staffReady.get(role)!;
          if (s.ready) {
            s.ready = false;
            console.log(`Staff ${role} disconnected — ready cleared`);
          }
          changed = true;
        }
      }
      // A ready team whose DS has stopped talking to the field is in the
      // same position: the robot would not enable at the start.
      if (this.unreadyStationsWithoutDs()) changed = true;
      if (changed) this.broadcast();
    }, 2_000);

    // Sweep stale DS connections — if no packet in 20s (~3 missed heartbeats), clear
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [station, conn] of this.dsConnections) {
        if (now - conn.lastSeen > 20_000) {
          this.dsConnections.delete(station);
          changed = true;
          console.log(`DS stale: ${station} (last seen ${Math.round((now - conn.lastSeen) / 1000)}s ago)`);
        }
      }
      if (changed) this.broadcast();
    }, 5_000);
  }

  /** Send control packets from the FMS server's UDP 1160 socket so they
   *  arrive from 10.0.100.5:1160 — the 2027 DS ignores them otherwise. */
  setUdpSocket(socket: dgram.Socket) {
    if (socket === this.udpSocket) return;
    const old = this.udpSocket;
    this.udpSocket = socket;
    try {
      old.close();
    } catch {
      // already closed
    }
    console.log('Match control packets now sent from the FMS UDP 1160 socket');
  }

  setDSAddress(station: StationName, ip: string) {
    const now = Date.now();
    const existing = this.dsConnections.get(station);
    const ipChanged = !existing || existing.ip !== ip;
    // Always update lastSeen, but only broadcast when the IP changed or
    // enough time has passed to warrant a UI heartbeat update (~2s debounce).
    this.dsConnections.set(station, { ip, lastSeen: now });
    if (ipChanged || !existing || now - existing.lastSeen >= 2_000) {
      this.broadcast();
    }
  }

  /** Record which DS generation (and, for the 2027 DS, which UDP control port)
   *  lives at a DS address. Called on every team-number handshake. */
  setDsEndpoint(ip: string, protocol: DsProtocol, udpPort: number) {
    const existing = this.dsEndpoints.get(ip);
    if (existing?.protocol === protocol && existing.udpPort === udpPort) return;
    this.dsEndpoints.set(ip, { protocol, udpPort });
    if (existing?.protocol !== protocol) {
      console.log(
        `DS ${ip} is a ${protocol === 'ds2027' ? '2027 (SystemCore)' : 'legacy NI'} Driver Station, control UDP ${udpPort}`,
      );
      this.broadcast();
    } else {
      // The 2027 DS picks a new port on every TCP reconnect (~6 s while it
      // is not assigned a station). Summarize instead of logging each one.
      const d = this.endpointChurn.get(ip) ?? { count: 0, lastReport: 0 };
      d.count++;
      if (Date.now() - d.lastReport >= 60_000) {
        console.log(`DS ${ip} control UDP port now ${udpPort} (${d.count} change(s) in the last minute)`);
        d.count = 0;
        d.lastReport = Date.now();
      }
      this.endpointChurn.set(ip, d);
    }
  }

  /** Which Driver Station generation is at this address, if it has said. */
  dsProtocolOf(ip: string): DsProtocol | undefined {
    return this.dsEndpoints.get(ip)?.protocol;
  }

  /** UDP destination + protocol for control packets to a DS address. */
  private endpointFor(ip: string): { protocol: DsProtocol; udpPort: number } {
    return this.dsEndpoints.get(ip) ?? { protocol: 'legacy', udpPort: UdpSendPort };
  }

  /** Which DS generation talks from this address ('legacy' until it has
   *  handshaked as a 2027 DS). */
  dsProtocolFor(ip: string): DsProtocol {
    return this.endpointFor(ip).protocol;
  }

  clearDSAddress(station: StationName) {
    if (!this.dsConnections.has(station)) return;
    this.dsConnections.delete(station);
    this.broadcast();
  }

  /** True when the station's DS is attached to the FMS: its UDP status
   *  heartbeats (sent only in FMS mode) have been arriving recently. */
  isDsAttached(station: StationName): boolean {
    const last = this.lastDsHeartbeat.get(station);
    return last !== undefined && Date.now() - last < DS_ATTACHED_TIMEOUT_MS;
  }

  /** How many DS status packets arrived for this station in the last
   *  `windowMs`. A DS under FMS control sends about two a second. */
  dsStatusCount(station: StationName, windowMs: number, now = Date.now()): number {
    return (this.recentDsHeartbeats.get(station) ?? []).filter(t => now - t <= windowMs).length;
  }

  /** The alliance match slot to advertise to a station's DS — this is the byte
   *  that tells the DS which side of the field it is on. During an active match
   *  it is the assigned portToSlot mapping; before the match starts it is
   *  derived from the alliance the station joined, so a blue-alliance DS is told
   *  it is on the blue side as soon as it attaches (portToSlot is only populated
   *  at startMatch — the old 'red1' fallback put every joined DS on red until
   *  the match began). Falls back to the physical default slot when the station
   *  has no alliance. */
  slotForStation(station: StationName): MatchSlot {
    const assigned = this.portToSlot.get(station);
    if (assigned) return assigned;
    const state = this.stationStates.get(station);
    if (state?.joined && state.alliance) {
      const peers = StationNameList.filter(s => {
        const p = this.stationStates.get(s)!;
        return p.joined && p.alliance === state.alliance;
      });
      const position = Math.min(Math.max(peers.indexOf(station), 0) + 1, 3) as StationNumber;
      return `${state.alliance}${position}` as MatchSlot;
    }
    return defaultSlotToRadio[station];
  }

  /** Gate every enable on the field's control-system policy. A blocked robot
   *  is never enabled, in a match or out of one. */
  setEnableBlocked(resolver: (station: StationName) => string | null) {
    this.enableBlocked = resolver;
  }

  /** Why an unjoined station's robot is held disabled out of a match (shown
   *  on its station page as `heldReason`). Display only — see outOfMatchHold. */
  setOutOfMatchHold(resolver: (station: StationName) => string | null) {
    this.outOfMatchHold = resolver;
  }

  /** Where games come from. Re-reads the current game into a match that is
   *  only set up (or no match), so a switch on /admin shows at once. */
  setGameProvider(provider: GameProvider) {
    this.games = provider;
    this.refreshGame();
  }

  /**
   * Pick up the game staff selected. Only before a match starts: a running
   * (or finished) match keeps the game it was set up with. Keeps the host's
   * skip-auto and auto-winner choices where the new game still has them.
   */
  refreshGame() {
    if (this.syncPendingGame()) this.broadcast();
  }

  /**
   * Point the pending config at the current game, without broadcasting.
   * True if it changed. Compared by content: a reload re-reads every game
   * file into new objects, and an unchanged game mustn't cost a set-up
   * match its ready check.
   */
  private syncPendingGame(): boolean {
    if (this.phase !== 'idle' && this.phase !== 'created') return false;
    if (isChallengeConfig(this.pendingConfig)) return false;
    const game = this.games.current();
    if (this.pendingConfig.game === game) return false;
    if (JSON.stringify(this.pendingConfig.game) === JSON.stringify(game)) {
      this.pendingConfig = { ...this.pendingConfig, game };
      return false;
    }
    const next = this.officialPending(game, this.pendingConfig);
    // Skip auto needs a pre-set winner in a game that has one. One carried
    // over from a game without would leave a match that can't start.
    if (next.skipAuto && hasAutoWinner(game) && next.autoWinner !== 'red' && next.autoWinner !== 'blue') {
      next.skipAuto = false;
    }
    this.pendingConfig = next;
    if (this.phase === 'created') this.closeReadyCheck();
    console.log(`Match game: ${game.name} (${game.id})`);
    return true;
  }

  /** An official pending config for `game`, keeping what the host may set. */
  private officialPending(game: GameDefinition, requested: Partial<MatchConfig>): MatchConfig {
    const base = officialConfig(game);
    if (!hasAutoWinner(game)) return { ...base, skipAuto: requested.skipAuto ?? false };
    return { ...base, skipAuto: requested.skipAuto ?? false, autoWinner: requested.autoWinner ?? base.autoWinner };
  }

  /** The rules of the match on the field (or about to be). */
  private rules(): GameRules {
    return this.games.rulesFor(gameOf(this.config ?? this.pendingConfig));
  }

  /** Set callback used to determine auto winner from scoring data. */
  setAutoScoreResolver(resolver: () => { red: number; blue: number }) {
    this.autoScoreResolver = resolver;
  }

  /** Supply when each station's team took its slot, for clients that order
   *  teams by how long they have been on the field. */
  setConnectedAtResolver(resolver: (station: StationName) => number | null) {
    this.connectedAtResolver = resolver;
  }

  // ── Match lifecycle (controller actions) ────────────────────────────

  /** Create a new match — transitions to 'created' phase where stations can join. */
  createMatch() {
    if (this.phase !== 'idle' && this.phase !== 'postMatch') {
      appRefuse(`Cannot create match in phase ${this.phase}`);
      return;
    }
    this.cancelPostMatchAutoClear();
    // Reset all station states
    this.liftingEStops(() => {
      for (const state of this.stationStates.values()) {
        state.joined = false;
        state.ready = false;
        state.alliance = null;
        state.matchSlot = null;
        state.enabled = false;
        releaseEStop(state);
        state.aStop = false;
        state.disabledBy = null;
      }
    });
    // Format carries over between matches: an event host runs dozens of
    // challenge runs back to back and shouldn't re-pick every time. Every
    // other pending choice resets. The created-phase UI states the format
    // loudly so a real match can't quietly inherit a challenge clock.
    this.pendingConfig = isChallengeConfig(this.pendingConfig)
      ? challengeConfig(this.pendingConfig)
      : officialConfig(this.games.current());
    this.config = null;
    this.portToSlot.clear();
    this.autoWinnerAlliance = null;
    this.challengeTally = emptyChallengeTally();
    this.endReason = undefined;
    this.resetReadyCheckAndStaff();
    this.phase = 'created';
    console.log('Match created — waiting for stations to join');
    this.broadcast();
  }

  /** Cancel a created match — back to idle. However it was cancelled (staff,
   *  a team page, or its own abandoned-setup clock), the join requests it was
   *  holding then go through (setupCancelledHook): a match that never ran
   *  has nothing to protect, and with it gone nobody may be at the match
   *  page to press Apply now. */
  cancelMatch() {
    if (this.phase !== 'created') {
      appRefuse(`Cannot cancel match in phase ${this.phase}`);
      return;
    }
    for (const state of this.stationStates.values()) {
      state.joined = false;
      state.ready = false;
      state.alliance = null;
      state.matchSlot = null;
      state.aStop = false;
    }
    this.resetReadyCheckAndStaff();
    this.phase = 'idle';
    console.log('Match cancelled');
    this.broadcast();
    this.setupCancelledHook?.();
  }

  /** Run the abandoned-setup clock exactly while a match is set up with no
   *  team joined: a join stops it, the last team leaving starts it afresh.
   *  Staff activity does not reset it — staff pages heartbeat, so a page
   *  left open would keep an abandoned match alive forever. */
  private syncSetupAutoCancel() {
    if (this.phase === 'created' && this.getJoinedCount() === 0) {
      if (this.setupAutoCancelTimer) return;
      this.setupExpiresAt = Date.now() + SETUP_AUTO_CANCEL_MS;
      this.setupAutoCancelTimer = setTimeout(() => this.cancelAbandonedSetup(), SETUP_AUTO_CANCEL_MS);
      this.setupAutoCancelTimer.unref();
      return;
    }
    if (this.setupAutoCancelTimer) clearTimeout(this.setupAutoCancelTimer);
    this.setupAutoCancelTimer = null;
    this.setupExpiresAt = null;
  }

  private cancelAbandonedSetup() {
    this.setupAutoCancelTimer = null;
    this.cancelEmptySetup(`Set-up match abandoned: no team joined in ${SETUP_AUTO_CANCEL_MS / 60_000} minutes`);
  }

  /** A team page's "Clear the empty match": the same as the abandoned-setup
   *  clock running out, just sooner. Refused (false) once anyone has joined, or when no
   *  match is set up: the button the team saw may be stale. */
  clearEmptySetup(who: string): boolean {
    return this.cancelEmptySetup(`Set-up match cleared by ${who}: no team had joined`);
  }

  private cancelEmptySetup(why: string): boolean {
    if (this.phase !== 'created' || this.getJoinedCount() > 0) return false;
    console.log(why);
    this.cancelMatch();
    return true;
  }

  /** Runs after a set-up match has been cancelled — by staff, by a team
   *  page clearing an empty one, or by its own clock — so the join requests
   *  it was holding can go through without waiting for Apply now. */
  private setupCancelledHook?: () => void;
  setSetupCancelledHook(fn: () => void) {
    this.setupCancelledHook = fn;
  }

  /** Swap a station to the opposite alliance (controller only, pre-match). */
  swapStationAlliance(station: StationName) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot swap station alliance in phase ${this.phase}`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (!state.joined || !state.alliance) {
      appRefuse(`Station ${station} is not joined to an alliance`);
      return;
    }
    const newAlliance: Alliance = state.alliance === 'red' ? 'blue' : 'red';
    // Enforce max 3 per alliance
    const allianceCount = [...this.stationStates.values()].filter(s => s.joined && s.alliance === newAlliance).length;
    if (allianceCount >= 3) {
      appRefuse(`Cannot swap ${station} to ${newAlliance}: alliance already has 3 stations`);
      return;
    }
    state.alliance = newAlliance;
    state.ready = false;
    this.closeReadyCheck();
    console.log(`Station ${station} swapped to ${newAlliance} alliance`);
    this.broadcast();
  }

  /** Kick a station from the match (controller only, pre-match). */
  kickStation(station: StationName) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot kick station in phase ${this.phase}`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (!state.joined) {
      appRefuse(`Station ${station} is not joined`);
      return;
    }
    state.joined = false;
    state.ready = false;
    state.alliance = null;
    state.matchSlot = null;
    state.aStop = false;
    this.closeReadyCheck();
    console.log(`Station ${station} kicked from match`);
    this.broadcast();
  }

  /** Set the auto winner manually — used for 'pause' mode during autoPause or skip-auto pre-set. */
  setAutoWinner(winner: Alliance) {
    this.autoWinnerAlliance = winner;
    console.log(`Auto winner set: ${winner}`);

    // If we're in autoPause awaiting a winner, resume the pause countdown
    if (this.phase === 'autoPause' && this.config?.autoWinner === 'pause') {
      // The tick was frozen while waiting — restart it so the pause countdown runs
      this.lastTickTime = Date.now();
      this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
      console.log(`Auto pause countdown resumed (${this.remainingTime.toFixed(1)}s remaining)`);
    }
    this.broadcast();
  }

  // ── Speed challenge ───────────────────────────────────────────────

  /** Phases where the tally can still be edited: while the run is being set
   *  up, while it's going, and after the buzzer until the field clears —
   *  a miscount is always noticed a few seconds too late. */
  private canTallyChallenge(): boolean {
    if (!isChallengeConfig(this.config ?? this.pendingConfig)) return false;
    return this.phase !== 'idle' && this.phase !== 'created' && this.phase !== 'countdown';
  }

  /** Add to (or subtract from) an alliance's laps and penalties. */
  challengeAdjust(alliance: Alliance, laps = 0, penalties = 0) {
    if (!this.canTallyChallenge()) {
      appRefuse(`Challenge tally ignored for ${alliance}: the field is not running a challenge`);
      return;
    }
    const tally = this.challengeTally[alliance];
    tally.laps = Math.max(0, tally.laps + Math.round(laps));
    tally.penalties = Math.max(0, tally.penalties + Math.round(penalties));
    this.broadcast();
  }

  /** Seconds since the robots went live, pauses excluded. Undefined before
   *  the horn. */
  private runElapsed(): number | undefined {
    if (this.runStartedAt === null) return undefined;
    return Math.max(0, this.totalMatchTime - this.runStartedAt);
  }

  /** Whether an alliance's clock has stopped in a count-up run. */
  private allianceFinished(alliance: Alliance | null): boolean {
    return alliance !== null && this.challengeTally[alliance].finishedAt !== undefined;
  }

  /** Common guard for stopping an alliance's clock. Returns the elapsed time
   *  to record, or undefined (with the reason logged) when it can't be. */
  private checkCanFinish(alliance: Alliance, what: string): number | undefined {
    const config = this.config;
    if (!config || !isChallengeConfig(config)) {
      appRefuse(`${what} ignored for ${alliance}: the field is not running a challenge`);
      return undefined;
    }
    if (!isCountUpTiming(config.challengeTiming)) {
      appRefuse(`${what} ignored for ${alliance}: this run is timed by the window, not a stopwatch`);
      return undefined;
    }
    if (!robotsEnabledPhase(this.phase)) {
      appRefuse(`${what} ignored for ${alliance} in phase ${this.phase}`);
      return undefined;
    }
    if (!this.participatingAlliances().includes(alliance)) {
      appRefuse(`${what} ignored for ${alliance}: no robot on the field for that alliance`);
      return undefined;
    }
    if (this.allianceFinished(alliance)) return undefined;
    return this.runElapsed() ?? 0;
  }

  /** Stop the clock for one alliance (stopwatch, or a manual relay). Its
   *  robots are disabled where they stand; when every alliance on the field
   *  has finished, the run ends rather than waiting out the cap. */
  challengeFinish(alliance: Alliance) {
    if (isFmsHandoff(this.config)) {
      appRefuse(`Challenge finish ignored for ${alliance}: a relay finishes through its last hand-off`);
      return;
    }
    const elapsed = this.checkCanFinish(alliance, 'Challenge finish');
    if (elapsed === undefined) return;
    this.recordFinish(alliance, elapsed, 'admin');
  }

  /** Stop an alliance's clock and hold its robots down for the rest of the
   *  run. `disabledBy` is what keeps them down: a finished robot must not
   *  come back through a resume or the team's re-enable button. */
  private recordFinish(alliance: Alliance, elapsed: number, disabledBy: 'admin' | 'relay') {
    this.challengeTally[alliance].finishedAt = elapsed;
    for (const station of this.allianceStations(alliance)) {
      const state = this.stationStates.get(station)!;
      state.enabled = false;
      state.disabledBy = disabledBy;
    }
    this.sendPacketsToAll();
    console.log(`Challenge: ${alliance} finished at ${elapsed.toFixed(2)}s`);
    this.endRunIfEveryoneFinished();
  }

  /** End the run once no participating alliance is still on the clock.
   *  Broadcasts either way. */
  private endRunIfEveryoneFinished() {
    const stillRunning = this.participatingAlliances().filter(a => !this.allianceFinished(a));
    if (stillRunning.length === 0) {
      console.log('Challenge: every alliance has finished — ending the run');
      this.endChallengeRun();
      return;
    }
    this.broadcast();
  }

  // ── Relay ─────────────────────────────────────────────────────────

  /** The station whose leg it is, or undefined when the alliance has no
   *  legs left (finished, or nobody on that alliance). */
  private relayRunner(alliance: Alliance): StationName | undefined {
    if (this.allianceFinished(alliance)) return undefined;
    return this.relayOrder[alliance][this.challengeTally[alliance].splits?.length ?? 0];
  }

  /** The runner is home: record the split, hold that robot down, and send
   *  the next one — or stop the clock if it was the last. Reached from the
   *  line ref's button, or in `ds` hand-off from the runner disabling itself. */
  relayAdvance(alliance: Alliance, source: 'staff' | 'ds' = 'staff') {
    if (!isFmsHandoff(this.config)) {
      appRefuse(`Relay hand-off ignored for ${alliance}: the field is not running a relay with FMS hand-offs`);
      return;
    }
    const elapsed = this.checkCanFinish(alliance, 'Relay hand-off');
    if (elapsed === undefined) return;

    const tally = this.challengeTally[alliance];
    const runner = this.relayRunner(alliance);
    tally.splits = [...(tally.splits ?? []), elapsed];
    const leg = tally.splits.length;
    if (runner) {
      const state = this.stationStates.get(runner)!;
      state.enabled = false;
      state.disabledBy = 'relay';
    }
    console.log(`Relay: ${alliance} leg ${leg} (${runner ?? 'nobody'}) home at ${elapsed.toFixed(2)}s (${source})`);

    const next = this.relayRunner(alliance);
    if (!next) {
      this.recordFinish(alliance, elapsed, 'relay');
      return;
    }
    this.enableStation(next, 'teleOp');
    this.sendPacketsToAll();
    this.broadcast();
  }

  /** A runner's own disable is the hand-off, when the relay is set up that
   *  way. Anyone else's disable is just a disable. */
  private relayHandoffFromDisable(station: StationName) {
    if (!isFmsHandoff(this.config) || this.config?.relayHandoff !== 'ds') return;
    if (!robotsEnabledPhase(this.phase)) return;
    const alliance = this.stationStates.get(station)!.alliance;
    if (!alliance || this.relayRunner(alliance) !== station) return;
    this.relayAdvance(alliance, 'ds');
  }

  /** Enable one station for the run, honouring e-stop, a-stop and field
   *  policy. Returns false (with the reason logged) if it stayed down. */
  private enableStation(station: StationName, mode: 'auto' | 'teleOp'): boolean {
    const state = this.stationStates.get(station)!;
    const blocked = this.enableBlocked?.(station);
    if (blocked) {
      state.enabled = false;
      console.log(`Not enabling ${station}: ${blocked}`);
      return false;
    }
    if (!state.joined || this.isEStopped(station) || state.aStop) {
      if (state.joined) console.log(`Not enabling ${station}: ${this.eStopLabel(station) ?? 'a-stop'} is latched`);
      return false;
    }
    if (state.disabledBy === 'estop') {
      console.log(`Not enabling ${station}: it came out of an e-stop and waits for Enable`);
      return false;
    }
    state.enabled = true;
    state.mode = mode;
    state.disabledBy = null;
    this.markFmsEnabled(station);
    return true;
  }

  /** Joined stations of one alliance, in match-slot order. */
  private allianceStations(alliance: Alliance): StationName[] {
    return StationNameList.filter(s => {
      const state = this.stationStates.get(s)!;
      return state.joined && state.alliance === alliance;
    });
  }

  /** Which alliances have a robot on the field for this run. */
  private participatingAlliances(): Alliance[] {
    const alliances = new Set<Alliance>();
    for (const state of this.stationStates.values()) {
      if (state.joined && state.alliance) alliances.add(state.alliance);
    }
    return [...alliances];
  }

  /** Finish the run early, as the buzzer would have. */
  private endChallengeRun() {
    this.endReason = 'normal';
    this.phase = 'postMatch';
    this.remainingTime = POST_MATCH_COUNT_SECONDS;
    this.disableAll();
    this.sendPacketsToAll();
    this.schedulePostMatchAutoClear();
    this.broadcast();
  }

  // ── Station self-service ──────────────────────────────────────────

  /** Join a station to a specific alliance (decoupled from physical port). */
  joinStationAlliance(station: StationName, alliance: Alliance) {
    // Only allow joining during 'created' phase
    if (this.phase !== 'created') {
      appRefuse(`Cannot join station ${station}: no match is set up`);
      return;
    }
    // Enforce max 3 per alliance
    const allianceCount = [...this.stationStates.values()].filter(s => s.joined && s.alliance === alliance).length;
    if (allianceCount >= 3) {
      appRefuse(`Cannot join ${station} to ${alliance}: alliance already has 3 stations`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (state.joined) {
      // Already joined — allow changing alliance if not ready
      if (state.alliance !== alliance) {
        state.alliance = alliance;
        state.ready = false;
        state.matchSlot = null;
        this.closeReadyCheck();
        console.log(`Station ${station} switched to ${alliance} alliance`);
        this.broadcast();
      }
      return;
    }
    // Joining says "this robot is playing on": a release waiting for it
    // (the end of the last match queues every robot to leave) is withdrawn
    // before the roster works out who joined.
    this.stationJoinHook?.(station);
    // The roster names the robot that joined, not whatever the slot's radio
    // holds right now: while a match exists Wi-Fi changes are held, so the
    // radio may still carry the previous team. Kept until the station leaves.
    state.teamNumber = this.projectedTeamResolver(station);
    state.robot = this.projectedRobotResolver(station);
    state.joined = true;
    // A team Stop is for driving outside matches; match control takes over.
    state.teamStopped = false;
    state.ready = false;
    state.alliance = alliance;
    state.matchSlot = null;
    this.closeReadyCheck();
    console.log(`Station ${station} (team ${state.teamNumber ?? 'none'}) joined ${alliance} alliance`);
    this.broadcast();
  }

  /** A joined station's robot changed underneath it during setup — its team
   *  released the Wi-Fi, staff released the slot, or a held request was
   *  withdrawn or replaced by another team. The roster entry would otherwise
   *  keep naming a robot that is no longer coming, so the station leaves.
   *  Call when the radio's active or held config changes. Only acts during
   *  setup: once a match runs the roster is the record of who played. */
  reconcileJoinedTeams() {
    if (this.phase !== 'created') return;
    let changed = false;
    for (const station of StationNameList) {
      const state = this.stationStates.get(station)!;
      if (!state.joined) continue;
      const now = this.projectedTeamResolver(station);
      // Same team, other robot counts as a change: a team runs two robots.
      if (now === state.teamNumber && this.projectedRobotResolver(station) === (state.robot ?? null)) continue;
      console.log(
        `Station ${station} left match: robot changed from team ${state.teamNumber ?? 'none'} to ${now ?? 'none'}`,
      );
      state.joined = false;
      state.ready = false;
      state.alliance = null;
      state.matchSlot = null;
      state.aStop = false;
      state.teamNumber = this.teamResolver(station);
      state.robot = this.robotResolver(station);
      changed = true;
    }
    if (!changed) return;
    this.closeReadyCheck();
    this.broadcast();
  }

  /** Leave the match. Allowed at any time — during active match, disables robot and returns to free-drive. */
  leaveStation(station: StationName) {
    const state = this.stationStates.get(station)!;
    if (!state.joined) return;

    const wasMatchActive = this.isMatchActive();

    // If match is active, disable the robot immediately
    if (wasMatchActive) {
      state.enabled = false;
      this.sendDSPacket(station);
    }

    state.joined = false;
    state.ready = false;
    state.alliance = null;
    state.matchSlot = null;
    state.aStop = false;
    this.portToSlot.delete(station);
    console.log(`Station ${station} left match${wasMatchActive ? ' (mid-match)' : ''}`);

    // If all stations have left during an active match, end it automatically
    if (wasMatchActive && this.getJoinedCount() === 0) {
      this.endMatchEmpty();
      return; // endMatchEmpty broadcasts
    }
    // In a count-up challenge the departure may have been the last robot
    // still on the clock — don't leave the field idling to the cap.
    if (wasMatchActive && robotsEnabledPhase(this.phase) && isCountUpTiming(this.config?.challengeTiming)) {
      this.endRunIfEveryoneFinished();
      return; // broadcasts either way
    }

    // A pre-match departure changes the roster — re-close the ready check.
    if (this.phase === 'created') this.closeReadyCheck();
    this.broadcast();
  }

  /** A team readies (or un-readies) from its station page. `force` is the
   *  match control page's "Ready anyway": it skips the Driver-Station-link
   *  requirement for one station, for when field staff can see the DS is
   *  fine and pFMS cannot (the July 2026 failure, see below). */
  setReady(station: StationName, ready: boolean, { force = false }: { force?: boolean } = {}) {
    // A joined team backing out during the pre-start countdown cancels the
    // start: abort back to setup and mark them un-ready, so the match can't
    // restart until they ready up again.
    if (this.phase === 'countdown' && !ready) {
      const state = this.stationStates.get(station)!;
      if (!state.joined) {
        appRefuse(`Station ${station} is not joined, cannot set ready`);
        return;
      }
      this.abortCountdown(station);
      state.ready = false;
      console.log(`Station ${station} un-readied during countdown — countdown aborted`);
      this.broadcast();
      return;
    }
    if (this.phase !== 'created') {
      appRefuse(`Cannot change ready state for ${station} in phase ${this.phase}`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (!state.joined) {
      appRefuse(`Station ${station} is not joined, cannot set ready`);
      return;
    }
    // Teams can't ready up until the host opens the ready check.
    if (ready && !this.readyRequested) {
      appRefuse(`Station ${station} cannot ready: the host has not opened the ready check`);
      return;
    }
    // A DS the field cannot hear will not obey match control, so readying it
    // would start a match against a robot that never enables (2026-09-27,
    // match 64: 4159 readied with its DS still holding a handshake for the
    // station it had just been moved off, and sat out the whole match).
    // History: this gate existed 2026-07-17..19 and was reverted because
    // dsAttached read false for every DS — the radio config that maps a
    // heartbeat's team number to its station was being wiped by deploys.
    // That was fixed 2026-07-24 (radio config self-heals), and a team the
    // roster can't resolve can't join a match anyway. Staff keep an escape
    // hatch: "Ready anyway" on the match control page (force).
    const attached = this.isDsAttached(station);
    if (ready && !attached && !force) {
      appRefuse(`Cannot ready ${station}: the field is not hearing from its Driver Station`);
      return;
    }
    if (ready && force && !attached) {
      this.forcedReady.add(station);
      console.log(`Station ${station} ready: true (staff override — Driver Station not attached)`);
    } else {
      this.forcedReady.delete(station);
      console.log(`Station ${station} ready: ${ready}`);
    }
    state.ready = ready;
    this.broadcast();
  }

  /** Un-ready any station, during setup, whose Driver Station has stopped
   *  talking to the field — unless staff readied it with "Ready anyway".
   *  Returns true when something changed (the caller broadcasts). */
  private unreadyStationsWithoutDs(): boolean {
    let changed = false;
    for (const [station, state] of this.stationStates) {
      if (!state.ready) {
        this.forcedReady.delete(station);
        continue;
      }
      if (this.phase !== 'created' || this.forcedReady.has(station)) continue;
      if (this.isDsAttached(station)) continue;
      state.ready = false;
      changed = true;
      console.log(`Station ${station} un-readied: the field stopped hearing from its Driver Station`);
    }
    return changed;
  }

  /** Update match config — only skipAuto and autoWinner are user-settable.
   *  Durations and the game are the server's. */
  updateMatchConfig(config: MatchConfig) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot update match config in phase ${this.phase}`);
      return;
    }
    if (config.format === 'challenge') {
      // A field event, not a match: the host picks the window. This is the
      // ONLY path that may set a duration — an official match always runs
      // the selected game's timing, whatever a client sends.
      this.pendingConfig = challengeConfig(config);
    } else {
      // Only accept skipAuto and autoWinner — durations and game are the server's
      this.pendingConfig = this.officialPending(this.games.current(), config);
    }
    // Changing config invalidates the whole ready check
    this.closeReadyCheck();
    console.log('Match config updated:', this.pendingConfig);
    this.broadcast();
  }

  /** Close the ready check: no one is "ready" and the host must re-open it.
   *  Called whenever the roster changes (join/leave/swap/kick/config) so a match
   *  can't start against a stale readiness snapshot. Keeps staff "ignore"
   *  choices — those are the host's per-match intent, not readiness. */
  private closeReadyCheck() {
    this.readyRequested = false;
    for (const state of this.stationStates.values()) state.ready = false;
    for (const s of this.staffReady.values()) s.ready = false;
  }

  /** Reset the ready check + staff readiness for a brand-new (or torn-down)
   *  match. The host's "ignore" choices intentionally PERSIST across matches so
   *  a self-service field (no staff) is configured once, not re-ignored every
   *  match; a staffed event likewise stays "required". They reset only on a
   *  server restart. */
  private resetReadyCheckAndStaff() {
    this.readyRequested = false;
    for (const s of this.staffReady.values()) s.ready = false;
  }

  /** Host opens (or retracts) the ready check. Only meaningful during setup. */
  setReadyRequested(requested: boolean) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot change ready check in phase ${this.phase}`);
      return;
    }
    if (this.readyRequested === requested) {
      // Asking again while the check is already open is a nudge: everyone
      // has to confirm again (a driver who readied five minutes ago may have
      // walked off), but the check itself stays open.
      if (requested) this.clearTeamReadiness('ready check re-requested');
      return;
    }
    this.readyRequested = requested;
    if (!requested) {
      // Retracting clears everyone's ready so re-opening starts clean.
      for (const state of this.stationStates.values()) state.ready = false;
      for (const s of this.staffReady.values()) s.ready = false;
    }
    console.log(requested ? 'Ready check opened' : 'Ready check retracted');
    this.broadcast();
  }

  /** Un-ready every station without closing the ready check, so each drive
   *  team has to press Ready again. Used by the host's "Get Ready" call: the
   *  point of the call is a fresh confirmation, not a stale one. Staff
   *  readiness is left alone — the call is addressed to the teams. */
  clearTeamReadiness(reason: string) {
    if (this.phase !== 'created') return;
    let changed = false;
    for (const state of this.stationStates.values()) {
      if (state.ready) {
        state.ready = false;
        changed = true;
      }
    }
    if (changed) {
      console.log(`Station readiness cleared (${reason})`);
      this.broadcast();
    }
  }

  /** A staff role readies / un-readies. Gated exactly like station ready. */
  setStaffReady(role: StaffRole, ready: boolean) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot change staff ready for ${role} in phase ${this.phase}`);
      return;
    }
    const s = this.staffReady.get(role)!;
    if (ready && !this.readyRequested) {
      appRefuse(`Staff ${role} cannot ready: the host has not opened the ready check`);
      return;
    }
    if (ready && s.ignored) {
      appRefuse(`Staff ${role} cannot ready: role is marked not required for this match`);
      return;
    }
    if (s.ready === ready) return;
    s.ready = ready;
    console.log(`Staff ${role} ready: ${ready}`);
    this.broadcast();
  }

  /** Host marks a staff role required / not required for this match. Ignoring a
   *  role clears its ready so it drops out of the start gate immediately. */
  setStaffIgnored(role: StaffRole, ignored: boolean) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot change staff requirement for ${role} in phase ${this.phase}`);
      return;
    }
    const s = this.staffReady.get(role)!;
    if (s.ignored === ignored) return;
    s.ignored = ignored;
    if (ignored) s.ready = false;
    console.log(`Staff ${role} ${ignored ? 'ignored (not required)' : 'required'} for this match`);
    this.broadcast();
  }

  /** Presence heartbeat from an open staff page — drives the connected flag. */
  staffHeartbeat(role: StaffRole) {
    const wasConnected = this.isStaffConnected(role);
    this.lastStaffHeartbeat.set(role, Date.now());
    if (!wasConnected) this.broadcast();
  }

  private isStaffConnected(role: StaffRole): boolean {
    const last = this.lastStaffHeartbeat.get(role);
    return last !== undefined && Date.now() - last < STAFF_CONNECTED_TIMEOUT_MS;
  }

  /** Briefly block match starts, e.g. while the get-ready announcement plays —
   *  a countdown started mid-announcement finds the exclusive audio device
   *  busy and the 3-2-1 clip is silently dropped. */
  holdStart(ms: number) {
    this.startHoldUntil = Math.max(this.startHoldUntil, Date.now() + ms);
  }

  startMatch() {
    if (this.phase !== 'created') {
      appRefuse(`Cannot start match in phase ${this.phase}`);
      return;
    }
    if (this.restartCooldown && Date.now() < this.restartCooldown.until) {
      appRefuse('The countdown was just cancelled — wait a few seconds before starting again');
      return;
    }
    if (Date.now() < this.startHoldUntil) {
      appRefuse('Match start is held for a moment while the get-ready announcement finishes');
      return;
    }
    if (this.fieldEStopSince !== null) {
      appRefuse('Cannot start match: the field E-Stop is latched — clear it first');
      return;
    }

    if (!this.readyRequested) {
      appRefuse('Cannot start match: the host has not opened the ready check');
      return;
    }
    const joinedStations = StationNameList.filter(s => this.stationStates.get(s)!.joined);
    if (joinedStations.length === 0) {
      appRefuse('No stations have joined, cannot start match');
      return;
    }
    if (!joinedStations.every(s => this.stationStates.get(s)!.ready)) {
      appRefuse('Not all joined stations are ready, cannot start match');
      return;
    }
    const staffBlocking = StaffRoleList.filter(r => {
      const s = this.staffReady.get(r)!;
      return !s.ignored && !s.ready;
    });
    if (staffBlocking.length > 0) {
      appRefuse(`Cannot start match: staff not ready (${staffBlocking.join(', ')})`);
      return;
    }

    // If skipAuto, auto winner must be pre-set. A challenge has no auto period
    // to win, and pre-setting a winner to satisfy this would leak alliance
    // shift tinting and the game-data byte into a run that has neither. Nor
    // does a game without an auto winner.
    if (
      this.pendingConfig.skipAuto &&
      !isChallengeConfig(this.pendingConfig) &&
      hasAutoWinner(gameOf(this.pendingConfig))
    ) {
      if (
        this.pendingConfig.autoWinner !== 'red' &&
        this.pendingConfig.autoWinner !== 'blue' &&
        !this.autoWinnerAlliance
      ) {
        appRefuse('Cannot start a match without auto until the auto winner is set to red or blue');
        return;
      }
      // Pre-set the auto winner for skip-auto
      if (this.pendingConfig.autoWinner === 'red' || this.pendingConfig.autoWinner === 'blue') {
        this.autoWinnerAlliance = this.pendingConfig.autoWinner;
      }
    }

    this.config = { ...this.pendingConfig };
    this.warnedNoDs.clear();
    this.challengeTally = emptyChallengeTally();
    this.runStartedAt = null;
    this.matchNumber++;
    this.matchId = randomUUID();
    this.shareToken = mintShareToken();
    this.totalMatchTime = 0;
    this.endReason = undefined;

    // If auto winner was pre-set by 'red'/'blue' mode AND not skipping, clear it (will be computed after auto)
    if (!this.config.skipAuto && (this.config.autoWinner === 'red' || this.config.autoWinner === 'blue')) {
      // Pre-set auto winner is known at start — it'll be applied in computeAutoWinner()
      this.autoWinnerAlliance = null;
    }

    // Compute portToSlot mapping: assign each joined station to an alliance slot
    this.portToSlot.clear();
    const redStations = joinedStations.filter(s => this.stationStates.get(s)!.alliance === 'red');
    const blueStations = joinedStations.filter(s => this.stationStates.get(s)!.alliance === 'blue');
    for (let i = 0; i < redStations.length; i++) {
      const slot = `red${(i + 1) as StationNumber}` as MatchSlot;
      this.portToSlot.set(redStations[i], slot);
      this.stationStates.get(redStations[i])!.matchSlot = slot;
    }
    for (let i = 0; i < blueStations.length; i++) {
      const slot = `blue${(i + 1) as StationNumber}` as MatchSlot;
      this.portToSlot.set(blueStations[i], slot);
      this.stationStates.get(blueStations[i])!.matchSlot = slot;
    }
    // Relay legs run in slot order, and the order is frozen here so a
    // station leaving mid-run can't renumber everyone else's legs.
    this.relayOrder = { red: [...redStations], blue: [...blueStations] };

    // Handle skipAuto: if enabled, start directly in countdown → teleop
    const effectiveAutoDuration = this.config.skipAuto ? 0 : this.config.autoDuration;

    this.phase = 'countdown';
    this.remainingTime = COUNTDOWN_SECONDS;

    for (const station of StationNameList) {
      const state = this.stationStates.get(station)!;
      // Joined stations keep the robot recorded at join; the rest snapshot
      // whatever is on the radio.
      if (!state.joined) {
        state.teamNumber = this.teamResolver(station);
        state.robot = this.robotResolver(station);
      }
      state.enabled = false;
      // An e-stop stays latched into the match: the robot sits it out until
      // staff clear it and the team enables it.
      if (!state.eStop) state.disabledBy = null;
      // Keep pre-armed A-Stops for participating stations — teams that know
      // their auto won't run can A-Stop during match setup.
      if (!state.joined) state.aStop = false;
      state.mode = joinedStations.includes(station) ? (effectiveAutoDuration > 0 ? 'auto' : 'teleOp') : 'teleOp';
    }

    this.lastTickTime = Date.now();
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);

    console.log(
      `Match ${this.matchNumber} started with stations: ${joinedStations.join(', ')} ` +
        `(red: ${redStations.join(',')}, blue: ${blueStations.join(',')})`,
    );
    this.broadcast();
  }

  /** Abort the countdown and return to the created (pre-match) phase.
   *  `cancelledBy` is the station whose team backed out; null when the match
   *  page cancelled it. Starts a restart cooldown either way. */
  abortCountdown(cancelledBy: StationName | null = null) {
    if (this.phase !== 'countdown') {
      appRefuse(`Cannot abort countdown in phase ${this.phase}`);
      return;
    }
    this.restartCooldown = { until: Date.now() + RESTART_COOLDOWN_MS, cancelledBy };
    this.phase = 'created';
    this.remainingTime = 0;
    // This match never happened — a re-start gets a fresh id
    this.matchId = null;
    this.shareToken = null;
    this.stopTick();
    // Keep stations joined and ready so the operator can re-start immediately
    for (const state of this.stationStates.values()) {
      if (state.joined) {
        state.enabled = false;
        state.mode = 'teleOp';
      }
    }
    this.sendPacketsToAll();
    console.log(`Match ${this.matchNumber} countdown aborted — back to setup`);
    this.broadcast();
  }

  /** Cancel Match: end a running or paused match early. Only the robots in
   *  the match are affected — they're disabled and the match goes to
   *  post-match (auto-clearing as usual); a robot free-driving outside the
   *  match never had FMS control, so it keeps driving. */
  stopMatch() {
    if (!this.isMatchActive()) return;
    this.cancelResumeCountdown();
    this.disableAll();
    this.endReason = 'stopped';
    this.phase = 'postMatch';
    this.remainingTime = 0;
    this.stopTick();
    this.schedulePostMatchAutoClear();
    this.sendPacketsToAll();
    console.log(`Match ${this.matchNumber} cancelled`);
    this.broadcast();
  }

  pauseMatch() {
    // Pausing during a resume countdown cancels the resume instead — the
    // robots are still disabled, so this just puts the field back on hold.
    if (this.phase === 'paused' && this.resumeAt !== null) {
      this.cancelResumeCountdown();
      console.log(`Match ${this.matchNumber} resume cancelled — still paused`);
      this.broadcast();
      return;
    }
    if (this.phase !== 'auto' && this.phase !== 'teleop' && this.phase !== 'endgame') {
      appRefuse(`Cannot pause match in phase ${this.phase}`);
      return;
    }
    this.prePausePhase = this.phase;
    this.phase = 'paused';
    this.stopTick();
    this.disableAll();
    this.sendPacketsToAll();
    console.log(`Match ${this.matchNumber} paused (was in ${this.prePausePhase})`);
    this.broadcast();
  }

  /**
   * Begin resuming: robots stay disabled for a 3-second "3… 2… 1…" countdown
   * so drive teams get warning before their robot comes back alive, matching
   * the pre-start countdown. The clip's final tone lands exactly when
   * `completeResume()` re-enables. Pausing again during the countdown cancels
   * it; a stop/abandon/e-stop cancels it implicitly.
   */
  resumeMatch() {
    if (this.phase !== 'paused') {
      appRefuse('Cannot resume: match is not paused');
      return;
    }
    if (this.resumeAt !== null) return; // already counting down

    this.resumeAt = Date.now() + RESUME_COUNTDOWN_SECONDS * 1000;
    this.resumeTimer = setTimeout(() => this.completeResume(), RESUME_COUNTDOWN_SECONDS * 1000);
    console.log(`Match ${this.matchNumber} resuming in ${RESUME_COUNTDOWN_SECONDS}s`);
    // The 200ms joined-heartbeat keeps streaming disable packets while the
    // tick is stopped, so the field stays actively held during the countdown.
    this.broadcast();
  }

  /** Drop a pending resume, leaving the match paused. */
  private cancelResumeCountdown() {
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    this.resumeAt = null;
  }

  /** Countdown finished — actually re-enable and restart the match clock. */
  private completeResume() {
    this.cancelResumeCountdown();
    if (this.phase !== 'paused') return; // stopped/abandoned mid-countdown

    this.phase = this.prePausePhase ?? 'teleop';
    this.prePausePhase = null;
    this.enableParticipating(this.phase === 'auto' ? 'auto' : 'teleOp');
    this.sendPacketsToAll();
    this.lastTickTime = Date.now();
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    console.log(`Match ${this.matchNumber} resumed (phase: ${this.phase})`);
    this.broadcast();
  }

  /** The field E-Stop: latch a stop on every robot on the field — in a match
   *  or free-driving — until staff clear it. Separate from the match: a
   *  running match ends (reason `estop`), but ending, clearing or creating a
   *  match leaves the latch on, and no match can start until it's cleared.
   *  Out of a match, index.ts takes each station's DS under field control
   *  and disables it (keyed off isEStopped). */
  fieldEStop() {
    if (this.fieldEStopSince === null) {
      this.fieldEStopSince = Date.now();
      console.log('Field E-Stop latched — every robot stopped');
    }
    this.cancelResumeCountdown();
    this.disableAll();
    if (this.isMatchActive()) {
      this.endReason = 'estop';
      this.prePausePhase = null;
      this.phase = 'postMatch';
      this.remainingTime = 0;
      this.stopTick();
      this.schedulePostMatchAutoClear();
      console.log(`Match ${this.matchNumber} ended by the field E-Stop`);
    }
    // Disable packets to every station whose DS address is known, not just
    // joined ones; the hold loop in index.ts keeps them coming.
    for (const station of StationNameList) {
      if (this.dsConnections.has(station)) this.sendDSPacket(station);
    }
    this.broadcast();
  }

  /** Release the field E-Stop latch. Robots e-stopped on their own stay
   *  stopped until their own e-stop is cleared. */
  clearFieldEStop() {
    if (this.fieldEStopSince === null) return;
    const waiting = StationNameList.filter(s => this.stopWaits.has(s) && !this.stationStates.get(s)!.eStop);
    if (waiting.length > 0) {
      appRefuse(`Field E-Stop not cleared: waiting for the Driver Station of ${waiting.join(', ')} to stop its robot`);
      return;
    }
    this.liftingEStops(() => (this.fieldEStopSince = null));
    console.log('Field E-Stop cleared');
    this.broadcast();
  }

  /**
   * Take up the stops a previous run left, and save every change from here on.
   * A restart has to lift none of them: a stop lost here hands a DS still set
   * to Enabled its robot back with no Clear pressed. A restored stop is treated
   * as a fresh press: index.ts has the cut back in place, the wait on the DS
   * starts over, and the hold loop takes each DS under field control as it
   * reconnects, since outOfMatchHoldReason goes by isEStopped.
   */
  trackStops(saved: SavedStops | null, save: (stops: SavedStops) => void) {
    if (saved) {
      this.fieldEStopSince = saved.fieldEStopSince;
      for (const station of StationNameList) {
        const stops = saved.stations[station];
        if (!stops) continue;
        const state = this.stationStates.get(station)!;
        if (stops.eStopBy) {
          state.eStop = true;
          state.eStopBy = stops.eStopBy;
        }
        if (stops.teamStopped) state.teamStopped = true;
      }
      const names = StationNameList.filter(s => saved.stations[s]);
      if (saved.fieldEStopSince !== null || names.length > 0) {
        this.dsSilenceCountsFrom = Date.now() + RESTORED_STOP_QUIET_MS - DS_CONTROL_QUIET_MS;
        appWarn(
          `Stops restored from before the restart: ${saved.fieldEStopSince !== null ? 'the field E-Stop' : ''}` +
            `${saved.fieldEStopSince !== null && names.length ? ', ' : ''}${names.join(', ')}`,
        );
      }
    }
    this.savedStopsJson = JSON.stringify(this.currentStops());
    this.saveStops = save;
    this.broadcast();
  }

  private currentStops(): SavedStops {
    const stations: SavedStops['stations'] = {};
    for (const station of StationNameList) {
      const state = this.stationStates.get(station)!;
      if (!state.eStop && !state.teamStopped) continue;
      stations[station] = {
        ...(state.eStop ? { eStopBy: state.eStopBy ?? 'staff' } : {}),
        ...(state.teamStopped ? { teamStopped: true } : {}),
      };
    }
    return { fieldEStopSince: this.fieldEStopSince, stations };
  }

  /** Every stop reaches disk here: everything that changes one broadcasts. */
  private saveStopsIfChanged() {
    if (!this.saveStops) return;
    const stops = this.currentStops();
    const json = JSON.stringify(stops);
    if (json === this.savedStopsJson) return;
    this.savedStopsJson = json;
    this.saveStops(stops);
  }

  isFieldEStopped(): boolean {
    return this.fieldEStopSince !== null;
  }

  /** Stop (or release) a robot that is NOT in a match, from the team's page.
   *  The field then cuts its Driver Station's control traffic (index.ts,
   *  stopCut). A joined station is left to match control: its console
   *  has Disable. */
  teamStop(station: StationName, stop: boolean) {
    const state = this.stationStates.get(station)!;
    if (state.joined) {
      appRefuse(`Ignoring team ${stop ? 'Stop' : 'Resume'} for ${station}: it is in a match`);
      return;
    }
    if ((state.teamStopped ?? false) === stop) return;
    state.teamStopped = stop;
    console.log(`${stop ? 'Stopped' : 'Released'} from the team page: ${station}`);
    this.broadcast();
  }

  /** E-stop one robot. Its alliance partners and every other robot are
   *  untouched. `by` is shown to the team so they know where it came from;
   *  a second e-stop keeps the first one's source. */
  stationEStop(station: StationName, by: EStopSource) {
    const state = this.stationStates.get(station)!;
    if (!state.eStop) state.eStopBy = by;
    state.eStop = true;
    state.enabled = false;
    console.log(`E-Stop: ${station} (${by})`);
    this.sendDSPacket(station);
    this.broadcast();
  }

  /** True when an A-Stop request is currently meaningful: any time before or
   *  during the autonomous period (including match setup and a pause taken
   *  during auto). */
  private canAStop(): boolean {
    return (
      this.phase === 'created' ||
      this.phase === 'countdown' ||
      this.phase === 'auto' ||
      (this.phase === 'paused' && this.prePausePhase === 'auto')
    );
  }

  /** A-Stop: stop the robot for the remainder of the autonomous period.
   *  Can be armed as early as match setup (for teams that know their auto
   *  won't run). Automatically released when teleop starts. Like e-stop,
   *  this is a backend-only state — the DS just sees disable packets. */
  stationAStop(station: StationName) {
    if (!this.canAStop()) {
      appRefuse(`A-Stop ignored for ${station} in phase ${this.phase} — only available before/during auto`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (!state.joined) {
      appRefuse(`A-Stop ignored for ${station} — station has not joined the match`);
      return;
    }
    if (state.aStop) return;
    state.aStop = true;
    state.enabled = false;
    console.log(`A-Stop: ${station}`);
    this.sendDSPacket(station);
    this.broadcast();
  }

  /** Cancel a pre-armed A-Stop. Only allowed during match setup — once the
   *  countdown begins, A-Stop latches for the rest of auto (official FMS
   *  behavior). */
  stationClearAStop(station: StationName) {
    if (this.phase !== 'created') {
      appRefuse(`Cannot cancel A-Stop for ${station} in phase ${this.phase} — latched once the match starts`);
      return;
    }
    const state = this.stationStates.get(station)!;
    if (!state.aStop) return;
    state.aStop = false;
    console.log(`A-Stop cancelled: ${station}`);
    this.broadcast();
  }

  stationDisable(station: StationName, source: 'admin' | 'self' = 'admin') {
    const state = this.stationStates.get(station)!;
    // 2026-09-27: staff clicked Enable on a robot whose laptop was off the
    // Wi-Fi, nothing visibly happened, and the second click a second later
    // landed on the button that had meanwhile turned into Disable — an
    // admin disable nobody meant, which then held the robot down when its
    // laptop came back. A Disable this close behind an admin Enable is that
    // double click, not a decision; a real one can be repeated.
    const enabledAgo = Date.now() - (this.lastAdminEnable.get(station) ?? -Infinity);
    if (source === 'admin' && enabledAgo < ADMIN_DISABLE_DEBOUNCE_MS) {
      appRefuse(`Ignoring Disable for ${station}: enabled from the admin console ${enabledAgo} ms ago (double click?)`);
      return;
    }
    const wasEnabled = state.enabled;
    state.enabled = false;
    state.disabledBy = source;
    console.log(`Disabled: ${station} (by ${source})`);
    this.sendDSPacket(station);
    this.broadcast();
    // The team's own Disable is a hand-off in a `ds` relay — same as the
    // DS Enter key, just from the station console.
    if (wasEnabled && source === 'self') this.relayHandoffFromDisable(station);
  }

  /** Re-enable a station stopped mid-match — the recovery path for a team
   *  that accidentally disabled (DS Enter key or console button), or whose
   *  e-stop was just cleared by staff. Only meaningful in the phases where
   *  robots run; every other phase disables everyone by design. Teams cannot
   *  override a staff disable; the admin console can override anything. */
  undisable(station: StationName, byAdmin = false, via: 'console' | 'dsReturn' = 'console') {
    const state = this.stationStates.get(station)!;
    const blocked = this.enableBlocked?.(station);
    if (blocked) {
      appRefuse(`Cannot enable ${station}: ${blocked}`);
      return;
    }
    if (this.phase !== 'auto' && this.phase !== 'teleop' && this.phase !== 'endgame') {
      appRefuse(`Cannot re-enable ${station} in phase ${this.phase} — robots only run during auto/teleop/endgame`);
      return;
    }
    if (!state.joined) {
      appRefuse(`Cannot re-enable ${station}: station has not joined the match`);
      return;
    }
    if (this.isEStopped(station) || state.aStop) {
      appRefuse(`Cannot re-enable ${station}: ${this.eStopLabel(station) ?? 'a-stop'} is latched`);
      return;
    }
    if (state.disabledBy === 'admin' && !byAdmin) {
      appRefuse(`Cannot re-enable ${station}: disabled by field staff — clear it from the admin console`);
      return;
    }
    // A robot whose clock has stopped stays stopped — even for the admin
    // console, which would otherwise put a finished robot back on the course.
    if (this.allianceFinished(state.alliance)) {
      appRefuse(`Cannot re-enable ${station}: ${state.alliance} has finished its run`);
      return;
    }
    if (isFmsHandoff(this.config) && state.alliance && this.relayRunner(state.alliance) !== station) {
      appRefuse(`Cannot re-enable ${station}: it is not ${state.alliance}'s turn in the relay`);
      return;
    }
    if (state.enabled) return;
    // Re-stamp the mode: a robot stopped during auto still carries mode
    // 'auto', and re-enabling it in teleop with that mode would re-run its
    // auto routine on the open field.
    state.mode = this.phase === 'auto' ? 'auto' : 'teleOp';
    state.enabled = true;
    state.disabledBy = null;
    this.markFmsEnabled(station);
    if (byAdmin) this.lastAdminEnable.set(station, Date.now());
    const how = via === 'dsReturn' ? 'DS back after dropping off the field' : byAdmin ? 'admin' : 'self';
    console.log(`Re-enabled: ${station} (${how})`);
    this.sendDSPacket(station);
    this.broadcast();
  }

  /** Called when a DS reports disable, e-stop, or a-stop in its UDP heartbeat.
   *  The team always has the right to disable/e-stop their robot. A-stop
   *  reports are only honored before/during auto — a DS that keeps asserting
   *  the bit into teleop cannot keep the station down. */
  private markFmsEnabled(station: StationName) {
    this.lastFmsEnable.set(station, Date.now());
    this.dsEnabledSeen.set(station, false);
    this.commsLossLogged.delete(station);
  }

  dsReportedStatus(
    station: StationName,
    dsEnabled: boolean,
    dsEStop: boolean,
    dsAStop: boolean,
    rawStatus?: number,
    robotComms?: boolean,
  ) {
    const state = this.stationStates.get(station);
    if (!state) return;
    const ip = this.dsConnections.get(station)?.ip;
    const protocol = ip ? this.endpointFor(ip).protocol : 'legacy';
    if (dsEnabled) this.dsEnabledSeen.set(station, true);
    // Diagnostic: the first status after each FMS enable, with the raw byte,
    // so a DS generation's enable semantics can be read off the journal.
    const enabledAt = this.lastFmsEnable.get(station);
    if (enabledAt !== undefined && state.enabled && this.dsStatusLoggedFor.get(station) !== enabledAt) {
      this.dsStatusLoggedFor.set(station, enabledAt);
      const raw = rawStatus === undefined ? '?' : `0x${rawStatus.toString(16).padStart(2, '0')}`;
      console.log(
        `DS status after FMS enable: ${station} (${protocol}) raw=${raw} enabled=${dsEnabled} ` +
          `${Math.round(Date.now() - enabledAt)}ms after enable`,
      );
    }
    // Stamp FMS attachment (UDP heartbeats only flow in FMS mode); broadcast
    // the flip so ready gates update promptly when a DS attaches.
    const wasAttached = this.isDsAttached(station);
    this.lastDsHeartbeat.set(station, Date.now());
    const recent = this.recentDsHeartbeats.get(station) ?? [];
    recent.push(Date.now());
    if (recent.length > 16) recent.shift();
    this.recentDsHeartbeats.set(station, recent);
    if (!wasAttached) {
      const ip = this.dsConnections.get(station)?.ip;
      console.log(`DS attached to FMS: ${station}${ip ? ` (${ip}, ${this.endpointFor(ip).protocol})` : ''}`);
      // A DS that reported "disabled" and then went quiet for 5 s+ was
      // reacting to losing the field, not to the driver pressing Disable —
      // a driver's disable keeps the DS talking. Bring it straight back
      // (2026-09-27: both blue laptops dropped off Wi-Fi for 33 s mid-match
      // and came back latched off). markFmsEnabled's grace window keeps the
      // returning DS's first "disabled" reports from undoing this. Staff and
      // relay disables, e-stops and a-stops are untouched: undisable refuses
      // those and logs why.
      if (state.disabledBy === 'ds' && robotsEnabledPhase(this.phase)) this.undisable(station, false, 'dsReturn');
      this.broadcast();
    }
    let changed = false;
    let handedOff = false;
    if (dsEStop && !state.eStop) {
      state.eStop = true;
      state.eStopBy = 'ds';
      state.enabled = false;
      console.log(`DS e-stop reported: ${station}${ip ? ` by ${ip}` : ''}`);
      changed = true;
    } else if (dsAStop && !state.aStop && state.joined && this.canAStop()) {
      state.aStop = true;
      state.enabled = false;
      console.log(`DS a-stop reported: ${station}`);
      changed = true;
    } else if (!dsEnabled && state.enabled) {
      // Grace window: right after the FMS enables a station, the DS's 2 Hz
      // status can still carry the pre-enable "disabled" state — honoring it
      // would instantly undo the enable (and make undisable silently fail).
      // For the 2027 DS additionally require a real enabled→disabled
      // transition (see dsEnabledSeen); E-stop/A-stop above are unaffected.
      const transition = protocol === 'legacy' || this.dsEnabledSeen.get(station) === true;
      // Re-read: the re-attach above may just have re-enabled this station.
      const lastEnable = this.lastFmsEnable.get(station);
      if (transition && (lastEnable === undefined || Date.now() - lastEnable > FMS_ENABLE_GRACE_MS)) {
        if (robotComms === false) {
          // "Disabled" with no robot link is the DS reacting to a comms
          // drop, not the driver pressing Disable. Keep the station enabled
          // so the DS re-enables on its own when the link returns — the
          // official FMS does the same. (2026-09-13: three legacy DSes were
          // latched off in the same second by a network blip on the host.)
          if (!this.commsLossLogged.has(station)) {
            this.commsLossLogged.add(station);
            const raw = rawStatus === undefined ? '?' : `0x${rawStatus.toString(16).padStart(2, '0')}`;
            console.log(
              `DS lost robot comms: ${station} (raw=${raw}) — keeping the field enable, not a driver disable`,
            );
          }
        } else {
          state.enabled = false;
          state.disabledBy = 'ds';
          const raw = rawStatus === undefined ? '?' : `0x${rawStatus.toString(16).padStart(2, '0')}`;
          console.log(`DS disable reported: ${station} (raw=${raw})`);
          changed = true;
          handedOff = true;
        }
      }
    }
    if (changed) {
      // No packet sent here: the DS already stopped itself before reporting,
      // and the periodic tick/heartbeat transmits the latched state anyway.
      this.broadcast();
    }
    if (handedOff) this.relayHandoffFromDisable(station);
  }

  /** Clear one station's own e-stop, or with no station every e-stop on the
   *  field, the field E-Stop latch included. Clearing one station leaves the
   *  field latch alone. */
  clearEStop(station?: StationName) {
    const lifted = station ? (this.fieldEStopSince === null ? [station] : []) : StationNameList;
    const waiting = lifted.filter(s => this.stopWaits.has(s));
    if (waiting.length > 0) {
      appRefuse(`E-Stop not cleared: waiting for the Driver Station of ${waiting.join(', ')} to stop its robot`);
      return;
    }
    this.liftingEStops(() => {
      if (station) {
        releaseEStop(this.stationStates.get(station)!);
        console.log(`E-Stop cleared: ${station}`);
      } else {
        for (const s of StationNameList) releaseEStop(this.stationStates.get(s)!);
        this.fieldEStopSince = null;
        console.log('All E-Stops cleared (field E-Stop included)');
      }
    });
    this.broadcast();
  }

  // ── An e-stop out of a match ─────────────────────────────────────
  // The field only takes a DS in local control at its next TCP handshake,
  // seconds away, while the disabled packets the hold loop sends it may or may
  // not be obeyed. So from the press until the DS is seen to stop, index.ts
  // cuts its control traffic, which stops the robot in about 100 ms, and the
  // e-stop can't be cleared: a DS still set to Enabled would put the robot
  // straight back on. Once the DS has stopped, the cut lifts and everything
  // stays connected.

  /** The packet capture saw this station's DS send its robot a control packet,
   *  commanding it enabled or not (null when the layout can't be read). */
  noteDsControl(station: StationName, enabled: boolean | null) {
    this.lastDsControl.set(station, { at: Date.now(), enabled });
    if (enabled === true && this.outOfMatchStops.has(station) && !this.stopWaits.has(station)) {
      console.log(`${station}: its Driver Station is commanding Enabled during an e-stop`);
      this.stopWaits.add(station);
      this.broadcast();
    } else if (enabled === false && this.stopWaits.has(station)) {
      this.broadcast();
    }
  }

  /** Why this station's DS counts as stopped; null while it doesn't. */
  private dsStopped(station: StationName, since: number, now: number): string | null {
    const last = this.lastDsControl.get(station);
    if (last?.enabled === false && last.at >= since - STOP_SEEN_SLACK_MS) return 'its Driver Station shows Disabled';
    if (last?.enabled !== true && this.isDsAttached(station)) return 'its Driver Station is under field control';
    const quietSince = Math.max(since, last?.at ?? 0, this.dsSilenceCountsFrom);
    if (now - quietSince >= DS_CONTROL_QUIET_MS) return 'no Driver Station is commanding it';
    return null;
  }

  /** Bring the stations waiting on their DS up to date. True if any changed. */
  private reviewStopWaits(): boolean {
    const now = Date.now();
    let changed = false;
    for (const station of StationNameList) {
      if (this.stationStates.get(station)!.joined || !this.isEStopped(station)) {
        this.outOfMatchStops.delete(station);
        changed = this.stopWaits.delete(station) || changed;
        continue;
      }
      let since = this.outOfMatchStops.get(station);
      if (since === undefined) {
        since = now;
        this.outOfMatchStops.set(station, since);
        // An empty slot has no robot to hold. If a DS shows up commanding
        // Enabled anyway, noteDsControl starts the wait.
        if (this.teamResolver(station) !== null) {
          this.stopWaits.add(station);
          changed = true;
        }
      }
      if (!this.stopWaits.has(station)) continue;
      const why = this.dsStopped(station, since, now);
      if (why === null) continue;
      this.stopWaits.delete(station);
      changed = true;
      console.log(`${station}: e-stop: ${why}, ${now - since} ms after the stop`);
    }
    if (this.stopWaits.size > 0 && !this.stopWaitTimer) {
      this.stopWaitTimer = setInterval(() => {
        if (this.reviewStopWaits()) this.broadcast();
      }, STOP_WAIT_POLL_MS);
      this.stopWaitTimer.unref?.();
    } else if (this.stopWaits.size === 0 && this.stopWaitTimer) {
      clearInterval(this.stopWaitTimer);
      this.stopWaitTimer = null;
    }
    return changed;
  }

  // ── A robot still enabled through an e-stop ──────────────────────
  // A DS reaching its robot some other way (tethered, or the robot's own Wi-Fi)
  // never crosses the field, so nothing here can stop it. The robot's status
  // bit can still reach the field, so say so when it does. Only a report from
  // after the grace period counts: one from before says nothing about the stop.
  // A robot that isn't reporting to the field can't trip this at all.

  /** A robot, or its DS, reported the robot enabled. */
  noteRobotEnabled(station: StationName) {
    this.robotEnabledAt.set(station, Date.now());
    if (this.isEStopped(station) && !this.enabledThroughStops.has(station)) this.reviewRobotsThroughStops();
  }

  /** Call every second or so: a robot going quiet sends nothing to react to. */
  reviewRobotsThroughStops() {
    if (this.reviewEnabledThroughStops()) this.broadcast();
  }

  /** Bring the warnings up to date. True if any changed. */
  private reviewEnabledThroughStops(): boolean {
    const now = Date.now();
    let changed = false;
    for (const station of StationNameList) {
      if (!this.isEStopped(station)) {
        this.eStopSince.delete(station);
        changed = this.enabledThroughStops.delete(station) || changed;
        continue;
      }
      let since = this.eStopSince.get(station);
      if (since === undefined) {
        since = now;
        this.eStopSince.set(station, since);
      }
      const heardAt = this.robotEnabledAt.get(station) ?? 0;
      const enabled = heardAt >= since + STOP_ENABLED_GRACE_MS && now - heardAt <= ROBOT_ENABLED_FRESH_MS;
      if (enabled === this.enabledThroughStops.has(station)) continue;
      changed = true;
      if (enabled) {
        this.enabledThroughStops.add(station);
        appWarn(`${station}: robot still says it's enabled ${heardAt - since} ms after the e-stop`);
      } else {
        this.enabledThroughStops.delete(station);
        console.log(`${station}: robot no longer says it's enabled through the e-stop`);
      }
    }
    return changed;
  }

  // ── Coming out of an e-stop ──────────────────────────────────────
  //
  // A robot that comes out of an e-stop starts disabled, and runs again only
  // after someone presses Enable: on the team page in a match, on the Driver
  // Station out of one, where the DS the field held goes back to local control
  // still disabled. Nothing may bring it back by itself.

  /** Run a change that may lift e-stops; every station it lifts comes out
   *  of its e-stop disabled (cameOutOfEStop). */
  private liftingEStops(change: () => void) {
    const before = StationNameList.filter(s => this.isEStopped(s));
    change();
    for (const s of before) if (!this.isEStopped(s)) this.cameOutOfEStop(s);
  }

  private cameOutOfEStop(station: StationName) {
    const state = this.stationStates.get(station)!;
    // In a match, the next phase change (teleop, a resume) would enable it
    // with everyone else; this disable is one only Enable lifts.
    if (state.joined && this.isMatchActive()) {
      state.enabled = false;
      state.disabledBy = 'estop';
    }
  }

  /** Whether this station is e-stopped: its own e-stop or the field E-Stop.
   *  Cheap — safe to call from the hold resolvers that getState() itself
   *  consults. */
  isEStopped(station: StationName): boolean {
    return this.fieldEStopSince !== null || this.stationStates.get(station)!.eStop;
  }

  /** For log lines: which e-stop holds this station, or null. */
  private eStopLabel(station: StationName): string | null {
    if (this.fieldEStopSince !== null) return 'the field E-Stop';
    return this.stationStates.get(station)!.eStop ? 'e-stop' : null;
  }

  isMatchActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'created' && this.phase !== 'postMatch';
  }

  /** Runs just before a station joins a match, so the radio manager can keep
   *  its robot (withdraw a release waiting for it) before the roster resolves
   *  who joined. */
  private stationJoinHook?: (station: StationName) => void;
  setStationJoinHook(fn: (station: StationName) => void) {
    this.stationJoinHook = fn;
  }

  addStateListener(fn: (state: MatchState) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const idx = this.listeners.indexOf(fn);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  getState(): MatchState {
    const stationStates: Partial<Record<StationName, StationControlState>> = {};
    for (const station of StationNameList) {
      const blockedReason = this.enableBlocked?.(station) ?? undefined;
      // Only meaningful while not joined: joining a match hands the robot to
      // match control, where the admin out-of-match switch has no say.
      const heldReason = this.stationStates.get(station)!.joined
        ? undefined
        : (this.outOfMatchHold?.(station) ?? undefined);
      const connectedAt = this.connectedAtResolver?.(station) ?? undefined;
      const state = {
        ...this.stationStates.get(station)!,
        eStop: this.isEStopped(station),
        dsAttached: this.isDsAttached(station),
        ...(this.stopWaits.has(station) ? { stopWaiting: true } : {}),
        ...(this.enabledThroughStops.has(station) ? { enabledThroughStop: true } : {}),
        ...(blockedReason ? { blockedReason } : {}),
        ...(heldReason && heldReason !== blockedReason ? { heldReason } : {}),
        ...(connectedAt !== undefined ? { connectedAt } : {}),
        // Kept after the disable so clients can show "last drove at"
        lastEnabledAt: this.lastFmsEnable.get(station),
      };
      // Outside a running match, unjoined stations show whoever is on the
      // radio right now — postMatch included, so a robot that connects after
      // the buzzer shows up straight away rather than at the auto-clear. A
      // joined station keeps the robot recorded when it joined, and during a
      // match everyone keeps the start snapshot.
      if (!this.isMatchActive() && !state.joined) {
        state.teamNumber = this.teamResolver(station);
        state.robot = this.robotResolver(station);
      }
      stationStates[station] = state;
    }

    const awaitingAutoWinner =
      this.phase === 'autoPause' && this.config?.autoWinner === 'pause' && !this.autoWinnerAlliance;

    const staffStates = {} as Record<StaffRole, StaffRoleState>;
    for (const role of StaffRoleList) {
      const s = this.staffReady.get(role)!;
      staffStates[role] = { ready: s.ready, ignored: s.ignored, connected: this.isStaffConnected(role) };
    }

    // The game's rule state — computed from the game phase, which survives
    // pauses (a paused match stays in its pre-pause sub-period). A challenge
    // run has no periods: both goals stay active, and asking the game for a
    // sub-period would give a nonsense answer, since its boundaries are
    // measured back from a teleop this run doesn't have.
    const effectivePhase = this.phase === 'paused' ? (this.prePausePhase ?? undefined) : this.phase;
    const rules = this.config && !isChallengeConfig(this.config) ? this.rules() : null;
    const subPeriod = rules ? rules.subPeriod(effectivePhase, this.remainingTime) : null;
    const inactiveGoalAlliance = rules
      ? rules.inactiveGoal(effectivePhase, this.remainingTime, this.autoWinnerAlliance)
      : null;

    return {
      type: 'matchState',
      // Kept after the match ends (postMatch/idle) so late consumers can still link to it
      matchId: this.matchId ?? undefined,
      shareToken: this.shareToken ?? undefined,
      matchNumber: this.matchNumber || undefined,
      subPeriod,
      inactiveGoalAlliance,
      phase: this.phase,
      remainingTime: Math.max(0, this.remainingTime),
      totalMatchTime: this.totalMatchTime,
      // Always expose config so clients can show/edit pending timing
      config: this.config ?? this.pendingConfig,
      stationStates,
      connectedStations: Object.fromEntries(
        [...this.dsConnections].map(([station, conn]) => [station, { ...conn, ...this.endpointFor(conn.ip) }]),
      ),
      endReason: this.phase === 'postMatch' ? this.endReason : undefined,
      fieldEStop: this.fieldEStopSince !== null ? { since: this.fieldEStopSince } : undefined,
      portToSlot: this.portToSlot.size > 0 ? Object.fromEntries(this.portToSlot) : undefined,
      autoWinnerAlliance: this.autoWinnerAlliance,
      awaitingAutoWinner: awaitingAutoWinner || undefined,
      pausedFrom: this.phase === 'paused' ? (this.prePausePhase ?? undefined) : undefined,
      resumeAt: this.resumeAt ?? undefined,
      restartCooldown:
        this.restartCooldown && Date.now() < this.restartCooldown.until ? this.restartCooldown : undefined,
      setupExpiresAt: this.setupExpiresAt ?? undefined,
      readyRequested: this.readyRequested,
      staffStates,
      challenge: isChallengeConfig(this.config ?? this.pendingConfig)
        ? { red: { ...this.challengeTally.red }, blue: { ...this.challengeTally.blue } }
        : undefined,
      runElapsed: this.runElapsed(),
    };
  }

  // ── Private ───────────────────────────────────────────────────────

  private getJoinedCount(): number {
    let count = 0;
    for (const state of this.stationStates.values()) {
      if (state.joined) count++;
    }
    return count;
  }

  /** End match because all stations left. */
  private endMatchEmpty() {
    this.cancelResumeCountdown();
    this.disableAll();
    this.endReason = 'abandoned';
    this.phase = 'postMatch';
    this.remainingTime = 0;
    this.stopTick();
    this.schedulePostMatchAutoClear();
    this.sendPacketsToAll();
    console.log(`Match ${this.matchNumber} ended — all stations left`);
    this.broadcast();
  }

  private tick() {
    const now = Date.now();
    const elapsed = (now - this.lastTickTime) / 1000;
    this.lastTickTime = now;

    this.remainingTime -= elapsed;
    this.totalMatchTime += elapsed;

    this.transition();
    this.sendPacketsToAll();
    this.broadcast();
  }

  private transition() {
    if (!this.config) return;

    // Handle postMatch counting period (balls in flight)
    if (this.phase === 'postMatch') {
      if (this.remainingTime <= 0) {
        this.remainingTime = 0;
        this.stopTick();
        // Release stations so teams regain DS control
        for (const state of this.stationStates.values()) {
          state.joined = false;
          state.ready = false;
          state.alliance = null;
          state.matchSlot = null;
        }
        this.broadcast();
        console.log('Post-match counting period complete — stations released');
      }
      return;
    }

    if (this.remainingTime > 0) {
      // Check for endgame transition (within teleop)
      if (this.phase === 'teleop' && this.remainingTime <= this.config.endgameDuration) {
        this.phase = 'endgame';
        console.log('Endgame started');
      }
      return;
    }

    // Phase expired — move to next
    switch (this.phase) {
      case 'countdown':
        if (this.config.skipAuto || this.config.autoDuration <= 0) {
          // Skip auto — go straight to teleop
          this.phase = 'teleop';
          this.remainingTime = this.config.teleopDuration;
          this.runStartedAt = this.totalMatchTime;
          this.enableParticipating('teleOp');
          this.sendPacketsToAll();
          console.log('Teleop period started (auto skipped)');
        } else {
          this.phase = 'auto';
          this.remainingTime = this.config.autoDuration;
          this.runStartedAt = this.totalMatchTime;
          this.enableParticipating('auto');
          this.sendPacketsToAll();
          console.log('Autonomous period started');
        }
        break;

      case 'auto':
        if (this.config.pauseDuration > 0 || this.config.autoWinner === 'pause') {
          // Enter pause — auto winner computed at end of pause so late-arriving
          // auto-period balls are included in the winner calculation.
          this.phase = 'autoPause';
          this.remainingTime = this.config.pauseDuration;
          this.disableAll();
          this.sendPacketsToAll();

          // If awaiting manual winner selection, freeze the countdown
          if (this.config.autoWinner === 'pause' && !this.autoWinnerAlliance) {
            this.stopTick();
            console.log('Auto pause — awaiting manual winner selection (countdown frozen)');
          } else {
            console.log('Auto-to-teleop pause');
          }
        } else {
          // Skip pause — compute auto winner now and go straight to teleop
          this.computeAutoWinner();
          this.phase = 'teleop';
          this.remainingTime = this.config.teleopDuration;
          this.enableParticipating('teleOp');
          this.sendPacketsToAll();
          console.log('Teleop period started (pause skipped)');
        }
        break;

      case 'autoPause':
        // Compute auto winner at end of pause — all auto-period balls are now counted.
        // For 'pause' mode this is a no-op (winner was set manually during pause).
        this.computeAutoWinner();
        this.phase = 'teleop';
        this.remainingTime = this.config.teleopDuration;
        this.enableParticipating('teleOp');
        this.sendPacketsToAll();
        console.log('Teleop period started');
        break;

      case 'teleop':
      case 'endgame':
        this.endReason = 'normal';
        this.phase = 'postMatch';
        this.remainingTime = POST_MATCH_COUNT_SECONDS;
        this.disableAll();
        this.schedulePostMatchAutoClear();
        // Keep tick running for the counting period
        console.log(`Match complete — ${POST_MATCH_COUNT_SECONDS}s counting period`);
        break;
    }
  }

  /** Determine which alliance won the autonomous period. */
  private computeAutoWinner() {
    if (!this.config) return;
    // A game with no auto winner has nothing to decide.
    if (!hasAutoWinner(gameOf(this.config))) return;
    const mode = this.config.autoWinner ?? 'scores';

    if (mode === 'red') {
      this.autoWinnerAlliance = 'red';
      console.log('Auto winner: RED (manual override)');
    } else if (mode === 'blue') {
      this.autoWinnerAlliance = 'blue';
      console.log('Auto winner: BLUE (manual override)');
    } else if (mode === 'pause') {
      // Don't compute — will be set manually by the match controller
      console.log('Auto winner: awaiting manual selection');
    } else {
      // 'scores' mode — use scoring engine
      if (this.autoScoreResolver) {
        try {
          const scores = this.autoScoreResolver();
          // The game decides: the higher score, a tie at random unless a
          // plugin says otherwise.
          this.autoWinnerAlliance = this.rules().autoWinner(scores) ?? (Math.random() < 0.5 ? 'red' : 'blue');
          const tieNote = scores.red === scores.blue ? ', random tiebreak' : '';
          console.log(
            `Auto winner: ${this.autoWinnerAlliance} (scores: red=${scores.red}, blue=${scores.blue}${tieNote})`,
          );
        } catch (err) {
          appError(`Auto score resolver failed: ${err}`);
          this.autoWinnerAlliance = Math.random() < 0.5 ? 'red' : 'blue';
        }
      } else {
        this.autoWinnerAlliance = Math.random() < 0.5 ? 'red' : 'blue';
        console.log(`Auto winner: ${this.autoWinnerAlliance} (random — no score resolver)`);
      }
    }
  }

  /** Schedule the automatic postMatch → idle transition. A match the field
   *  E-Stop ended clears like any other: the latch, not the match, is what
   *  keeps the robots stopped. */
  private schedulePostMatchAutoClear() {
    this.cancelPostMatchAutoClear();
    this.autoClearTimer = setTimeout(() => {
      this.autoClearTimer = null;
      if (this.phase === 'postMatch') {
        console.log(`Post-match auto-clear after ${POST_MATCH_AUTO_CLEAR_MS / 1000}s — returning to idle`);
        this.clearMatch();
      }
    }, POST_MATCH_AUTO_CLEAR_MS);
  }

  private cancelPostMatchAutoClear() {
    if (this.autoClearTimer) {
      clearTimeout(this.autoClearTimer);
      this.autoClearTimer = null;
    }
  }

  /** Clear the match — transitions from postMatch → idle. Called manually or by the auto-clear timer. */
  clearMatch() {
    if (this.phase !== 'postMatch') {
      appRefuse(`Cannot clear match in phase ${this.phase}`);
      return;
    }
    this.cancelPostMatchAutoClear();
    this.stopTick(); // In case counting period is still running
    this.config = null;
    this.phase = 'idle';
    // A game switched while this match ran shows from now on.
    this.syncPendingGame();
    this.remainingTime = 0;
    this.portToSlot.clear();
    this.autoWinnerAlliance = null;
    this.endReason = undefined;
    this.resetReadyCheckAndStaff();
    // Clearing the match is staff ending it, so its robots' own e-stops go
    // with it, as creating the next match already did. Kept, they held every
    // e-stopped robot under field control, disabled, with no match on the
    // field and no Clear E-Stop button left on the match page (the
    // participant rows go with the match): 1967, 2026-10-12. The field
    // E-Stop latch is different: it isn't the match's, it has its own Clear
    // on /match and /admin in every phase, and it stays.
    const eStopped = StationNameList.filter(s => this.stationStates.get(s)!.eStop);
    this.liftingEStops(() => {
      for (const state of this.stationStates.values()) {
        state.joined = false;
        state.ready = false;
        state.alliance = null;
        state.matchSlot = null;
        releaseEStop(state);
        state.aStop = false;
      }
    });
    console.log(`Match cleared${eStopped.length ? ` (e-stops cleared: ${eStopped.join(', ')})` : ''}`);
    this.broadcast();
  }

  private sendJoinedHeartbeat() {
    // The 250ms match tick is the transmitter while it runs. This heartbeat
    // covers every state where the tick is stopped — including a paused match
    // and an autoPause frozen awaiting a winner. The stream must never go
    // silent mid-match: a pause used to send a single disable packet and stop,
    // so if that one datagram was lost the DS kept the pre-pause enabled state
    // and the robot could still drive "while paused" (2026-07-23 incident).
    if (this.tickTimer) return;
    for (const station of StationNameList) {
      if (this.stationStates.get(station)!.joined) {
        this.sendDSPacket(station);
      }
    }
  }

  /** A robot in the match whose DS isn't talking to the field never gets
   *  an enable. Say so, once, rather than run the match without it. */
  private warnNoDs(station: StationName) {
    const state = this.stationStates.get(station)!;
    if (!state.joined || !this.isMatchActive() || this.warnedNoDs.has(station)) return;
    this.warnedNoDs.add(station);
    const who = state.teamNumber ? `Team ${state.teamNumber} (${station})` : station;
    appRefuse(`${who} has no Driver Station connected to the field, so its robot can't be enabled`);
  }

  private enableParticipating(mode: 'auto' | 'teleOp') {
    // Reached at the horn and again after every resume. In a count-up run
    // an alliance that has stopped its clock stays down; in a relay with
    // FMS hand-offs only the current runner of each alliance goes live.
    const fmsHandoff = isFmsHandoff(this.config);
    const runners = new Set<StationName>();
    if (fmsHandoff) {
      for (const alliance of ['red', 'blue'] as Alliance[]) {
        const runner = this.relayRunner(alliance);
        if (runner) runners.add(runner);
      }
    }
    for (const station of StationNameList) {
      const state = this.stationStates.get(station)!;
      // A-Stop only lasts through the autonomous period — release it at teleop
      if (mode === 'teleOp' && state.aStop) {
        state.aStop = false;
        console.log(`A-Stop released for teleop: ${station}`);
      }
      if (!state.joined) continue;
      if (this.allianceFinished(state.alliance)) continue;
      if (fmsHandoff && !runners.has(station)) {
        // Waiting for its leg (or done with it). Marked so the station
        // console says why, and refuses the team's re-enable button.
        state.enabled = false;
        state.disabledBy = 'relay';
        continue;
      }
      // Field policy forbids this control system — hold it disabled for the
      // whole match rather than enabling with everyone else.
      this.enableStation(station, mode);
    }
  }

  /** Send a raw control packet to an arbitrary IP. Used for duplicate DS blocking. */
  sendRawControlPacket(ip: string, station: StationName, tags: OutboundTag[] = []) {
    const seq = (this.sequenceNumbers.get(station) ?? 0) + 1;
    this.sequenceNumbers.set(station, seq);

    const control = new Control(false, false, 'teleOp'); // disabled, not e-stopped

    // Alliance-aware slot (falls back to the physical default for unjoined
    // stations, e.g. duplicate DS blocking outside of match context).
    const allianceStation = this.slotForStation(station);
    const endpoint = this.endpointFor(ip);
    const packet = makeDSPacket({
      sequence: seq & 0xffff,
      control,
      allianceStation,
      tournamentLevel: 'Practice',
      matchNumber: 0,
      playNumber: 0,
      matchTime: new Date(),
      remainingTime: 0,
      tags,
      protocol: endpoint.protocol,
    });

    if (skippedInDryRunOnce(`control:${ip}`, `send Driver Station control packets to ${ip}`)) return;
    this.udpSocket.send(packet, 0, packet.length, endpoint.udpPort, ip, err => {
      if (err) appError(`Failed to send control packet to ${ip}: ${err.message}`);
    });
  }

  private disableAll() {
    for (const station of StationNameList) {
      this.stationStates.get(station)!.enabled = false;
    }
  }

  private stopTick() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private sendPacketsToAll() {
    for (const station of StationNameList) {
      if (this.stationStates.get(station)!.joined) {
        this.sendDSPacket(station);
      }
    }
  }

  private sendDSPacket(station: StationName) {
    const ip = this.dsConnections.get(station)?.ip;
    if (!ip) {
      this.warnNoDs(station);
      return;
    }
    this.warnedNoDs.delete(station);

    const state = this.stationStates.get(station)!;
    const seq = (this.sequenceNumbers.get(station) ?? 0) + 1;
    this.sequenceNumbers.set(station, seq);

    // Never send the e-stop or a-stop bits to the DS — always use disable.
    // Both are backend-only states that prevent re-enabling.
    const control = new Control(false, state.enabled && !this.isEStopped(station) && !state.aStop, state.mode);

    // Alliance station byte — which side of the field the DS shows. Derived from
    // the joined alliance before the match starts, then the assigned match slot
    // once it does. This is the critical decoupling: the DS sees the alliance
    // position, not the physical port.
    const allianceStation = this.slotForStation(station);

    const tags: OutboundTag[] = [];
    const gameData = this.currentGameData();
    if (gameData) tags.push({ type: 'gameData', data: gameData });

    const endpoint = this.endpointFor(ip);
    const target = `${ip}:${endpoint.udpPort}/${endpoint.protocol}`;
    if (this.lastControlTarget.get(station) !== target) {
      this.lastControlTarget.set(station, target);
      console.log(`Match control for ${station} now sent to ${target} as ${allianceStation}`);
    }
    const packet = makeDSPacket({
      sequence: seq & 0xffff,
      control,
      allianceStation,
      tournamentLevel: 'Practice',
      matchNumber: this.matchNumber,
      playNumber: 1,
      matchTime: new Date(),
      remainingTime: Math.max(0, Math.round(this.remainingTime)),
      tags,
      protocol: endpoint.protocol,
    });

    if (skippedInDryRunOnce(`ds:${station}:${ip}`, `send ${station}'s Driver Station (${ip}) control packets`)) return;
    this.udpSocket.send(packet, 0, packet.length, endpoint.udpPort, ip, err => {
      if (err) appError(`Failed to send DS packet to ${station} (${ip}): ${err.message}`);
    });
  }

  /** What the Driver Station's game-data field carries right now: whatever
   *  the game sends the robots (REBUILT: the auto winner's initial once auto
   *  is decided). A challenge run sends none. */
  private currentGameData(): string | null {
    if (isChallengeConfig(this.config ?? this.pendingConfig)) return null;
    return this.rules().gameData(this.phase, this.autoWinnerAlliance);
  }

  private broadcast() {
    this.saveStopsIfChanged();
    this.syncSetupAutoCancel();
    this.reviewStopWaits();
    this.reviewEnabledThroughStops();
    const state = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (err) {
        console.error('Error in match state listener:', err);
      }
    }
  }
}

/** Drop a station's own e-stop and who latched it. */
/** Whether the field should be cutting this station's Driver Station off its
 *  robot: a team Stop out of a match, or an e-stop out of a match until its DS
 *  has stopped. After that the field holds the DS and nothing needs cutting. */
export function stopCut(state: StationControlState | undefined): boolean {
  return !state?.joined && ((state?.teamStopped ?? false) || (state?.stopWaiting ?? false));
}

function releaseEStop(state: StationControlState) {
  state.eStop = false;
  delete state.eStopBy;
}

/** The backend's /health answer. update.sh waits on `phase` and `eStopped`:
 *  a team Stop doesn't count, since a reload keeps it and a team can leave it
 *  on all day. */
export function healthReport(state: MatchState, version: string) {
  const eStopped = !!state.fieldEStop || Object.values(state.stationStates).some(s => s.eStop);
  return { phase: state.phase, version, eStopped };
}
