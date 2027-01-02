import { freeThePort } from './configProblems.js';
import { problems, type ProblemInput } from './problems.js';
import { skippedInDryRunOnce } from './dryRun.js';
import net from 'net';
import dgram, { Socket } from 'dgram';
import { EventEmitter } from 'events';
import { Transform, TransformCallback } from 'stream';
import { BufferOverflowError, BufferReader, BufferWriter } from './BufferWrappers.js';
import { FIELD_CONTROL_ADDRESS, MatchSlot, StationName, Mode } from './types.js';

const DefaultTcpPort = 1750;
const DefaultUdpPort = 1160;
// Legacy NI DS control port. 1121 = official FMS: DS enters FMS control
// immediately. 1120 = offseason FMS: DS prompts the operator to approve FMS
// control first. https://frcture.readthedocs.io/en/latest/driverstation/fms_to_ds.html
// The 2027 FIRST Driver Station (SystemCore) instead advertises an ephemeral
// UDP port in its TCP handshake (0x1e) — see Ds2027TeamNumberMessage.
export const UdpSendPort = 1121;

/** Which Driver Station generation is on the other end of a DS address.
 *  - legacy: NI FRC Driver Station (roboRIO era). Handshake 0x18/0x19, control
 *    packets to fixed UDP 1121, game data as UDP tag 0x07.
 *  - ds2027: FIRST Driver Station 2027 (SystemCore). Handshake 0x1e/0x1f, the DS
 *    names its own UDP control port, game data as UDP tag 0x20.
 *  Reference: Team254/cheesy-arena field/driver_station_connection.go (PR #284). */
export type DsProtocol = 'legacy' | 'ds2027';

type TeamNumberMessage = {
  type: 0x18;
  teamNumber: number;
};

/** 2027 FIRST Driver Station handshake. The DS tells the FMS which UDP port to
 *  send control packets to (it changes on every TCP reconnect) and sends its
 *  team number as length-prefixed ASCII. flags are currently always 0. */
type Ds2027TeamNumberMessage = {
  type: 0x1e;
  teamNumber: number;
  udpPort: number;
  flags: number;
};

type WPILibVersionMessage = {
  type: 0x00;
  version: string;
};

type RIOVersionMessage = {
  type: 0x01;
  version: string;
};

type DSVersionMessage = {
  type: 0x02;
  version: string;
};

type PDPVersionMessage = {
  type: 0x03;
  version: string;
};

type PCMVersionMessage = {
  type: 0x04;
  version: string;
};

type CANJagVersionMessage = {
  type: 0x05;
  version: string;
};

type CANTalonVersionMessage = {
  type: 0x06;
  version: string;
};

type ThirdPartyDeviceVersionMessage = {
  type: 0x07;
  version: string;
};

type UsageReportMessage = {
  type: 0x15;
  teamNumber: number;
  unknown: number;
  entries: Buffer; // TODO: Parse this into a more meaningful structure
};

type CommonFlags = {
  teleOp: boolean;
  auto: boolean;
  disable: boolean;
};

type Status = {
  brownout: boolean;
  watchdog: boolean;
  ds: CommonFlags;
  robot: CommonFlags;
};

export type LogDataMessage = {
  type: 0x16;
  roundTripTime: number;
  lostPackets: number;
  /** Robot battery voltage, or undefined when the robot isn't connected to the
   *  DS (the DS then reports the 0xFFFF sentinel — see parseBatteryVoltage). */
  voltage: number | undefined;
  status: Status;
  CAN: number;
  SignalDb: number;
  bandwidth: number;
};

type ErrorAndEventDataMessage = {
  type: 0x17;
  messageCount: number;
  timestamp: number;
  unknown: Buffer;
  message: string;
};

type ChallengeResponseMessage = {
  type: 0x1b;
  response: string;
};

type DSPingMessage = {
  type: 0x1c;
};

/** 2027 DS TCP keepalive, sent every ~3 s with a single 0x00 byte. Cheesy
 *  Arena ignores it; pFMS only uses it as proof the DS is alive. */
type Ds2027KeepAliveMessage = {
  type: 0x1d;
};

