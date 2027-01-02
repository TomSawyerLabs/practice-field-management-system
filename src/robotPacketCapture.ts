import { problems } from './problems.js';
import { spawn, type ChildProcess } from 'node:child_process';
import type { RobotDropoutTracker } from './robotDropouts.js';
import type { RobotEStopWatch } from './robotEStopWatch.js';
import type { LinkHop } from './robotLinkWatch.js';
import type { RobotMode, StationName, TelemetryUpdate } from './types.js';

/**
 * Passively capture robot↔DS UDP packets via tcpdump to extract battery
 * voltage, robot status and joysticks without taking FMS control of the
 * Driver Station.
 *
 * The robot sends UDP with sport 1150 to the gateway IP on each team's VLAN.
 * We capture these packets, parse the pcap stream, and feed telemetry into
 * the existing broadcast pipeline.
 *
 * The DS's control packets to the robot (dst port 1110) carry its joysticks.
 * They cross pFMS only when the DS routes through it (drive sessions), so the
 * joystick report is best-effort: no packets means "can't tell".
 *
 * A SystemCore robot driven by the 2027 FIRST Driver Station answers from UDP
 * 1110 to the DS's own port instead, in a layout that isn't published. Those
 * robots are recognized by that. Their battery, enable, mode and sequence
 * numbers are read (the parts decoded so far). Packets showing something not
 * decoded yet go to `rawLog`, with a few seconds either side
 * (plans/systemcore-robot-capture.md).
 */
export class RobotPacketCapture {
  private proc: ChildProcess | null = null;
  private buf = Buffer.alloc(0);
  private headerParsed = false;
  private debuggedTeams = new Set<number>();
  /** SystemCore robots seen answering from UDP 1110, by address. */
  private systemCoreRobots = new Set<string>();
  /** Per SystemCore robot: its last few seconds of packets, both ways, kept
   *  in memory so a recording starts before whatever triggered it. */
  private systemCoreRecent = new Map<string, Buffer[]>();
  /** Per SystemCore robot: record its packets until this capture time. */
  private systemCoreRecordUntil = new Map<string, number>();
  /** SystemCore robot → when a low battery last started a recording. */
  private systemCoreLowBatteryAt = new Map<string, number>();
  /** Source port → laptop, from control packets arriving from a laptop.
   *  Forwarding rewrites a packet's address but leaves its port, which is how
   *  the copy that reached the robot is traced back to who sent it. */
  private laptopByPort = new Map<number, string>();
  /** Per station: pairs the DS's control packets with the robot's replies. */
  private linkTimers = new Map<StationName, RobotLinkTimer>();

  constructor(
    private readonly interfaceName: string,
    private readonly getTeamMappings: () => Record<number, StationName>,
    private readonly onTelemetry: (update: TelemetryUpdate) => void,
    private readonly dryRun = false,
    /** Resolve station from a VLAN ID (for disambiguating duplicate teams). */
    private readonly vlanToStation?: (vlanId: number) => StationName | undefined,
    /** A DS→robot control packet was seen, carrying this many joysticks. */
    private readonly onJoysticks?: (station: StationName, count: number) => void,
    /** Every control and reply packet with its addresses, for telling which
     *  leg of a DS's robot link is broken (src/robotLinkWatch.ts). */
    private readonly onHop?: (hop: LinkHop) => void,
    /** Every control and reply packet with its sequence number, for spotting
     *  sub-second dropouts and brownouts (src/robotDropouts.ts). */
    private readonly dropouts?: Pick<RobotDropoutTracker, 'control' | 'reply'>,
    /** Where SystemCore robots' traffic is kept raw until it can be decoded. */
    private readonly rawLog?: { write(record: Buffer): void },
    /** Robots' e-stop bit, and who sent one (src/robotEStopWatch.ts). */
    private readonly eStops?: Pick<RobotEStopWatch, 'control' | 'reply'>,
    /** The station a laptop's traffic belongs to. Packets on the laptops' side
     *  carry no station's VLAN, and team number alone can't tell apart two
     *  robots of one team. */
    private readonly stationOfLaptop?: (laptop: string, team: number) => StationName | undefined,
    /** Whether a team has robots on more than one station. */
    private readonly isDuplicateTeam?: (team: number) => boolean,
    /** A DS→robot control packet was seen, commanding the robot enabled or not
     *  (null: a layout we can't read, the 2027 DS's). Captured at ingress, so
     *  it's seen even while the field's stop cut drops the packet. */
    private readonly onDsControl?: (station: StationName, enabled: boolean | null) => void,
  ) {}

