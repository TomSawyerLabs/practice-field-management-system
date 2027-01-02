/**
 * mDNS reflector — bridges mDNS queries/responses between the main network
 * (where team laptops live) and per-team VLAN interfaces (where robots live).
 *
 * Traffic is one-directional per type:
 *   Queries:   main network → team VLAN  (laptops looking up robots)
 *   Responses: team VLAN → the laptop that asked  (robots answering)
 *
 * Query routing uses the laptop's route preference to pick the VLAN. That
 * preference is set by driving a station, by the DS↔FMS handshake, or by the
 * subnet scanner when conntrack shows the laptop talking to a team subnet —
 * a laptop nobody can place gets nothing forwarded. Because the VLAN is
 * chosen per laptop, ALL .local names work (roboRIO, Limelight, PhotonVision,
 * radio, etc.) without parsing team numbers out of hostnames.
 *
 * Responses are never multicast back out. Every team's radio is `radio.local`
 * (and every Limelight `limelight.local`), so flooding the answers to the
 * laptop networks made six robots fight over one name in every laptop's cache.
 * Instead each forwarded question is remembered for a few seconds, and an
 * answer from a VLAN is sent unicast only to the laptop(s) whose open question
 * it answers. Unsolicited announcements are dropped.
 *
 * The robot side is one socket per station, pinned to that station's bridge
 * (src/mdnsSocket.ts, a native addon): a query leaves by the laptop's
 * station's bridge only, and an answer is known to come from that station's
 * robot. A team running two robots has the same address on two bridges,
 * which is why the bridge can't be chosen by address (1967, 2026-10-12).
 * Forwarded queries ask for multicast answers (the QU bit is cleared): a
 * unicast one would go to the gateway address, and the drive session's DNAT
 * would hand it to the DS laptop.
 *
 * The laptop side is one ordinary socket on :5353. It ignores anything from
 * a team subnet on the field (the station sockets have it), and never
 * receives its own packets (multicast loopback off).
 *
 * This is an optional feature on a process that runs the field, and nothing
 * above it catches an exception, so nothing here may throw. A socket that
 * can't open or join yet (a host booting before its network is ready: no
 * default route means ENODEV, 2026-10-30) is logged and retried until it can.
 */
import { problems } from './problems.js';
import { badSetting, freeThePort, howToChange } from './configProblems.js';
import dgram from 'node:dgram';
import { mdnsSocketUnavailable, openInterfaceSocket, type InterfaceSocket } from './mdnsSocket.js';
import type { MdnsLookupLog } from './mdnsLookupLog.js';
import {
  MdnsActivity,
  MdnsDropReason,
  MdnsQuestion,
  MdnsResolvedName,
  StationMdnsActivity,
  StationName,
  StationNameList,
} from './types.js';

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

// ── DNS packet parsing (minimal) ────────────────────────────────────

/**
 * Read a DNS name from the packet at the given offset, handling label
 * compression pointers (RFC 1035 §4.1.4).
 */
function readDnsName(buf: Buffer, offset: number): { name: string; bytesRead: number } {
  const labels: string[] = [];
  let pos = offset;
  let bytesRead = 0;
  let jumped = false;
  let jumps = 0;

  while (pos < buf.length) {
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) bytesRead += 1;
      break;
    }

    // Compression pointer: top 2 bits set → remaining 14 bits are an offset
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const pointer = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) bytesRead += 2;
      if (++jumps > 8) return { name: '', bytesRead }; // pointer loop
      pos = pointer;
      jumped = true;
      continue;
    }

    // Regular label: 1-byte length prefix followed by that many ASCII bytes
    if (pos + 1 + len > buf.length) break;
    labels.push(buf.subarray(pos + 1, pos + 1 + len).toString('ascii'));
    pos += 1 + len;
    if (!jumped) bytesRead += 1 + len;
  }

  return { name: labels.join('.'), bytesRead };
}

const RECORD_TYPES: Record<number, string> = {
  1: 'A',
  12: 'PTR',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  47: 'NSEC',
  255: 'ANY',
};

/** Extract every question from an mDNS packet (header is 12 bytes): its name,
 *  record type, and whether it asks for a unicast answer (the QU bit). */