export type DSMessage =
  | TeamNumberMessage
  | Ds2027TeamNumberMessage
  | WPILibVersionMessage
  | RIOVersionMessage
  | DSVersionMessage
  | PDPVersionMessage
  | PCMVersionMessage
  | CANJagVersionMessage
  | CANTalonVersionMessage
  | ThirdPartyDeviceVersionMessage
  | UsageReportMessage
  | LogDataMessage
  | ErrorAndEventDataMessage
  | ChallengeResponseMessage
  | DSPingMessage
  | Ds2027KeepAliveMessage;

/**
 * Convert the raw 16-bit battery-voltage field (fixed-point, /256) to volts.
 * A disconnected robot's DS reports 0xFFFF as a "no reading" sentinel; that
 * would otherwise decode to 255.996V and display as "256.0V". Return undefined
 * in that case so downstream telemetry omits the value rather than charting it.
 */
function parseBatteryVoltage(raw: number): number | undefined {
  // 0xFFFF is the "no reading" sentinel; an exact 0 is a frame that simply
  // didn't carry a voltage (seen during brief comms hiccups) — a connected
  // robot battery is never 0.00V. Treat both as no reading so the chart holds
  // rather than diving to 0.
  if (raw === 0xffff || raw === 0) return undefined;
  return raw / 256;
}

function byteToStatus(byte: number): Status {
  return {
    brownout: Boolean(byte & 0x80),
    watchdog: Boolean(byte & 0x40),
    ds: {
      teleOp: Boolean(byte & 0x20),
      auto: Boolean(byte & 0x10),
      disable: Boolean(byte & 0x08),
    },
    robot: {
      teleOp: Boolean(byte & 0x04),
      auto: Boolean(byte & 0x02),
      disable: Boolean(byte & 0x01),
    },
  };
}

// Unknown DS TCP message types are skipped — frames are length-prefixed, so
// parsing stays in sync. Log each new type once with its payload so it can be
// identified later (the 2027 DS keepalive 0x1d was first seen this way on
// 2026-07-17, when it raised a parse error every ~3s).
const loggedUnknownTypes = new Set<number>();

export function parseIncomingTcpMessage(data: Buffer): DSMessage | null {
  const r = new BufferReader(data);

  const type = r.readNumber(1);

  switch (type) {
    case 0x00: // WPILib version
    case 0x01: // roboRIO version
    case 0x02: // DS version
    case 0x03: // PDP version
    case 0x04: // PCM version
    case 0x05: // CANJag version
    case 0x06: // CANTalon version
    case 0x07: // Third-party device version
      return { type, version: r.readString() } as DSMessage;
    case 0x15:
      return { type, teamNumber: r.readNumber(2), unknown: r.readNumber(1), entries: r.readSlice() };
    case 0x16:
      return {
        type,
        roundTripTime: r.readNumber(1),
        lostPackets: r.readNumber(1),
        voltage: parseBatteryVoltage(r.readNumber(2)),
        status: byteToStatus(r.readNumber(1)),
        CAN: r.readNumber(1) * 2,
        SignalDb: r.readNumber(1) * 2,
        bandwidth: r.readNumber(2) / 256,
      };
    case 0x17:
      return {
        type,
        messageCount: r.readNumber(4),
        timestamp: r.readNumber(8),
        unknown: r.readSlice(8),
        message: r.readString(),
      };
    case 0x18:
      return { type, teamNumber: r.readNumber(2) };
    case 0x1e: {
      // [udpPort:2] [flags:1] [teamLen:1] [team ASCII…]
      const udpPort = r.readNumber(2);
      const flags = r.readNumber(1);
      const teamNumber = Number.parseInt(r.readString(r.readNumber(1)), 10);
      if (!Number.isInteger(teamNumber) || teamNumber < 0 || teamNumber > 0xffff || udpPort === 0) {
        console.log(`Malformed 2027 DS handshake: ${data.toString('hex')}`);
        return null;
      }
      return { type, teamNumber, udpPort, flags };
    }
    case 0x1b:
      return { type, response: r.readString() };
    case 0x1c:
    case 0x1d:
      return { type };
    default:
      if (!loggedUnknownTypes.has(type)) {
        loggedUnknownTypes.add(type);
        console.log(`Ignoring unknown DS TCP message type ${type} (0x${type.toString(16)}): ${data.toString('hex')}`);
      }
      return null;
  }
}

class ByteToObjectTransform extends Transform {
  constructor() {
    super({ readableObjectMode: true });
  }

