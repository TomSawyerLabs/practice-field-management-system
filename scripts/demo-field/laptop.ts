/**
 * One fake Driver Station laptop (`bun laptop.ts <n>`, in namespace lap<n>):
 * the NI Driver Station, or the 2027 FIRST one for a SystemCore robot.
 *
 * Out of a match it runs its robot itself, as told over its own little HTTP
 * control (port 7000): `POST /drive {"enabled": true, "mode": "teleOp"}`, or
 * `{"practice": true}` for a driver who enables and disables when the real one
 * did in the robot's recorded practice (traces.ts).
 * `{"drive": "slot1"}` presses that robot's Drive button on the team page, and
 * `{"reopen": true}` closes the Driver Station and opens it again. `{"open":
 * false}` closes it for good.
 * Once the field assigns it a station it obeys the field's control packets
 * instead, and reports its status to the field, like the real one.
 */
import dgram from 'node:dgram';
import net from 'node:net';
import { LAPTOPS, PFMS_IP, subnetOf } from './teams.ts';
import { ROUND_TRIPS, TRACES, enabledAt, lengthOf } from './traces.ts';

const n = Number(process.argv[2]);
const laptop = LAPTOPS.find(l => l.n === n);
if (!laptop) throw new Error('usage: laptop.ts <1-7>');
const { team } = laptop;
const is2027 = laptop.ds === 'ds2027';
const ssid = laptop.robot ?? String(team);
const { practice } = TRACES[ssid];
const roundTrips = ROUND_TRIPS.laptop[ssid] ?? [0];
const robotIp = `${subnetOf(team)}.2`;
const FMS = '10.0.100.5';
type Mode = 'teleOp' | 'test' | 'auto';
const NI_MODES: Mode[] = ['teleOp', 'test', 'auto'];
const CORE_MODE_BITS: Record<Mode, number> = { auto: 1, teleOp: 2, test: 3 };

const local = { open: !laptop.closed, enabled: false, mode: 'teleOp' as Mode, practice: false, practiceSince: 0 };
const field = { attached: false, enabled: false, mode: 'teleOp' as Mode, eStop: false, heardAt: 0, station: 0 };
const robot = { heardAt: 0, volts: 0, status: 0 };

/** What the robot is told now: the field's word once it's in charge. */
function wanted(now: number): { enabled: boolean; mode: Mode; eStop: boolean } {
  if (field.attached) {
    const fresh = now - field.heardAt < 1000;
    return { enabled: fresh && field.enabled && !field.eStop, mode: field.mode, eStop: field.eStop };
  }
  const practising = enabledAt(practice, ((now - local.practiceSince) / 1000) % lengthOf(practice));
  return { enabled: local.practice ? practising : local.enabled, mode: local.mode, eStop: false };
}

// ── Laptop ↔ robot, 50 times a second ───────────────────────────────

function socket(port: number): dgram.Socket {
  const sock = dgram.createSocket('udp4');
  sock.on('error', err => console.error(`lap${n}: ${err.message}`));
  sock.on('message', msg => {
    if (msg.length < 7) return;
    robot.heardAt = Date.now();
    robot.status = msg[3];
    robot.volts = msg[5] + msg[6] / 256;
  });
  return sock.bind(port);
}
// The NI Driver Station listens on 1150; the 2027 one is answered where it sent from.
if (!is2027) socket(1150);
let controlSock = socket(0);
let seq = Math.floor(Math.random() * 60000);

/** A joystick tag: 6 axes, 10 buttons, 1 POV. */
function joystick(now: number): Buffer {
  const axes = [0, 1, 2, 3, 4, 5].map(i => Math.round(Math.sin(now / 900 + i) * 100) & 0xff);
  const body = Buffer.from([0x0c, axes.length, ...axes, 10, 0, 0, 1, 0xff, 0xff]);
  return Buffer.concat([Buffer.from([body.length]), body]);
}

setInterval(() => {
  if (!local.open) return;
  const now = Date.now();
  const want = wanted(now);
  seq = (seq + 1) & 0xffff;
  const bits =
    (want.eStop ? 0x80 : 0) |
    (want.enabled ? 0x04 : 0) |
    (is2027 ? CORE_MODE_BITS[want.mode] : NI_MODES.indexOf(want.mode));
  const head = Buffer.from([seq >> 8, seq & 0xff, is2027 ? 0x02 : 0x01, bits, 0x00, field.station]);
  controlSock.send(is2027 ? head : Buffer.concat([head, joystick(now)]), 1110, robotIp, () => {});
}, 20);

// ── Laptop ↔ field ──────────────────────────────────────────────────

const fieldSock = dgram.createSocket('udp4');
fieldSock.on('message', msg => {
  if (msg.length < 22) return;
  field.heardAt = Date.now();
  field.enabled = (msg[3] & 0x04) !== 0;
  field.eStop = (msg[3] & 0x80) !== 0;
  field.mode = NI_MODES[msg[3] & 0x03] ?? 'teleOp';
  field.station = msg[5];
});
fieldSock.bind(is2027 ? 0 : 1121);
const statusSock = dgram.createSocket('udp4');
let statusSeq = 0;