export function parseQuestions(buf: Buffer): MdnsQuestion[] {
  if (buf.length < 12) return [];
  const qdCount = buf.readUInt16BE(4);
  const questions: MdnsQuestion[] = [];
  let offset = 12;

  for (let i = 0; i < qdCount && offset < buf.length; i++) {
    const { name, bytesRead } = readDnsName(buf, offset);
    const typeAt = offset + bytesRead;
    if (name && typeAt + 4 <= buf.length) {
      const type = buf.readUInt16BE(typeAt);
      questions.push({
        name,
        type: RECORD_TYPES[type] ?? `TYPE${type}`,
        qu: (buf.readUInt16BE(typeAt + 2) & 0x8000) !== 0,
      });
    }
    offset = typeAt + 4; // QTYPE (2) + QCLASS (2)
  }

  return questions;
}

/** Extract answer records from an mDNS packet, including A record IPs. */
function parseAnswerRecords(buf: Buffer): { name: string; resolvedIp?: string }[] {
  if (buf.length < 12) return [];
  const qdCount = buf.readUInt16BE(4);
  const anCount = buf.readUInt16BE(6);
  const records: { name: string; resolvedIp?: string }[] = [];

  // Skip past question section
  let offset = 12;
  for (let i = 0; i < qdCount && offset < buf.length; i++) {
    const { bytesRead } = readDnsName(buf, offset);
    offset += bytesRead + 4;
  }

  // Read answer records
  for (let i = 0; i < anCount && offset < buf.length; i++) {
    const { name, bytesRead } = readDnsName(buf, offset);
    offset += bytesRead;
    if (offset + 10 > buf.length) break;
    const type = buf.readUInt16BE(offset);
    const rdLength = buf.readUInt16BE(offset + 8);
    let resolvedIp: string | undefined;
    // A record: TYPE=1, RDLENGTH=4 → 4 bytes of IPv4
    if (type === 1 && rdLength === 4 && offset + 14 <= buf.length) {
      resolvedIp = `${buf[offset + 10]}.${buf[offset + 11]}.${buf[offset + 12]}.${buf[offset + 13]}`;
    }
    offset += 10 + rdLength;
    if (name) records.push({ name, resolvedIp });
  }

  return records;
}

// ── mDNS name condensing ────────────────────────────────────────────

/**
 * Split an mDNS name into hostname + optional service type.
 *
 * Examples:
 *   "roborio-846-frc._ni-rt._tcp.local" → { hostname: "roborio-846-frc.local", service: "_ni-rt._tcp" }
 *   "_services._dns-sd._udp.local"      → { hostname: "_services._dns-sd._udp.local" }  (no host prefix)
 *   "roborio-846-frc.local"             → { hostname: "roborio-846-frc.local" }
 *
 * A service suffix is detected when a label starting with '_' appears
 * after at least one non-underscore label.
 */
function splitMdnsName(name: string): { hostname: string; service?: string } {
  // Strip .local suffix for processing, re-add at end
  const stripped = name.replace(/\.local\.?$/i, '');
  const labels = stripped.split('.');

  // Find the first label starting with '_' — everything from there is the service
  const serviceIdx = labels.findIndex(l => l.startsWith('_'));
  if (serviceIdx <= 0) {
    // No service suffix, or the name starts with _ (pure service query)
    return { hostname: name.toLowerCase() };
  }

  const host = labels.slice(0, serviceIdx).join('.') + '.local';
  const service = labels.slice(serviceIdx).join('.');
  return { hostname: host.toLowerCase(), service };
}

// ── IP exclusion list ───────────────────────────────────────────────

type IpMatcher = (ip: number) => boolean;

/** What every mDNS problem has in common. */
const ROBOT_NAMES = {
  severity: 'warning',
  after: 60_000,
  title: "Robots can't be found by name",
} as const;
const NO_ROBOT_NAMES = "Names like roborio-1234-frc.local don't work from laptops on the field network.";

/**
 * Parse a comma-separated list of IP exclusions into matchers.
 * Supported formats:
 *   "10.20.0.1"        — single IP
 *   "10.20.0.0/24"     — CIDR range
 *   "10.20.0.1-50"     — last-octet range (10.20.0.1 through 10.20.0.50)
 */