  private restartTimer: ReturnType<typeof setTimeout> | undefined;

  /** True while tcpdump is running, so a silent robot is really silent. */
  isRunning(): boolean {
    return this.proc !== null;
  }

  start(): void {
    if (this.dryRun || this.proc) return;

    // Capture on all VLAN sub-interfaces by listening on the parent
    const proc = spawn(
      'tcpdump',
      [
        '-i',
        this.interfaceName,
        '-U',
        '-w',
        '-',
        '--immediate-mode',
        '-p',
        // src port 1110: a SystemCore robot's replies to the 2027 DS.
        'udp and (dst port 1150 or dst port 1110 or src port 1110)',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    this.proc = proc;
    this.buf = Buffer.alloc(0);
    this.headerParsed = false;

    proc.stdout?.on('data', (chunk: Buffer) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.drain();
    });

    let lastLine = '';
    proc.stderr?.on('data', (data: Buffer) => {
      const line = data.toString().trim();
      // tcpdump prints stats to stderr — ignore those
      if (line && !line.includes('packets captured') && !line.includes('packets received')) {
        lastLine = line;
        console.warn(`RobotPacketCapture: ${line}`);
      }
    });

    proc.on('error', err => {
      console.error(`RobotPacketCapture: failed to start tcpdump: ${err.message}`);
      if (this.proc !== proc) return;
      this.proc = null;
      this.lost(err.message);
    });

    proc.on('exit', (code, signal) => {
      if (this.proc !== proc) return; // stopped on purpose
      this.proc = null;
      console.warn(`RobotPacketCapture: tcpdump exited (code=${code}, signal=${signal})`);
      this.lost(lastLine || `tcpdump exited (${signal ?? `code ${code}`})`);
    });

    console.log(`RobotPacketCapture: listening on ${this.interfaceName}`);
  }

  stop(): void {
    clearTimeout(this.restartTimer);
    problems.clear('packet-capture');
    const { proc } = this;
    this.proc = null; // first: the exit that follows is meant
    proc?.kill();
  }

  private lost(why: string): void {
    this.restartTimer = setTimeout(() => this.start(), 5000);
    problems.raise('packet-capture', {
      severity: 'warning',
      after: 30_000,
      title: "Robots' battery and status aren't updating",
      detail: `pFMS can't see whether a robot is enabled, its battery, or short dropouts. The program it uses for that (tcpdump) keeps stopping: ${why}`,
      steps: ['If this is still here after a minute, restart pFMS.'],
      note: 'pFMS starts it again every few seconds.',
      actions: [{ kind: 'restart' }],
    });
  }

  /** Process buffered pcap data. */
  private drain(): void {
    // Parse global header (24 bytes) once
    if (!this.headerParsed) {
      if (this.buf.length < 24) return;
      const magic = this.buf.readUInt32LE(0);
      if (magic !== 0xa1b2c3d4 && magic !== 0xa1b2cd34) {
        console.error('RobotPacketCapture: invalid pcap magic:', magic.toString(16));
        this.stop();
        return;
      }
      this.buf = this.buf.subarray(24);
      this.headerParsed = true;
      problems.clear('packet-capture');
    }

    // Read packet records
    while (this.buf.length >= 16) {
      // Pcap record header: ts_sec(4) ts_usec(4) incl_len(4) orig_len(4)
      const inclLen = this.buf.readUInt32LE(8);
      const totalLen = 16 + inclLen;
      if (this.buf.length < totalLen) break;

      // Capture time (ms, µs resolution) — what the link round trip is timed by.
      const capturedAt = this.buf.readUInt32LE(0) * 1000 + this.buf.readUInt32LE(4) / 1000;
      const record = this.buf.subarray(0, totalLen);
      const packetData = record.subarray(16);
      this.buf = this.buf.subarray(totalLen);

      this.parsePacket(packetData, capturedAt, record);
    }
  }

  /** Parse a single captured packet (Ethernet + [VLAN] + IP + UDP + payload). */
  private parsePacket(data: Buffer, capturedAt: number, record: Buffer): void {
    // Ethernet header: 14 bytes (dst[6] + src[6] + etherType[2])
    if (data.length < 14) return;
    let etherType = data.readUInt16BE(12);
    let ipOffset = 14;
    let vlanId: number | undefined;

    // Skip 802.1Q VLAN tag if present (4 extra bytes)
    if (etherType === 0x8100) {
      if (data.length < 18) return;
      vlanId = data.readUInt16BE(14) & 0x0fff; // VLAN ID is lower 12 bits
      etherType = data.readUInt16BE(16);
      ipOffset = 18;
    }

    if (etherType !== 0x0800) return; // Not IPv4
    if (data.length < ipOffset + 20) return;
    const ipHeaderLen = (data[ipOffset] & 0x0f) * 4;
    if (data.length < ipOffset + ipHeaderLen + 8) return; // Need at least UDP header

    // Extract source IP (bytes 12-15 of IP header)
    const srcIp = `${data[ipOffset + 12]}.${data[ipOffset + 13]}.${data[ipOffset + 14]}.${data[ipOffset + 15]}`;
    const dstIp = `${data[ipOffset + 16]}.${data[ipOffset + 17]}.${data[ipOffset + 18]}.${data[ipOffset + 19]}`;

    // UDP payload starts after IP header + 8 bytes UDP header
    const payloadOffset = ipOffset + ipHeaderLen + 8;
    const srcPort = data.readUInt16BE(ipOffset + ipHeaderLen);
    const dstPort = data.readUInt16BE(ipOffset + ipHeaderLen + 2);

    if (srcPort === DS_TO_ROBOT_PORT && dstPort !== ROBOT_TO_DS_PORT) {
      if (!this.systemCoreRobots.has(srcIp)) {
        this.systemCoreRobots.add(srcIp);
        console.log(`RobotPacketCapture: ${srcIp} answers its Driver Station from UDP 1110 (SystemCore, 2027 DS)`);
      }
      this.keepSystemCore(srcIp, record, capturedAt, unusualSystemCoreReply(data.subarray(payloadOffset)));
      this.parseSystemCoreReply(data.subarray(payloadOffset), srcIp, dstIp, vlanId, capturedAt);
      return;
    }
    if (dstPort === DS_TO_ROBOT_PORT) {
      if (this.systemCoreRobots.has(dstIp))
        this.keepSystemCore(dstIp, record, capturedAt, unusualSystemCoreControl(data.subarray(payloadOffset)));
      this.parseDsToRobot(data.subarray(payloadOffset), srcIp, dstIp, vlanId, capturedAt, srcPort);
      return;
    }
    if (data.length < payloadOffset + 6) return; // Need at least 6 bytes of robot payload

    // Robot→DS payload format (from frcture.readthedocs.io):
    // Bytes 0-1: Sequence number (uint16 BE)
    // Byte 2: Comm version (0x01)
    // Byte 3: Status (bit7=eStop, bit4=brownout, bit3=codeStart, bit2=enabled, bits1-0=mode)
    // Byte 4: Trace (bit5=robotCode, bit4=isRoboRIO, bit3=test, bit2=auto, bit1=teleop, bit0=disabled)
    // Bytes 5-6: Battery voltage (byte5=integer volts, byte6=fraction, voltage = byte5 + byte6/256)
    // Byte 7: Request date flag
    // Bytes 8+: Tags (variable)
    if (data.length < payloadOffset + 7) return; // Need at least through battery bytes
    const statusByte = data[payloadOffset + 3];
    const traceByte = data[payloadOffset + 4];
    const batteryVoltage = decodeBattery(data[payloadOffset + 5], data[payloadOffset + 6]);

    // Extract team number from source IP (10.TE.AM.x)
    const team = teamFromIp(srcIp);
    if (!team) return;

    const now = Date.now();

    const station = this.resolveStation(team, vlanId, dstIp);
    if (!station) return;

    // Status byte: bit7=eStop, bit4=brownout, bit3=codeStart, bit2=enabled, bits1-0=mode (0=teleop,1=test,2=auto)
    const eStop = Boolean(statusByte & 0x80);
    const brownout = Boolean(statusByte & 0x10);
    const enabled = Boolean(statusByte & 0x04);
    const modeNum = statusByte & 0x03;
    const mode: 'teleOp' | 'test' | 'auto' = modeNum === 2 ? 'auto' : modeNum === 1 ? 'test' : 'teleOp';

    // Trace byte: bit5=robotCode, bit4=isRoboRIO
    const hasRobotCode = Boolean(traceByte & 0x20);

    this.onHop?.({ station, kind: 'reply', src: srcIp, dst: dstIp, at: capturedAt });

    const seq = data.readUInt16BE(payloadOffset);
    this.dropouts?.reply(station, team, seq, capturedAt, { brownout, batteryVoltage });
    this.eStops?.reply(station, team, { eStop, enabled }, capturedAt);

    const timer = this.linkTimer(station);
    timer.reply(seq, capturedAt);
    const link = timer.stats(capturedAt);

    const update: TelemetryUpdate = {
      type: 'telemetry',
      station,
      timestamp: now,
      batteryVoltage,
      brownout,
      ...(link && { robotLinkRttMs: link.rttMs, robotLinkLossPct: link.lossPct }),
      dsStatus: {
        eStop,
        aStop: false, // A-Stop is a DS-side state; not present in the robot→FMS status byte
        robotComms: hasRobotCode,
        radioPing: true, // If we see the packet, radio is up
        rioPing: true, // Packet came from the RIO
        enabled,
        mode,
      },
    };

    // Log first packet per team to verify parsing
    if (!this.debuggedTeams.has(team)) {
      this.debuggedTeams.add(team);
      console.log(
        `RobotPacketCapture: team ${team} → ${batteryVoltage !== undefined ? `${batteryVoltage.toFixed(2)}V` : 'no reading'} ${enabled ? 'enabled' : 'disabled'} ${mode}${hasRobotCode ? '' : ' (no code)'}`,
      );
    }

    this.onTelemetry(update);
  }

  /**
   * A SystemCore robot's status reply to the 2027 DS (from UDP 1110). Its
   * first seven bytes match the NI reply, apart from comm version 0x02:
   * sequence (2, echoing the control packet's), version, status, trace, and
   * battery as whole volts then 1/256ths. Decoded from 5940's and 9940's
   * traffic on 2026-11-03 (plans/systemcore-robot-capture.md).
   *
   * The status byte echoes the DS's control byte: bit 2 enabled, bits 0–1
   * the mode, numbered unlike NI's (SYSTEMCORE_MODES), and bit 7 e-stop, as
   * on NI: 9940 latched it twice on 2026-11-03, the DS sending the bit just
   * before, and the robot dropping enable in the same packet. It cleared on a
   * robot code restart once and a reboot the other time. Trace bit 5 is robot
   * code, as on NI. The brownout bit was never seen set (not even at 6.6 V),
   * so there's no `brownout`.
   */
  private parseSystemCoreReply(
    payload: Buffer,
    srcIp: string,
    dstIp: string,
    vlanId: number | undefined,
    capturedAt: number,
  ): void {
    if (payload.length < 7 || payload[2] !== SYSTEMCORE_COMM_VERSION) return;
    const team = teamFromIp(srcIp);
    if (!team) return;
    const station = this.resolveStation(team, vlanId, dstIp);
    if (!station) return;

    const batteryVoltage = decodeBattery(payload[5], payload[6]);
    const statusByte = payload[3];
    const eStop = Boolean(statusByte & 0x80);
    const enabled = Boolean(statusByte & 0x04);
    const mode = SYSTEMCORE_MODES[statusByte & 0x03];
    const hasRobotCode = Boolean(payload[4] & 0x20);
    const seq = payload.readUInt16BE(0);
    this.onHop?.({ station, kind: 'reply', src: srcIp, dst: dstIp, at: capturedAt });
    this.dropouts?.reply(station, team, seq, capturedAt, { brownout: false, batteryVoltage });
    this.eStops?.reply(station, team, { eStop, enabled }, capturedAt);

    const timer = this.linkTimer(station);
    timer.reply(seq, capturedAt);
    const link = timer.stats(capturedAt);

    if (!this.debuggedTeams.has(team)) {
      this.debuggedTeams.add(team);
      console.log(
        `RobotPacketCapture: team ${team} (SystemCore) → ${batteryVoltage !== undefined ? `${batteryVoltage.toFixed(2)}V` : 'no reading'} ${enabled ? 'enabled' : 'disabled'} ${mode ?? `mode ${statusByte & 0x03}`}${hasRobotCode ? '' : ' (no code)'}`,
      );
    }

    this.onTelemetry({
      type: 'telemetry',
      station,
      timestamp: Date.now(),
      batteryVoltage,
      ...(link && { robotLinkRttMs: link.rttMs, robotLinkLossPct: link.lossPct }),
      // Mode 0 was never seen; without a mode there's no status to report.
      ...(mode && {
        dsStatus: {
          eStop,
          aStop: false,
          robotComms: hasRobotCode,
          radioPing: true,
          rioPing: true,
          enabled,
          mode,
        },
      }),
    });
  }

  /**
   * Keep a SystemCore robot's packet for decoding, if it's worth keeping.
   * Normal traffic was recorded in full on 2026-11-03; what's left to decode
   * (brownout, e-stop) only shows up rarely, and full recording fills the
   * day's cap in ~20 minutes. So a packet with status bits never seen yet, or
   * a low battery, records the robot's last few seconds and the next
   * SYSTEMCORE_RECORD_MS, and says so in the journal. A low battery alone
   * starts one (never extends it) at most every
   * SYSTEMCORE_LOW_BATTERY_EVERY_MS per robot: a
   * weak battery dips all evening (40 times on 2026-11-03), and would fill the
   * day's cap before a new bit shows up.
   */
  private keepSystemCore(robot: string, record: Buffer, capturedAt: number, unusual: string | null): void {
    if (!this.rawLog) return;
    const until = this.systemCoreRecordUntil.get(robot);
    const recording = until !== undefined && capturedAt <= until;
    // A low battery starts a recording but never extends one: a robot can sit
    // under 7 V for minutes.
    if (unusual?.startsWith('battery')) {
      const last = this.systemCoreLowBatteryAt.get(robot);
      if (recording || (last !== undefined && capturedAt - last < SYSTEMCORE_LOW_BATTERY_EVERY_MS)) unusual = null;
      else this.systemCoreLowBatteryAt.set(robot, capturedAt);
    }
    if (unusual && (until === undefined || capturedAt > until)) {
      console.log(
        `RobotPacketCapture: SystemCore robot ${robot}: ${unusual} — recording its packets raw for decoding (plans/systemcore-robot-capture.md)`,
      );
      for (const r of this.systemCoreRecent.get(robot) ?? []) this.rawLog.write(r);
      this.systemCoreRecent.delete(robot);
    }
    if (unusual) this.systemCoreRecordUntil.set(robot, capturedAt + SYSTEMCORE_RECORD_MS);
    if (capturedAt <= (this.systemCoreRecordUntil.get(robot) ?? -Infinity)) {
      this.rawLog.write(record);
      return;
    }
    let recent = this.systemCoreRecent.get(robot);
    if (!recent) this.systemCoreRecent.set(robot, (recent = []));
    // A copy: `record` is a view into the capture buffer, which moves on.
    recent.push(Buffer.from(record));
    if (recent.length > SYSTEMCORE_RECENT_PACKETS) recent.shift();
  }

  /** DS→robot control packet: time it for the link round trip, and report
   *  how many joysticks it carries. */
  private parseDsToRobot(
    payload: Buffer,
    srcIp: string,
    dstIp: string,
    vlanId: number | undefined,
    capturedAt: number,
    srcPort = 0,
  ): void {
    const team = teamFromIp(dstIp);
    if (!team) return;
    const station = this.resolveStation(team, vlanId, srcIp);
    const forwarded = sameSubnet24(srcIp, dstIp);
    const laptop = srcIp !== gatewayOf(dstIp) ? srcIp : this.laptopByPort.get(srcPort);
    if (!forwarded) this.laptopByPort.set(srcPort, srcIp);
    if (station) this.onHop?.({ station, kind: 'control', src: srcIp, dst: dstIp, at: capturedAt });
    if (station)
      this.onDsControl?.(station, payload.length >= 4 && payload[2] === 0x01 ? Boolean(payload[3] & 0x04) : null);
    // Byte 3 is the control byte: bit2 = enabled (comm version 0x01).
    if (payload.length >= 4 && payload[2] === 0x01) {
      if (station) {
        // The copy pFMS forwards onto the robot's network comes from its
        // gateway there; the arriving copy from the laptop's own address.
        this.dropouts?.control(station, team, payload.readUInt16BE(0), capturedAt, {
          arriving: srcIp !== gatewayOf(dstIp),
          forwarded,
        });
        // Byte 3 bit 7 is e-stop. Only the copy that reached the robot counts,
        // and its VLAN says which robot that was.
        if (forwarded) this.eStops?.control(station, team, laptop, Boolean(payload[3] & 0x80), capturedAt);
      }
    }
    // The 2027 DS (comm version 0x02) numbers its control packets the same
    // way, and its robot echoes the number, so the round trip and dropouts are
    // timed as for NI. Its control byte's bit 7 is e-stop, as on NI; its
    // joysticks aren't read.
    if (station && payload.length >= 4 && payload[2] === SYSTEMCORE_COMM_VERSION) {
      this.dropouts?.control(station, team, payload.readUInt16BE(0), capturedAt, {
        arriving: srcIp !== gatewayOf(dstIp),
        forwarded,
      });
      if (forwarded) this.eStops?.control(station, team, laptop, Boolean(payload[3] & 0x80), capturedAt);
      this.linkTimer(station).sent(payload.readUInt16BE(0), capturedAt);
      return;
    }
    const count = countDsJoysticks(payload);
    if (count === null) return;
    if (!station) return;
    this.linkTimer(station).sent(payload.readUInt16BE(0), capturedAt);
    this.onJoysticks?.(station, count);
  }

  private linkTimer(station: StationName): RobotLinkTimer {
    let t = this.linkTimers.get(station);
    if (!t) this.linkTimers.set(station, (t = new RobotLinkTimer()));
    return t;
  }

  /** Resolve team to station. When a team is duplicated across stations,
   *  prefer the VLAN-based resolution (the VLAN ID in the 802.1Q tag maps
   *  directly to a station via the radio VLAN map). */
  private resolveStation(team: number, vlanId: number | undefined, laptop?: string): StationName | undefined {
    if (vlanId !== undefined && this.vlanToStation) {
      const vlanStation = this.vlanToStation(vlanId);
      if (vlanStation) return vlanStation;
    }
    // The laptops' side of a forwarded packet carries no station's VLAN. For
    // two robots of one team the laptop says which it was. Unknown is better
    // than guessing: the copy on the robot's VLAN is reported anyway, and a
    // guess puts one robot's status on the other's station (enable flapping
    // hundreds of times a second, 2026-10-28).
    if (laptop && this.isDuplicateTeam?.(team)) return this.stationOfLaptop?.(laptop, team);
    return this.getTeamMappings()[team];
  }
}

/**
 * Times the robot's link from the field's side. The roboRIO answers each
 * Driver Station control packet (UDP 1110) with a status packet (UDP 1150)
 * carrying the same sequence number, and both cross pFMS — the robot's
 * gateway — so pairing them gives the round trip field → robot → field and
 * the share of control packets the robot never answered. It covers the
 * robot's Wi-Fi leg, not the DS laptop's, and works whether or not the DS is
 * under FMS control (the DS's own trip-time report only arrives when it is).
 *
 * Each packet is captured twice (arriving, and forwarded on); the later copy
 * of a control packet is the one nearer the robot, and only the first reply
 * counts.
 */
export class RobotLinkTimer {
  /** Control packets awaiting a reply: sequence → capture time (ms). */
  private pending = new Map<number, number>();
  private answered = new Set<number>();
  private rtts: { at: number; ms: number }[] = [];
  private outcomes: { at: number; answered: boolean }[] = [];