setInterval(() => {
  if (!field.attached) return;
  const now = Date.now();
  const want = wanted(now);
  const linked = now - robot.heardAt < 500;
  const b = Buffer.alloc(8);
  b.writeUInt16BE(statusSeq++ & 0xffff, 0);
  b[2] = 0;
  b[3] = (want.eStop ? 0x80 : 0) | (linked ? 0x38 : 0x10) | (want.enabled ? 0x04 : 0) | NI_MODES.indexOf(want.mode);
  b.writeUInt16BE(team, 4);
  b.writeUInt16BE(linked ? Math.round(robot.volts * 256) : 0xffff, 6);
  // Tag 2: laptop battery and CPU, percent.
  const cpu = Math.round(28 + Math.sin(now / 9000 + n) * 9);
  const sock = is2027 ? fieldSock : statusSock;
  sock.send(Buffer.concat([b, Buffer.from([3, 0x02, 84 - n * 3, cpu])]), 1160, FMS, () => {});
}, 250);

let fmsSock: net.Socket | undefined;
function connect() {
  if (!local.open) return void setTimeout(connect, 1000);
  const sock = net.connect({ host: FMS, port: 1750 });
  fmsSock = sock;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  let logTimer: ReturnType<typeof setInterval> | undefined;
  sock.setTimeout(20_000, () => field.attached || sock.destroy());
  sock.on('connect', () => {
    if (is2027) {
      const name = Buffer.from(String(team));
      const port = fieldSock.address().port;
      const body = Buffer.concat([Buffer.from([0x1e, port >> 8, port & 0xff, 0, name.length]), name]);
      sock.write(Buffer.concat([Buffer.from([0, body.length]), body]));
    } else sock.write(Buffer.from([0, 3, 0x18, team >> 8, team & 0xff]));
    // No answer means the field isn't running this robot: hang up, try again.
    giveUp = setTimeout(() => sock.destroy(), 5000);
    let logs = 0;
    logTimer = setInterval(() => {
      if (!field.attached || is2027) return;
      const volts = Math.round(robot.volts * 256);
      const want = wanted(Date.now());
      const flags = want.enabled ? (want.mode === 'auto' ? 0x12 : 0x24) : 0x09;
      const rtt = roundTrips[logs++ % roundTrips.length];
      const can = Math.round((want.enabled ? 34 : 18) + Math.random() * 4);
      sock.write(Buffer.from([0, 10, 0x16, rtt, 0, volts >> 8, volts & 0xff, flags, can, 90, 2, 0x40]));
    }, 500);
  });
  sock.on('data', data => {
    if (data[2] !== 0x19 && data[2] !== 0x1f) return;
    clearTimeout(giveUp);
    if (!field.attached) console.log(`lap${n}: the field has team ${team}`);
    Object.assign(field, { attached: true, enabled: false, eStop: false, heardAt: Date.now() });
  });
  sock.on('error', () => {});
  sock.on('close', () => {
    clearTimeout(giveUp);
    clearInterval(logTimer);
    if (field.attached) console.log(`lap${n}: back to driving for itself`);
    field.attached = false;
    setTimeout(connect, 700 + n * 60);
  });
}
connect();

// ── What this laptop calls itself, for pFMS's device names ──────────

const nameSock = dgram.createSocket('udp4');
nameSock.on('error', err => console.error(`lap${n}: name: ${err.message}`));
nameSock.on('message', (msg, from) => {
  // A reverse lookup for our own address, sent straight to us.
  let at = 12;
  while (at < msg.length && msg[at] !== 0) at += 1 + msg[at];
  const question = msg.subarray(12, at + 5);
  const label = (s: string) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]);
  const target = Buffer.concat([label(laptop.name), label('local'), Buffer.from([0])]);
  const head = Buffer.from([msg[0], msg[1], 0x84, 0, 0, 1, 0, 1, 0, 0, 0, 0]);
  const answer = Buffer.from([0xc0, 12, 0, 12, 0, 1, 0, 0, 0, 120, 0, target.length]);
  nameSock.send(Buffer.concat([head, question, answer, target]), from.port, from.address);
});
nameSock.bind(5353);

// ── Told what to do ─────────────────────────────────────────────────

/** The Drive button. pFMS ties the laptop it came from to that robot. */
const pressDrive = (station: string) =>
  new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`ws://${PFMS_IP}/ws`);
    ws.onerror = () => reject(new Error('no pFMS'));
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'drive', station }));
      setTimeout(() => (ws.close(), resolve()), 500);
    };
  });

Bun.serve({
  hostname: '0.0.0.0',
  port: 7000,
  async fetch(req) {
    if (req.method === 'POST') {
      const { drive, reopen, ...orders } = (await req.json()) as Partial<typeof local> & {
        drive?: string;
        reopen?: boolean;
      };
      if (reopen) {
        controlSock.close();
        controlSock = socket(0);
      }
      if (orders.practice && !local.practice) local.practiceSince = Date.now();
      Object.assign(local, orders);
      if (!local.open) fmsSock?.destroy();
      if (drive) await pressDrive(drive);
    }
    return Response.json({ team, local, field, robot: { ...robot, linked: Date.now() - robot.heardAt < 500 } });
  },
});
console.log(`lap${n}: ${laptop.name}, team ${team}`);