function parseExcludeList(raw: string): IpMatcher[] {
  const matchers: IpMatcher[] = [];
  const bad: string[] = [];
  for (const entry of raw.split(/[,\s]+/).filter(Boolean)) {
    // CIDR: "10.20.0.0/24"
    const cidrMatch = entry.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);
    if (cidrMatch) {
      const prefix = parseInt(cidrMatch[2], 10);
      if (prefix < 0 || prefix > 32) {
        bad.push(entry);
        continue;
      }
      const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      const network = (ipToNumber(cidrMatch[1]) & mask) >>> 0;
      matchers.push((ip: number) => (ip & mask) >>> 0 === network);
      continue;
    }

    // Last-octet range: "10.20.0.1-50"
    const rangeMatch = entry.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/);
    if (rangeMatch) {
      const base = ipToNumber(rangeMatch[1] + '.0') >>> 0;
      const lo = parseInt(rangeMatch[2], 10);
      const hi = parseInt(rangeMatch[3], 10);
      if (lo > hi || lo > 255 || hi > 255) {
        bad.push(entry);
        continue;
      }
      const start = (base | lo) >>> 0;
      const end = (base | hi) >>> 0;
      matchers.push((ip: number) => ip >= start && ip <= end);
      continue;
    }

    // Single IP: "10.20.0.1"
    if (/^\d+\.\d+\.\d+\.\d+$/.test(entry)) {
      const exact = ipToNumber(entry);
      matchers.push((ip: number) => ip === exact);
      continue;
    }

    bad.push(entry);
  }
  if (bad.length > 0) {
    badSetting(
      'MDNS_EXCLUDE_REQUESTERS',
      raw,
      `but this part isn't an address, a network like 10.20.0.0/24, or a range like 10.20.0.1-50: ${bad.join(', ')}.`,
      'Those devices are not left out.',
    );
  }
  return matchers;
}

function ipToNumber(ip: string): number {
  const parts = ip.split('.');
  return (
    ((parseInt(parts[0]) << 24) | (parseInt(parts[1]) << 16) | (parseInt(parts[2]) << 8) | parseInt(parts[3])) >>> 0
  );
}

function isExcluded(ip: string, matchers: IpMatcher[]): boolean {
  if (matchers.length === 0) return false;
  const num = ipToNumber(ip);
  return matchers.some(m => m(num));
}

// ── Open questions ──────────────────────────────────────────────────

/** How long a forwarded question stays open for answers. Responders answer
 *  within tens of milliseconds; a client re-asks itself after about a second
 *  if nothing came back, so anything older is stale, not late. */
const PENDING_QUERY_TTL_MS = 3_000;

/** Where an answer has to go: the laptop, the port it asked from, and its
 *  query ID (only meaningful for legacy one-shot queries from other ports). */
export interface Requester {
  address: string;
  port: number;
  id: number;
}

interface PendingEntry extends Requester {
  /** Where the question went (stationScope). */
  scope: string;
  expires: number;
  /** An answer has been sent back for it. */
  answered: boolean;
}

/** A question that aged out with no answer. */
export interface UnansweredQuery {
  name: string;
  address: string;
  port: number;
  scope: string;
}

/** Scope of a question forwarded to a station's robot. */
export const stationScope = (station: StationName) => `station:${station}`;

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\.$/, '');
}

/**
 * Questions forwarded to a VLAN that have not aged out, keyed by name, so an
 * answer can be routed back to exactly the laptop(s) that asked for it.
 */
export class PendingQueries {
  private byName = new Map<string, PendingEntry[]>();

  constructor(private readonly ttlMs = PENDING_QUERY_TTL_MS) {}

  add(names: string[], scope: string, requester: Requester, now = Date.now()): void {
    const expires = now + this.ttlMs;
    for (const raw of names) {
      const name = normalizeName(raw);
      const entries = this.byName.get(name) ?? [];
      this.noteExpired(name, entries, now);
      // A re-ask from the same laptop replaces its earlier entry rather than stacking
      const kept = entries.filter(
        e => e.expires > now && !(e.address === requester.address && e.port === requester.port && e.scope === scope),
      );
      kept.push({ ...requester, scope, expires, answered: false });
      this.byName.set(name, kept);
    }
  }