  private unprocessed: Buffer[] = [];

  _transform(chunk: Buffer, encoding: BufferEncoding, callback: TransformCallback) {
    this.unprocessed.push(chunk);

    // Combine all chunks into a single buffer
    let buff = new BufferReader(Buffer.concat(this.unprocessed));

    try {
      while (buff.remaining >= 2) {
        const data = buff.readSizedBuffer(2);

        const parsed = parseIncomingTcpMessage(data);
        // Never push(null) — that would end the object stream
        if (parsed) this.push(parsed);
      }
    } catch (err) {
      if (err instanceof BufferOverflowError) return;
      console.error('Error parsing TCP message:', err);
    } finally {
      this.unprocessed = [buff.readSlice()];
      callback();
    }
  }
}

type FieldRadioMetrics = {
  type: 'field';
  signalStrength: number;
  bandwidthUtilization: number;
};
type CommsMetrics = {
  lostPackets: number;
  sentPackets: number;
  averageRoundTripTime: number;
};
type LaptopMetrics = {
  batteryPercent: number;
  cpuPercent: number;
};
type RobotRadioMetrics = {
  type: 'robot';
  signalStrength: number;
  bandwidthUtilization: number;
};
type PDInfo = {
  type: 'pd';
};

type Metrics = FieldRadioMetrics | CommsMetrics | LaptopMetrics | RobotRadioMetrics | PDInfo;

type Tags = Metrics[];

export type DsStatus = {
  EStop: boolean;
  AStop: boolean;
  robotComms: boolean;
  radioPing: boolean;
  rioPing: boolean;
  enabled: boolean;
  mode: Mode;
};

function byteToDsStatus(byte: number): DsStatus {
  const modeN = byte & 0x03;

  return {
    EStop: Boolean(byte & 0x80),
    AStop: Boolean(byte & 0x40),
    robotComms: Boolean(byte & 0x20),
    radioPing: Boolean(byte & 0x10),
    rioPing: Boolean(byte & 0x08),
    enabled: Boolean(byte & 0x04),
    mode: ['teleOp', 'test', 'auto'][modeN] as Mode,
  };
}

export type UdpMessage = {
  sequence: number;
  commVersion: number;
  status: DsStatus;
  /** The undecoded status byte, for diagnosing DS generations whose bit
   *  semantics differ from the NI DS. */
  rawStatus: number;
  teamNumber: number;
  /** Robot battery voltage, or undefined when the robot isn't connected to the
   *  DS (the DS then reports the 0xFFFF sentinel — see parseBatteryVoltage). */
  BatteryVoltage: number | undefined;
  tags: Tags;
};

// Log each unknown / oversized UDP status tag once with its payload so a new
// DS generation's extra tags can be identified without flooding journald.
const loggedUnknownUdpTags = new Set<number>();
const loggedTrailingUdpTags = new Set<number>();
const loggedShortUdpTags = new Set<string>();

/** Log a malformed tag once per (tag type, problem), with the whole packet. */
function logShortUdpTag(tagType: number | undefined, problem: string, buff: Buffer) {
  const key = `${tagType}|${problem}`;
  if (loggedShortUdpTags.has(key)) return;
  loggedShortUdpTags.add(key);
  const tag = tagType === undefined ? 'tags' : `tag ${tagType}`;
  console.log(`Skipping DS UDP status ${tag} (${problem}), keeping the rest of the packet: ${buff.toString('hex')}`);
}