  /** A reply later than this counts as unanswered. */
  static readonly REPLY_TIMEOUT_MS = 1_000;
  /** Round trips are the median over this window… */
  static readonly RTT_WINDOW_MS = 2_000;
  /** …and loss is counted over this one. */
  static readonly LOSS_WINDOW_MS = 5_000;

  sent(seq: number, at: number): void {
    if (this.answered.has(seq)) return;
    this.pending.set(seq, at);
  }

  reply(seq: number, at: number): void {
    const sentAt = this.pending.get(seq);
    if (sentAt === undefined || this.answered.has(seq)) return;
    this.answered.add(seq);
    this.rtts.push({ at, ms: Math.max(0, at - sentAt) });
  }

  /** Median round trip and percent unanswered, or undefined before there is
   *  anything to say. */
  stats(now: number): { rttMs?: number; lossPct: number } | undefined {
    for (const [seq, sentAt] of this.pending) {
      if (now - sentAt < RobotLinkTimer.REPLY_TIMEOUT_MS) continue;
      this.outcomes.push({ at: sentAt, answered: this.answered.has(seq) });
      this.pending.delete(seq);
      this.answered.delete(seq);
    }
    this.rtts = this.rtts.filter(r => now - r.at <= RobotLinkTimer.RTT_WINDOW_MS);
    this.outcomes = this.outcomes.filter(o => now - o.at <= RobotLinkTimer.LOSS_WINDOW_MS);
    if (this.outcomes.length === 0) return undefined;
    const lost = this.outcomes.filter(o => !o.answered).length;
    const sorted = this.rtts.map(r => r.ms).sort((a, b) => a - b);
    const rttMs = sorted.length > 0 ? Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10 : undefined;
    return { rttMs, lossPct: Math.round((lost / this.outcomes.length) * 1000) / 10 };
  }
}

const DS_TO_ROBOT_PORT = 1110;
const ROBOT_TO_DS_PORT = 1150;
const JOYSTICK_TAG = 0x0c;
/** Comm version byte of the 2027 DS and SystemCore robots (NI uses 0x01). */
const SYSTEMCORE_COMM_VERSION = 0x02;
/** SystemCore status/control mode bits (0–1). NI's are 0 teleop, 1 test,
 *  2 auto. Seen on 5940 and 9940, 2026-11-03; 0 never was. The DS's "Match"
 *  mode is auto plus control bit 4, which the robot doesn't echo. */
const SYSTEMCORE_MODES: Record<number, RobotMode | undefined> = { 1: 'auto', 2: 'teleOp', 3: 'util' };
/** How long a SystemCore robot's packets are recorded after an unusual one. */
const SYSTEMCORE_RECORD_MS = 10_000;
/** Packets kept from before it: each is captured on both legs at 50 Hz each
 *  way, so ~200 a second; this is about 3 s. */
const SYSTEMCORE_RECENT_PACKETS = 600;
/** Below this a SystemCore robot may be browning out (its threshold is
 *  configurable, 5–8 V), which is worth recording to find the brownout bit. */
const SYSTEMCORE_LOW_BATTERY_V = 7;
/** A low battery alone starts a recording at most this often per robot. */
const SYSTEMCORE_LOW_BATTERY_EVERY_MS = 10 * 60_000;

/** Why a SystemCore robot's reply is worth recording, or null. Seen so far
 *  (2026-11-03): status bits 0–2 and 7 (e-stop), mode never 0, trace bits 0,
 *  5, 6. */
export function unusualSystemCoreReply(payload: Buffer): string | null {
  if (payload.length < 7) return null;
  if (payload[2] !== SYSTEMCORE_COMM_VERSION) return `comm version 0x${hex(payload[2])}`;
  const status = payload[3];
  if (status & 0x78 || (status & 0x03) === 0) return `status byte 0x${hex(status)}`;
  if (payload[4] & 0x9e) return `trace byte 0x${hex(payload[4])}`;
  const v = decodeBattery(payload[5], payload[6]);
  if (v !== undefined && v < SYSTEMCORE_LOW_BATTERY_V) return `battery ${v.toFixed(2)} V`;
  return null;
}

/** Why a 2027 DS's control packet is worth recording, or null. Seen so far:
 *  enable, mode 1–3, bit 4 (the DS's "Match" mode) and bit 7 (e-stop). */
export function unusualSystemCoreControl(payload: Buffer): string | null {
  if (payload.length < 4) return null;
  if (payload[2] !== SYSTEMCORE_COMM_VERSION) return `DS comm version 0x${hex(payload[2])}`;
  const control = payload[3];
  if (control & 0x68 || (control & 0x03) === 0) return `DS control byte 0x${hex(control)}`;
  return null;
}

function hex(byte: number): string {
  return byte.toString(16).padStart(2, '0');
}

/**
 * Battery from a robot status reply: whole volts, then 1/256ths. 0xFFFF is the
 * DS "no reading" sentinel (robot not connected); it would decode to 255.996V
 * and display as "256.0V". An exact 0 is a frame that carried no voltage (a
 * brief telemetry hiccup) — a connected robot battery is never 0.00V. Both
 * are undefined so the chart holds instead of flapping to 0.
 */
function decodeBattery(whole: number, fraction: number): number | undefined {
  if ((whole === 0xff && fraction === 0xff) || (whole === 0 && fraction === 0)) return undefined;
  return whole + fraction / 256;
}

/**
 * Count the joysticks in a legacy DS→robot control packet (UDP 1110), or
 * null if it isn't one.
 *
 * Layout (frcture.readthedocs.io): sequence (2), comm version 0x01 (1),
 * control (1), request (1), alliance station (1), then tags. Each tag is a
 * size byte — counting the id and data — then the id. A joystick tag (0x0c)
 * holds an axis count and axes, a button count and packed button bits, and a
 * POV count and 16-bit POVs. The DS may send a tag for an empty slot, so a
 * joystick only counts when it has any axes, buttons or POVs.
 */
export function countDsJoysticks(payload: Buffer): number | null {
  if (payload.length < 6 || payload[2] !== 0x01) return null;
  let count = 0;
  let i = 6;
  while (i + 1 < payload.length) {
    const size = payload[i];
    if (size === 0 || i + 1 + size > payload.length) return null;
    if (payload[i + 1] === JOYSTICK_TAG) {
      const tag = payload.subarray(i + 2, i + 1 + size);
      const axes = tag[0] ?? 0;
      const buttons = tag[1 + axes] ?? 0;
      const povs = tag[2 + axes + Math.ceil(buttons / 8)] ?? 0;
      if (axes + buttons + povs > 0) count++;
    }
    i += 1 + size;
  }
  return count;
}

function sameSubnet24(a: string, b: string): boolean {
  return a.slice(0, a.lastIndexOf('.')) === b.slice(0, b.lastIndexOf('.'));
}

/** The field's gateway address on a robot's network (10.TE.AM.254). */
function gatewayOf(ip: string): string {
  return `${ip.slice(0, ip.lastIndexOf('.'))}.254`;
}

/** Parse team number from 10.TE.AM.x IP. */
function teamFromIp(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4 || parts[0] !== '10') return null;
  const high = parseInt(parts[1], 10);
  const low = parseInt(parts[2], 10);
  if (isNaN(high) || isNaN(low)) return null;
  const team = high * 100 + low;
  return team > 0 && team <= 25599 ? team : null;
}