  /** Laptops with an open question for any of `names` in `scope` — one per laptop:port. */
  match(names: string[], scope: string, now = Date.now()): Requester[] {
    const seen = new Map<string, Requester>();
    for (const raw of names) {
      const name = normalizeName(raw);
      const entries = this.byName.get(name);
      if (!entries) continue;
      this.noteExpired(name, entries, now);
      const live = entries.filter(e => e.expires > now);
      if (live.length === 0) this.byName.delete(name);
      else if (live.length !== entries.length) this.byName.set(name, live);
      for (const e of live) {
        if (e.scope !== scope) continue;
        e.answered = true;
        const key = `${e.address}:${e.port}`;
        if (!seen.has(key)) seen.set(key, { address: e.address, port: e.port, id: e.id });
      }
    }
    return [...seen.values()];
  }

  /** Drop everything that has aged out (the match path prunes lazily; this is
   *  for the timer). Returns the questions that aged out with no answer since
   *  the last call, including ones `add` or `match` pruned. */
  prune(now = Date.now()): UnansweredQuery[] {
    for (const [name, entries] of this.byName) {
      this.noteExpired(name, entries, now);
      const live = entries.filter(e => e.expires > now);
      if (live.length === 0) this.byName.delete(name);
      else if (live.length !== entries.length) this.byName.set(name, live);
    }
    const unanswered = this.expiredUnanswered;
    this.expiredUnanswered = [];
    return unanswered;
  }

  /** Questions that aged out unanswered since the last prune, wherever they were dropped. */
  private expiredUnanswered: UnansweredQuery[] = [];

  private noteExpired(name: string, entries: PendingEntry[], now: number): void {
    for (const e of entries) {
      if (e.expires <= now && !e.answered) {
        e.answered = true; // reported once
        this.expiredUnanswered.push({ name, address: e.address, port: e.port, scope: e.scope });
      }
    }
  }

  get size(): number {
    let n = 0;
    for (const entries of this.byName.values()) n += entries.length;
    return n;
  }
}

/** Copy of `packet` with the DNS header ID replaced — a legacy one-shot querier
 *  (anything not asking from port 5353) matches answers to questions by ID,
 *  while multicast responders always send ID 0. */
export function withDnsId(packet: Buffer, id: number): Buffer {
  const copy = Buffer.from(packet);
  copy.writeUInt16BE(id & 0xffff, 0);
  return copy;
}

/** An answer as `target` expects it: a full mDNS client (asking from 5353)
 *  wants ID 0, a legacy one-shot querier the ID it sent. One forwarded query
 *  can stand for several laptops' questions, so the ID is set per laptop. */
export function answerFor(packet: Buffer, target: Requester): Buffer {
  const id = target.port === MDNS_PORT ? 0 : target.id;
  return packet.readUInt16BE(0) === id ? packet : withDnsId(packet, id);
}

/** Copy of a query with the unicast-response ("QU") bit cleared in every
 *  question, so responders answer by multicast. A malformed question
 *  section is left as it is from that point on. */
export function withoutUnicastResponse(packet: Buffer): Buffer {
  if (packet.length < 12) return packet;
  const copy = Buffer.from(packet);
  const qdCount = copy.readUInt16BE(4);
  let offset = 12;
  for (let i = 0; i < qdCount && offset < copy.length; i++) {
    const { bytesRead } = readDnsName(copy, offset);
    const classAt = offset + bytesRead + 2;
    if (bytesRead === 0 || classAt + 2 > copy.length) break;
    copy.writeUInt16BE(copy.readUInt16BE(classAt) & 0x7fff, classAt);
    offset = classAt + 2;
  }
  return copy;
}

// ── Team IP helpers ─────────────────────────────────────────────────

/** Derive a team number from a 10.te.am.x source IP, or null if not a valid team VLAN IP. */
function ipToTeam(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4 || parts[0] !== '10') return null;
  const te = parseInt(parts[1], 10);
  const am = parseInt(parts[2], 10);
  if (isNaN(te) || isNaN(am) || am > 99) return null;
  const team = te * 100 + am;
  return team > 0 ? team : null;
}

// ── MdnsReflector ───────────────────────────────────────────────────

/** An answer waiting to go back to a laptop. */
type Outbound = { packet: Buffer; address: string; port: number; label: string };

/** A station's pinned socket, or why it couldn't be opened (retried later). */
type StationSocket =
  | { kind: 'open'; ifname: string; socket: InterfaceSocket }
  | { kind: 'failed'; ifname: string; at: number };

/** How long before a station socket that failed to open is tried again. */
const REOPEN_AFTER_MS = 30_000;