export function parseIncomingUdpMessage(buff: Buffer): UdpMessage {
  const r = new BufferReader(buff);
  const sequence = r.readNumber(2);
  const commVersion = r.readNumber(1);
  const rawStatus = r.readNumber(1);
  const status = byteToDsStatus(rawStatus);
  const teamNumber = r.readNumber(2);
  const BatteryVoltage = parseBatteryVoltage(r.readNumber(2));
  const tags: Tags = [];

  // The header above is what the field needs (team, status). Tags are
  // extras, and a DS generation that lays one out differently must not cost
  // us the whole packet: on 2026-10-10 every status packet from team 100's
  // 2027 DS failed to parse, the field never heard it, and staff had to
  // force-ready the station. So a bad tag is logged and skipped.
  while (r.remaining > 0) {
    const size = r.readNumber(1);
    if (size === 0 || size > r.remaining) {
      logShortUdpTag(undefined, size === 0 ? 'tag size 0' : `tag size ${size}, ${r.remaining} byte(s) left`, buff);
      break;
    }

    const t = new BufferReader(r.readSlice(size));
    const tagType = t.readNumber(1);

    try {
      parseUdpTag(tagType, t, tags, buff);
    } catch (err) {
      if (!(err instanceof BufferOverflowError)) throw err;
      logShortUdpTag(tagType, `${size}-byte tag is shorter than expected`, buff);
      continue;
    }

    if (t.remaining && !loggedTrailingUdpTags.has(tagType)) {
      loggedTrailingUdpTags.add(tagType);
      console.log(`${t.remaining} trailing byte(s) in DS UDP status tag ${tagType}: ${buff.toString('hex')}`);
    }
  }

  return {
    sequence,
    commVersion,
    status,
    rawStatus,
    teamNumber,
    BatteryVoltage,
    tags,
  };
}

function parseUdpTag(tagType: number, t: BufferReader, tags: Tags, buff: Buffer) {
  switch (tagType) {
    case 0x00:
      tags.push({ type: 'field', signalStrength: t.readNumber(1), bandwidthUtilization: t.readNumber(2) });
      break;
    case 0x01:
      tags.push({
        lostPackets: t.readNumber(2),
        sentPackets: t.readNumber(2),
        averageRoundTripTime: t.readNumber(1),
      });
      break;
    case 0x02:
      tags.push({ batteryPercent: t.readNumber(1), cpuPercent: t.readNumber(1) });
      break;
    case 0x03:
      tags.push({ type: 'robot', signalStrength: t.readNumber(1), bandwidthUtilization: t.readNumber(2) });
      break;
    case 0x04:
      tags.push({ type: 'pd' });
      break;
    default:
      if (!loggedUnknownUdpTags.has(tagType)) {
        loggedUnknownUdpTags.add(tagType);
        console.log(`Unknown DS UDP status tag ${tagType} (0x${tagType.toString(16)}): ${buff.toString('hex')}`);
      }
  }
}

type Events = {
  message: [{ address: string; port: number; data: DSMessage | UdpMessage }];
  dsConnected: [{ address: string }];
  dsDisconnected: [{ address: string }];
  /** Inbound command: close all TCP connections from this DS address. The DS
   *  reconnects and re-sends its 0x18 handshake within seconds, picking up the
   *  current station-assignment answer — this is how join/leave hands the DS
   *  to the FMS (0x19 reply locks out local enable) or releases it (no reply). */
  disconnectDS: [{ address: string }];
  /** Inbound command: close every TCP connection whose handshake reported
   *  this team number, wherever it came from. For when the station has no DS
   *  address on record — a team just moved to it, or its drive session was
   *  cleared — but the DS is still holding a session with an old station
   *  assignment. 2026-09-27, match 64: 4159 was moved slot3→slot4 during
   *  setup, kept its slot3 session, never attached to slot4, and its robot
   *  never enabled. `reason` is for the log line. */
  disconnectTeam: [{ teamNumber: number; reason: string }];
};

/** The FMS server: DS events plus the UDP socket bound to 10.0.100.5:1160.
 *  Control packets MUST be sent from that socket — the 2027 DS only accepts
 *  control packets that come from the FMS address and port it talks to
 *  (Cheesy Arena shares one socket for receive and send for the same reason;
 *  pFMS sending from an ephemeral port left 5940's DS "connected" but never
 *  enabled on 2026-09-12). */
export type FmsServer = EventEmitter<Events> & {
  udpSocket: Socket;
  /** The TCP port it listens on: the one asked for, or the OS's pick for 0. */
  tcpPort: number;
  /** Stop listening and drop every DS connection — the field network went
   *  away, so 10.0.100.5 is about to. */
  close(): Promise<void>;
};

/** What an FMS server emits and accepts. */
export type FmsEvents = Events;