export class MdnsReflector {
  private socket: dgram.Socket | null = null;
  /** Multicast joins still to make on the shared socket, by interface IP;
   *  undefined is the default interface. Retried with the timer. */
  private unjoined = new Set<string | undefined>();
  /** Teams with a station on the field (rebuilt in refreshMemberships). A
   *  packet from one of their subnets on the shared socket is the robot
   *  side: its station's socket handles it. */
  private activeTeams = new Set<number>();
  private stationSockets = new Map<StationName, StationSocket>();
  /** Per-station counters and recent names for reflected packets */
  private counters = new Map<StationName, StationMdnsActivity>();
  /** IPs/ranges to exclude from requester tracking */
  private readonly excludedRequesters: IpMatcher[];

  /** Answers go out one at a time (see flushSendQueue). */
  private sendQueue: Outbound[] = [];
  private sendInFlight = false;
  /** Questions forwarded to a VLAN and still waiting for their answers. */
  private readonly pending = new PendingQueries();
  private pruneTimer: NodeJS.Timeout | null = null;
  private unavailableLogged = false;

  constructor(
    private readonly getTeamForStation: (station: StationName) => number | null,
    private readonly getStationForRequester: (ip: string) => StationName | null,
    /** The bridge interface of a station ("br-slot1"). */
    private readonly bridgeOf: (station: StationName) => string,
    excludeRequesters?: string,
    /** Additional interface IPs to join multicast on (e.g. guest WiFi VLAN). */
    private readonly listenInterfaces: string[] = [],
    /** Opens a station's pinned socket; the native addon in production. */
    private readonly openSocket: typeof openInterfaceSocket = openInterfaceSocket,
    /** Where each lookup's fate is written (src/mdnsLookupLog.ts). */
    private readonly lookupLog?: Pick<MdnsLookupLog, 'record'>,
  ) {
    this.excludedRequesters = excludeRequesters ? parseExcludeList(excludeRequesters) : [];
    if (this.excludedRequesters.length > 0) {
      console.log(`mDNS: excluding requesters matching ${excludeRequesters}`);
    }
  }

  /** Get the current activity state for broadcasting to clients. */
  getActivity(): MdnsActivity {
    const stations: MdnsActivity['stations'] = {};
    for (const [station, activity] of this.counters) {
      stations[station] = { ...activity, recentNames: [...activity.recentNames] };
    }
    return { type: 'mdnsActivity', stations };
  }

  start(): void {
    if (this.pruneTimer) return;

    this.openLaptopSocket();
    this.pruneTimer = setInterval(() => {
      this.logUnanswered(this.pending.prune());
      this.retryLaptopSocket();
      this.reopenFailedSockets();
    }, PENDING_QUERY_TTL_MS);
    this.pruneTimer.unref();
  }

  stop(): void {
    if (this.socket) {
      this.closeLaptopSocket(this.socket);
      this.socket = null;
    }
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.unjoined.clear();
    for (const station of [...this.stationSockets.keys()]) this.closeStationSocket(station);
    this.activeTeams.clear();
    this.sendQueue.length = 0;
    this.sendInFlight = false;
    console.log('mDNS reflector stopped');
  }

  /** Call when station config changes (and after the bridges are up): opens,
   *  keeps or closes each station's pinned socket. */
  refreshMemberships(): void {
    if (!this.socket) return;

    this.activeTeams.clear();
    for (const station of StationNameList) {
      const team = this.getTeamForStation(station);
      if (team === null) {
        this.closeStationSocket(station);
        this.counters.delete(station);
        continue;
      }
      this.activeTeams.add(team);
      const ifname = this.bridgeOf(station);
      const have = this.stationSockets.get(station);
      if (have?.kind === 'open' && have.ifname === ifname) continue;
      this.closeStationSocket(station);
      this.openStationSocket(station, ifname);
    }
    for (const [station, entry] of this.counters) {
      if (entry.team !== this.getTeamForStation(station)) this.counters.delete(station);
    }
  }

  // ── The laptop side: opening the shared socket ─────────────────────

  /** The laptop side: queries from team laptops arrive here, and answers go
   *  back to them from here (unicast, from :5353 on their own subnet). */
  private openLaptopSocket({ quiet = false } = {}): void {
    let socket: dgram.Socket | undefined;
    let bound = false;
    const failed = (err: unknown) => {
      if (socket && this.socket !== socket) return; // stopped meanwhile
      if (socket) this.closeLaptopSocket(socket);
      this.socket = null;
      this.unjoined.clear();
      if (!quiet) console.warn(`mDNS: can't open port ${MDNS_PORT} (${(err as Error).message}) — retrying`);
      problems.raise('mdns:port', {
        ...ROBOT_NAMES,
        detail: `${NO_ROBOT_NAMES} pFMS can't use UDP port ${MDNS_PORT}: ${(err as Error).message}`,
        ...freeThePort(err, 'UDP', MDNS_PORT, 'avahi-daemon'),
        note: 'pFMS keeps trying.',
      });
    };

    try {
      const opened = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      socket = opened;

      opened.on('error', err => {
        // Before the bind completes this is the bind failing: nothing else
        // would ever bring the socket back.
        if (bound) console.error('mDNS reflector error:', err);
        else failed(err);
      });

      opened.on('message', (msg, rinfo) => {
        this.guarded('a laptop packet', () => this.handleLaptopPacket(msg, rinfo));
      });

      this.socket = opened;
      opened.bind(MDNS_PORT, () => {
        bound = true;
        if (this.socket !== opened) return; // stopped while binding
        try {
          opened.setMulticastLoopback(false);
          opened.setMulticastTTL(255); // mDNS spec requires TTL=255
          opened.setTTL(255); // same for the unicast answers we hand back to laptops
        } catch (err) {
          failed(err);
          return;
        }

        problems.clear('mdns:port');

        // The default interface (main network), and any others (e.g. guest
        // WiFi VLAN) so we receive mDNS queries from laptops on those networks.
        this.unjoined = new Set([undefined, ...this.listenInterfaces]);
        this.joinMulticast(opened);

        console.log('mDNS reflector started on port', MDNS_PORT);
        this.refreshMemberships();
      });
    } catch (err) {
      failed(err);
    }
  }

  /** Make the joins still outstanding. A join that fails doesn't hold up the
   *  others, or the robot side. */
  private joinMulticast(socket: dgram.Socket, { quiet = false } = {}): void {
    for (const ip of [...this.unjoined]) {
      const where = ip ?? 'the default interface';
      try {
        socket.addMembership(MDNS_ADDR, ip);
        this.unjoined.delete(ip);
        if (ip || quiet) console.log(`mDNS: listening on ${where}`);
      } catch (err) {
        // EADDRINUSE: already joined there, as when a listed address is the
        // default interface's own.
        if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') this.unjoined.delete(ip);
        else if (!quiet) console.warn(`mDNS: can't join multicast on ${where} (${(err as Error).message}) — retrying`);
      }
    }
    const listed = [...this.unjoined].filter(ip => ip !== undefined);
    problems.set(
      'mdns:join',
      this.unjoined.size === 0
        ? null
        : {
            ...ROBOT_NAMES,
            detail:
              `${NO_ROBOT_NAMES} ` +
              (listed.length > 0
                ? `MDNS_LISTEN_INTERFACES lists ${listed.join(', ')}, and this computer can't listen there.`
                : "This computer can't listen on its main network."),
            ...(listed.length > 0
              ? howToChange('MDNS_LISTEN_INTERFACES')
              : {
                  steps: ["Check that the pFMS computer is connected to the laptops' network."],
                  note: 'pFMS keeps trying.',
                }),
          },
    );
  }

  /** Whatever didn't work at startup may work now the network has come up. */
  private retryLaptopSocket(): void {
    if (this.socket) this.joinMulticast(this.socket, { quiet: true });
    else this.openLaptopSocket({ quiet: true });
  }

  private closeLaptopSocket(socket: dgram.Socket): void {
    this.guarded('closing the socket', () => socket.close());
  }

  /** Socket callbacks have nothing above them: anything thrown in one would
   *  end the process. */
  private guarded(what: string, handle: () => void): void {
    try {
      handle();
    } catch (err) {
      console.error(`mDNS: failed at ${what}:`, err);
    }
  }

  // ── The robot side: one pinned socket per station ──────────────────