export async function startFMSServer({
  address = FIELD_CONTROL_ADDRESS,
  tcp = DefaultTcpPort,
  udp = DefaultUdpPort,
  resolveTeamSlot,
}: {
  address?: string;
  tcp?: number;
  udp?: number;
  /** Map a team number (and the DS's address) to its alliance slot for the
   *  TCP station-assignment reply. Return undefined to send NO reply: any
   *  reply puts the DS under FMS control and hides its Enable button —
   *  including the status-2 "not in match" reply, which every DS 26.0 takes
   *  as "connected, waiting" (2026-10-04). So only resolve stations the field
   *  is actually controlling (joined a match, held, e-stopped), or opted in via
   *  FMS_TCP_REPLY_STATIONS for testing. */
  resolveTeamSlot?: (teamNumber: number, address: string) => MatchSlot | undefined;
} = {}) {
  return new Promise<FmsServer>((resolve, reject) => {
    let udpServer: Socket;
    // Port 0 asks the OS to pick; these become its answer once bound.
    let tcpPort = tcp;
    let udpPort = udp;

    // Track active TCP connections per IP so we only emit dsDisconnected when the
    // last connection from an IP closes (avoids removing DNAT rules prematurely
    // when a DS reconnects before the old TCP connection times out).
    const tcpConnections = new Map<string, number>();
    // Live sockets per IP, so the disconnectDS command can force a re-handshake
    const socketsByAddr = new Map<string, Set<net.Socket>>();
    // The team each live socket last handshaked as, so disconnectTeam can find
    // a DS whose address the rest of pFMS has lost track of.
    const teamBySocket = new Map<net.Socket, number>();

    // Log dampening: a DS that never completes the station-assignment handshake
    // (or can't reach its station) cycles TCP every ~6s. Log the first connect,
    // then suppress reconnects within CHURN_WINDOW_MS of a close, summarizing at
    // most once per CHURN_SUMMARY_MS per address.
    const CHURN_WINDOW_MS = 30_000;
    const CHURN_SUMMARY_MS = 5 * 60_000;
    const churnByAddr = new Map<string, { lastClose: number; suppressed: number; lastReport: number }>();
    // Last handshake outcome logged per address (team, DS generation, reply
    // slot), so steady re-handshakes aren't re-logged but every change is.
    const lastLoggedHandshake = new Map<string, string>();
    // Unparseable UDP status packets per source address, and the shapes
    // (length + error) already logged with their payload. Logging only the
    // first bad packet per address hid what team 100's 2027 DS sent on
    // 2026-10-10: its first was an empty legacy-DS packet the day before, and
    // the 4000 that kept it off the field were only counted.
    const badUdpByAddr = new Map<string, number>();
    const badUdpShapesByAddr = new Map<string, Set<string>>();
    const MAX_BAD_UDP_SHAPES_PER_ADDR = 5;

    const tcpServer = net.createServer(socket => {
      const rawAddr = socket.remoteAddress || '';
      const addr = rawAddr.replace(/^::ffff:/, '');
      tcpConnections.set(addr, (tcpConnections.get(addr) ?? 0) + 1);
      let sockets = socketsByAddr.get(addr);
      if (!sockets) socketsByAddr.set(addr, (sockets = new Set()));
      sockets.add(socket);

      // Reap dead NAT'd connections — a DS that vanishes without FIN otherwise
      // stays ESTAB forever and inflates the per-address connection count.
      socket.setKeepAlive(true, 30_000);

      const now = Date.now();
      const churn = churnByAddr.get(addr);
      // Whether this connection's lifecycle gets its own log lines (suppressed for rapid reconnects)
      let logConnection = true;
      if (churn && now - churn.lastClose < CHURN_WINDOW_MS) {
        logConnection = false;
        churn.suppressed++;
        if (now - churn.lastReport >= CHURN_SUMMARY_MS) {
          const minutes = Math.max(1, Math.round((now - churn.lastReport) / 60_000));
          console.log(`DS ${addr}: ${churn.suppressed} rapid reconnects in the last ${minutes}m`);
          churn.suppressed = 0;
          churn.lastReport = now;
        }
      } else {
        console.log(`DS connected: ${addr}`);
        churnByAddr.set(addr, { lastClose: 0, suppressed: 0, lastReport: now });
      }
      emitter.emit('dsConnected', { address: addr });

      const transformer = new ByteToObjectTransform();
      socket.pipe(transformer).on('data', (obj: DSMessage) => {
        if (obj.type === 0x18 || obj.type === 0x1e) {
          // Team number handshake. Only reply with the station assignment (0x19,
          // or 0x1f for the 2027 DS) when the resolver grants one: the reply
          // puts the DS in FMS-controlled mode, locking out local enable. A DS
          // the field isn't controlling gets no reply and keeps its own
          // Enable/Disable — it retries TCP every ~8 s, which the churn
          // dampener below keeps out of the logs.
          teamBySocket.set(socket, obj.teamNumber);
          const resolved = resolveTeamSlot?.(obj.teamNumber, addr);
          if (resolved && !skippedInDryRunOnce(`assign:${addr}`, `assign ${addr}'s Driver Station a station`))
            socket.write(makeStationAssignment(obj, resolved));
          const key = `${obj.teamNumber}|${obj.type}|${resolved ?? ''}`;
          if (lastLoggedHandshake.get(addr) !== key) {
            lastLoggedHandshake.set(addr, key);
            const gen = obj.type === 0x1e ? ` (2027 DS, control UDP ${obj.udpPort}, flags ${obj.flags})` : '';
            const reply = resolved
              ? ` → assigned ${resolved} (reply 0x${obj.type === 0x1e ? '1f' : '19'})`
              : ' (no reply: local control)';
            console.log(`DS at ${addr}: team ${obj.teamNumber}${gen}${reply}`);
          }
        } else if (process.env.FMS_LOG_DS_MESSAGES) {
          // Full per-message dumps flood journald into rate-limiting (~11k
          // suppressed msgs/30s on 2026-07-17), destroying the useful logs.
          console.log('Received object from TCP stream:', obj);
        }
        emitter.emit('message', { address: rawAddr, port: tcpPort, data: obj });
      });

      socket.on('close', () => {
        teamBySocket.delete(socket);
        const s = socketsByAddr.get(addr);
        if (s) {
          s.delete(socket);
          if (s.size === 0) socketsByAddr.delete(addr);
        }
        const c = churnByAddr.get(addr);
        if (c) c.lastClose = Date.now();
        const remaining = (tcpConnections.get(addr) ?? 1) - 1;
        if (remaining <= 0) {
          tcpConnections.delete(addr);
          if (logConnection) console.log(`DS disconnected: ${addr}`);
          emitter.emit('dsDisconnected', { address: addr });
        } else {
          tcpConnections.set(addr, remaining);
          // "(N remaining)" counts SOCKETS, not Driver Stations. Team VLANs are
          // masqueraded, so a DS that vanishes without a FIN leaves its socket
          // established for ~10 min until keepalive reaps it; `ss -tino` has
          // shown sockets days old holding exactly one 0x18 frame. A high count
          // is corpses, not extra Driver Stations.
          if (logConnection) console.log(`DS connection closed: ${addr} (${remaining} remaining)`);
        }
      });

      socket.on('error', err => {
        console.error(`Error with ${socket.remoteAddress}:`, err);
      });
    });

    function error(err: any) {
      tcpServer.close();
      udpServer?.close();
      reject(err);
    }

    const emitter = new EventEmitter<Events>() as FmsServer;

    emitter.on('disconnectDS', ({ address }) => {
      const sockets = socketsByAddr.get(address);
      if (!sockets?.size) return;
      console.log(`Closing ${sockets.size} TCP connection(s) to DS ${address} to force a fresh handshake`);
      for (const socket of [...sockets]) socket.destroy();
    });

    emitter.on('disconnectTeam', ({ teamNumber, reason }) => {
      // Sockets disconnectDS just destroyed are skipped (destroy() flags them
      // synchronously), so a join that knows the DS address logs once.
      const sockets = [...teamBySocket]
        .filter(([socket, team]) => team === teamNumber && !socket.destroyed)
        .map(([socket]) => socket);
      if (!sockets.length) return;
      const addrs = [...new Set(sockets.map(s => (s.remoteAddress ?? '?').replace(/^::ffff:/, '')))].join(', ');
      console.log(
        `Closing ${sockets.length} TCP connection(s) from team ${teamNumber}'s DS (${addrs}) to force a fresh handshake: ${reason}`,
      );
      for (const socket of sockets) socket.destroy();
    });

    tcpServer.on('error', error);

    tcpServer.listen(tcp, address, () => {
      tcpPort = (tcpServer.address() as net.AddressInfo).port;
      emitter.tcpPort = tcpPort;
      console.log(`FMS server listening on TCP ${address}:${tcpPort}`);
      udpServer = dgram.createSocket('udp4');
      emitter.udpSocket = udpServer;

      udpServer.on('message', (msg, rinfo) => {
        if (process.env.FMS_LOG_DS_MESSAGES) {
          console.log(`UDP message from ${rinfo.address}:${rinfo.port}:`, msg.toString('hex'));
        }

        let message: UdpMessage;
        try {
          message = parseIncomingUdpMessage(msg);
        } catch (err) {
          // A DS generation we don't fully understand must not take the FMS
          // down. Log each new shape of bad packet per address with its payload.
          const bad = badUdpByAddr.get(rinfo.address) ?? 0;
          badUdpByAddr.set(rinfo.address, bad + 1);
          let shapes = badUdpShapesByAddr.get(rinfo.address);
          if (!shapes) badUdpShapesByAddr.set(rinfo.address, (shapes = new Set()));
          const shape = `${msg.length}|${(err as Error).message}`;
          if (!shapes.has(shape) && shapes.size < MAX_BAD_UDP_SHAPES_PER_ADDR) {
            shapes.add(shape);
            console.log(
              `Unparseable DS UDP status from ${rinfo.address}:${rinfo.port} (${(err as Error).message}, ${msg.length} bytes): ${msg.toString('hex')}`,
            );
          } else if (bad % 1000 === 0) {
            console.log(`Unparseable DS UDP status from ${rinfo.address}: ${bad} so far`);
          }
          return;
        }

        emitter.emit('message', { address: rinfo.address, port: udpPort, data: message });
      });

      udpServer.on('error', error);

      udpServer.bind(udp, address, () => {
        udpPort = udpServer.address().port;
        console.log(`UDP server listening on ${address}:${udpPort}`);

        tcpServer.removeListener('error', error);
        udpServer.removeListener('error', error);
        const died = (err: Error) => {
          console.error('FMS server error:', err);
          error(err);
          fmsDown(err.message, {
            steps: ['Restart pFMS. Robots stay connected while it restarts.'],
            actions: [{ kind: 'restart' }],
          });
        };
        tcpServer.on('error', died);
        udpServer.on('error', died);
        problems.clear('fms-server');
        emitter.close = () =>
          new Promise<void>(done => {
            for (const sockets of socketsByAddr.values()) for (const socket of sockets) socket.destroy();
            try {
              udpServer.close();
            } catch {
              // already closed (a send socket handed back by the match engine)
            }
            tcpServer.close(() => done());
          });
        resolve(emitter);
      });
    });
  });
}

export async function runFMS(options: Parameters<typeof startFMSServer>[0] = {}) {
  return startFMSServer(options).catch(err => {
    if ('code' in err && 'address' in err && err.code === 'EADDRNOTAVAIL') {
      // The field network is down, which is shown as its own problem.
      problems.clear('fms-server');
      console.log(`Bind to ${err.address} to enable FMS server`);
      return;
    }
    console.log('Failed to start FMS server:');
    console.log(err);
    const udp = (err as NodeJS.ErrnoException)?.syscall === 'bind';
    fmsDown(err instanceof Error ? err.message : String(err), {
      ...freeThePort(
        err,
        udp ? 'UDP' : 'TCP',
        udp ? (options.udp ?? DefaultUdpPort) : (options.tcp ?? DefaultTcpPort),
        'another field system: the FMS, Cheesy Arena, or a second pFMS',
      ),
      note: 'pFMS tries again every 30 seconds.',
    });
  });
}

function fmsDown(why: string, fix: Pick<ProblemInput, 'steps' | 'command' | 'actions' | 'note'>): void {
  problems.raise('fms-server', {
    severity: 'critical',
    title: "Driver Stations can't connect to the field",
    detail: `Matches can't run, and pFMS can't stop or hold a robot through its Driver Station. The error: ${why}`,
    ...fix,
    teams: "Your Driver Station can't connect to the field right now, so matches can't run until staff fix it.",
  });
}