  private openStationSocket(station: StationName, ifname: string, { quiet = false } = {}): void {
    try {
      const socket = this.openSocket(ifname, MDNS_PORT, (data, address) =>
        this.guarded(`a packet from ${station}`, () => this.handleRobotPacket(station, data, address)),
      );
      this.stationSockets.set(station, { kind: 'open', ifname, socket });
      console.log(`mDNS: ${station} uses its own socket on ${ifname} (ifindex ${socket.ifindex})`);
    } catch (err) {
      this.stationSockets.set(station, { kind: 'failed', ifname, at: Date.now() });
      const msg = (err as Error).message;
      if (mdnsSocketUnavailable()) {
        // No addon: no robot-side mDNS at all. Say so once, loudly.
        if (!this.unavailableLogged) console.error(`mDNS: robot networks unreachable — ${msg}`);
        this.unavailableLogged = true;
        problems.raise('mdns:addon', {
          ...ROBOT_NAMES,
          detail: `${NO_ROBOT_NAMES} A part of pFMS is missing: ${msg}`,
          steps: [`Run the command below on the pFMS computer, in ${process.cwd()}.`, 'Restart pFMS.'],
          command: 'bun run fetch-native',
          actions: [{ kind: 'restart' }],
        });
      } else if (!quiet) {
        // The bridge isn't up yet (cold start), most likely: retried.
        console.warn(`mDNS: can't open a socket on ${ifname} for ${station} (${msg}) — retrying`);
      }
    }
  }

  private closeStationSocket(station: StationName): void {
    const entry = this.stationSockets.get(station);
    this.stationSockets.delete(station);
    if (entry?.kind === 'open') this.guarded(`closing ${station}'s socket`, () => entry.socket.close());
  }

  private reopenFailedSockets(now = Date.now()): void {
    for (const [station, entry] of [...this.stationSockets]) {
      if (entry.kind !== 'failed' || now - entry.at < REOPEN_AFTER_MS) continue;
      if (this.getTeamForStation(station) === null) {
        this.stationSockets.delete(station);
        continue;
      }
      this.openStationSocket(station, entry.ifname, { quiet: true });
    }
  }

  /** A packet on a station's bridge: an answer goes to the laptop(s) whose
   *  question was forwarded to this station; anything else is dropped. */
  private handleRobotPacket(station: StationName, msg: Buffer, address: string): void {
    if (msg.length < 12 || (msg[2] & 0x80) === 0) return; // robots' own queries
    const team = this.getTeamForStation(station);
    if (team === null) return;
    const records = parseAnswerRecords(msg);
    const targets = this.pending.match(
      records.map(r => r.name),
      stationScope(station),
    );
    if (targets.length === 0) return; // an announcement nobody asked for
    const names: MdnsResolvedName[] = records.map(r => ({ name: r.name.toLowerCase(), resolvedIp: r.resolvedIp }));
    this.incrementCounter(station, team, 'responsesForwarded', names);
    this.lookupLog?.record({
      t: Date.now(),
      kind: 'answered',
      station,
      team,
      from: address,
      records: names,
      to: targets.map(t => `${t.address}:${t.port}`),
    });
    for (const target of targets) {
      this.enqueueSend({
        packet: answerFor(msg, target),
        address: target.address,
        port: target.port,
        label: `answer from ${station} (${address}) → ${target.address}:${target.port}`,
      });
    }
  }

  // ── The laptop side: the shared socket ─────────────────────────────

  private handleLaptopPacket(msg: Buffer, rinfo: dgram.RemoteInfo): void {
    if (msg.length < 12) return;
    // The shared socket also sees robot-side traffic (it's bound to
    // 0.0.0.0:5353, and the host has joined the group on the bridges). The
    // station sockets handle that.
    const sourceTeam = ipToTeam(rinfo.address);
    if (sourceTeam !== null && this.activeTeams.has(sourceTeam)) return;
    if ((msg[2] & 0x80) !== 0) return; // answers from laptops aren't ours to forward

    const questions = parseQuestions(msg);
    if (questions.length === 0) return;
    const excluded = isExcluded(rinfo.address, this.excludedRequesters);
    const drop = (reason: MdnsDropReason) => {
      if (excluded) return;
      this.lookupLog?.record({
        t: Date.now(),
        kind: 'dropped',
        requester: rinfo.address,
        port: rinfo.port,
        reason,
        questions,
      });
    };

    const station = this.getStationForRequester(rinfo.address);
    if (!station) return drop('not placed'); // Laptop hasn't selected a robot — nowhere to forward
    const team = this.getTeamForStation(station);
    if (team === null) return drop('no team on station');
    const entry = this.stationSockets.get(station);
    if (entry?.kind !== 'open') return drop('station socket not open');

    const queryNames = questions.map(q => q.name);
    if (!excluded) {
      const names: MdnsResolvedName[] = queryNames.map(n => ({ name: n.toLowerCase(), requester: rinfo.address }));
      this.incrementCounter(station, team, 'queriesForwarded', names);
      this.lookupLog?.record({
        t: Date.now(),
        kind: 'forwarded',
        requester: rinfo.address,
        port: rinfo.port,
        station,
        team,
        questions,
      });
    }

    // Remember who asked so the answer can come back to them alone
    this.pending.add(queryNames, stationScope(station), {
      address: rinfo.address,
      port: rinfo.port,
      id: msg.readUInt16BE(0),
    });
    try {
      // Multicast answers only: a unicast one would go to the gateway
      // address, where the drive session's DNAT hands it to the DS laptop.
      entry.socket.send(withoutUnicastResponse(msg));
    } catch (err) {
      console.error(`mDNS: failed to send (query → ${station}):`, err);
    }
  }

  /** Answers are sent one at a time, in order. */
  private enqueueSend(entry: Outbound): void {
    this.sendQueue.push(entry);
    this.flushSendQueue();
  }

  private flushSendQueue(): void {
    if (this.sendInFlight || this.sendQueue.length === 0 || !this.socket) return;
    this.sendInFlight = true;
    const entry = this.sendQueue.shift()!;
    try {
      this.socket.send(entry.packet, 0, entry.packet.length, entry.port, entry.address, err => {
        if (err) {
          console.error(`mDNS: failed to send (${entry.label}):`, err);
          this.logSendFailed(entry, err);
        }
        this.sendInFlight = false;
        this.flushSendQueue();
      });
    } catch (err) {
      console.error(`mDNS: failed to send (${entry.label}):`, err);
      this.logSendFailed(entry, err);
      this.sendInFlight = false;
      this.flushSendQueue();
    }
  }

  private logSendFailed(entry: Outbound, err: unknown): void {
    this.lookupLog?.record({
      t: Date.now(),
      kind: 'send failed',
      to: `${entry.address}:${entry.port}`,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  private logUnanswered(questions: UnansweredQuery[]): void {
    if (!this.lookupLog) return;
    const now = Date.now();
    for (const q of questions) {
      const station = q.scope.replace(/^station:/, '') as StationName;
      this.lookupLog.record({ t: now, kind: 'unanswered', requester: q.address, port: q.port, station, name: q.name });
    }
  }

  private static readonly MAX_RECENT_NAMES = 10;

  private incrementCounter(
    station: StationName,
    team: number,
    field: 'queriesForwarded' | 'responsesForwarded',
    names: MdnsResolvedName[],
  ) {
    let entry = this.counters.get(station);
    if (!entry) {
      entry = { team, queriesForwarded: 0, responsesForwarded: 0, recentNames: [] };
      this.counters.set(station, entry);
    }
    entry[field]++;
    for (const incoming of names) {
      // Condense service discovery names: group by hostname, collect services
      const { hostname, service } = splitMdnsName(incoming.name);

      // Move to front if already present (merge fields), otherwise prepend
      const idx = entry.recentNames.findIndex(r => r.name === hostname);
      if (idx !== -1) {
        const existing = entry.recentNames.splice(idx, 1)[0];
        // Merge services list
        const services = existing.services ? [...existing.services] : [];
        if (service && !services.includes(service)) services.push(service);
        entry.recentNames.unshift({
          name: hostname,
          resolvedIp: incoming.resolvedIp ?? existing.resolvedIp,
          requester: incoming.requester ?? existing.requester,
          services: services.length > 0 ? services : undefined,
        });
      } else {
        entry.recentNames.unshift({
          name: hostname,
          resolvedIp: incoming.resolvedIp,
          requester: incoming.requester,
          services: service ? [service] : undefined,
        });
      }
    }
    if (entry.recentNames.length > MdnsReflector.MAX_RECENT_NAMES) {
      entry.recentNames.length = MdnsReflector.MAX_RECENT_NAMES;
    }
  }
}