export class Control {
  constructor(
    public eStop: boolean,
    public enabled: boolean,
    public mode: Mode,
  ) {}
  get bits() {
    return (this.eStop ? 0x80 : 0) | (this.enabled ? 0x04 : 0) | ['teleOp', 'test', 'auto'].indexOf(this.mode);
  }
}

type TournamentLevel = 'Match Test' | 'Practice' | 'Qualification' | 'Playoff';

/** Tags sent from FMS to DS (different from DS→FMS metrics tags). */
export type OutboundTag = { type: 'gameData'; data: string };

type DsPacket = {
  sequence: number;
  control: Control;
  /** Match position (red1-blue3), NOT physical station name (slot1-slot6). */
  allianceStation: MatchSlot;
  tournamentLevel: TournamentLevel;
  matchNumber: number;
  playNumber: number;
  matchTime: Date;
  remainingTime: number;
  tags: OutboundTag[];
  /** Which DS generation the packet is for — selects the game data tag id. */
  protocol?: DsProtocol;
};

function allianceStationFromName(station: MatchSlot): number {
  return ['red1', 'red2', 'red3', 'blue1', 'blue2', 'blue3'].indexOf(station);
}

/**
 * Station-assignment reply to a DS team-number handshake. Status 0 = accepted.
 *  - legacy 0x18 → 0x19: [size:2=3] [0x19] [station] [status]
 *  - 2027   0x1e → 0x1f: [size:2=6] [0x1f] [station] [status] [flags] [team:2]
 * flags bit0 = "lite" (DS asks the operator before handing control to the
 * FMS). Left clear: pFMS asserts control the same way the official FMS does.
 */
export function makeStationAssignment(handshake: TeamNumberMessage | Ds2027TeamNumberMessage, slot: MatchSlot): Buffer {
  const station = allianceStationFromName(slot);
  if (handshake.type === 0x18) return Buffer.from([0x00, 0x03, 0x19, station, 0]);
  const team = handshake.teamNumber;
  return Buffer.from([0x00, 0x06, 0x1f, station, 0, 0, (team >> 8) & 0xff, team & 0xff]);
}

function tournamentLevelToByte(level: TournamentLevel): number {
  return ['Match Test', 'Practice', 'Qualification', 'Playoff'].indexOf(level);
}

function dateToBuffer(date: Date): Buffer {
  const buff = new BufferWriter(Buffer.allocUnsafe(10));
  buff.writeNumber(4, date.getMilliseconds() * 1000);
  buff.writeNumber(1, date.getSeconds());
  buff.writeNumber(1, date.getMinutes());
  buff.writeNumber(1, date.getHours());
  buff.writeNumber(1, date.getDate());
  buff.writeNumber(1, date.getMonth());
  buff.writeNumber(1, date.getFullYear() - 1900);
  return buff.buffer;
}

/** The 2027 DS reads at most this many game data characters (per Cheesy Arena). */
const Ds2027GameDataMaxBytes = 8;

function makeTagsBuffers(tags: OutboundTag[], protocol: DsProtocol): Buffer[] {
  const buffers: Buffer[] = [];
  for (const tag of tags) {
    if (tag.type === 'gameData') {
      let data = Buffer.from(tag.data, 'utf-8');
      if (protocol === 'ds2027') data = data.subarray(0, Ds2027GameDataMaxBytes);
      // Format: [size] [tag_id] [data...]
      // size includes the tag_id byte. Tag id 0x07 for the legacy DS, 0x20 for the 2027 DS.
      const header = Buffer.alloc(2);
      header[0] = data.length + 1; // size = tag_id + data
      header[1] = protocol === 'ds2027' ? 0x20 : 0x07;
      buffers.push(header, data);
    }
  }
  return buffers;
}

export function makeDSPacket(data: DsPacket): Buffer {
  const main = new BufferWriter(Buffer.allocUnsafe(22));

  const CommVersion = 0x00;
  const Request = 0x00;

  main.writeNumber(2, data.sequence);
  main.writeNumber(1, CommVersion);
  main.writeNumber(1, data.control.bits);
  main.writeNumber(1, Request);
  main.writeNumber(1, allianceStationFromName(data.allianceStation));
  main.writeNumber(1, tournamentLevelToByte(data.tournamentLevel));
  main.writeNumber(2, data.matchNumber);
  main.writeNumber(1, data.playNumber);
  main.writeBuffer(dateToBuffer(data.matchTime));
  main.writeNumber(2, data.remainingTime);

  if (main.remaining) throw new Error(`Main buffer has ${main.remaining} bytes remaining`);

  return Buffer.concat([main.buffer, ...makeTagsBuffers(data.tags, data.protocol ?? 'legacy')]);
}
