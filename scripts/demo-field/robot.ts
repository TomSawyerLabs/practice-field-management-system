/**
 * One fake robot, on station `n`'s VLAN (`bun robot.ts <n>`, in namespace
 * rob<n>). It becomes whichever robot the field radio serves on that station:
 *
 *   10.TE.AM.1   its radio: the /status page the checks read
 *   10.TE.AM.2   its roboRIO or SystemCore: answers its Driver Station's
 *                control packets with status and battery, says who it is,
 *                and serves NetworkTables (nt.ts)
 *   10.TE.AM.11  its Limelight or PhotonVision
 *
 * plus the .local names each of those answers to.
 */
import dgram from 'node:dgram';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import net from 'node:net';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { serveNt } from './nt.ts';
import {
  FAULTS_FILE,
  RADIO_STATIONS,
  STATIONS_FILE,
  drivingFile,
  robotNamed,
  subnetOf,
  type DemoRobot,
  type Faults,
} from './teams.ts';
import { ROUND_TRIPS, TRACES, enabledAt, lengthOf, restingAt, voltsAt, type Trace } from './traces.ts';

const n = Number(process.argv[2]);
const station = RADIO_STATIONS[n - 1];
if (!station) throw new Error('usage: robot.ts <1-6>');

const readJson = <T>(file: string): T | null => {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
  } catch {
    return null; // caught mid-write; next poll
  }
};

// ── What the robot is doing ─────────────────────────────────────────

const state = { enabled: false, auto: false, mode: 0, eStop: false, lastControl: 0, station: 0 };
let fault: Faults[string] = {};

/** The recorded battery being replayed, lined up so that its first enable is
 *  this robot's. `strayed`: since when it's driving and this robot isn't. */
let replay: { trace: Trace; match: boolean; startedAt: number; strayed?: number } | null = null;

function battery(robot: DemoRobot, now: number): number {
  const { practice, match = practice } = TRACES[robot.ssid];
  const trace = state.auto ? match : practice;
  if (state.enabled && !replay) replay = { trace, match: state.auto, startedAt: now - trace.enabled[0][0] * 1000 };
  if (replay) {
    let t = (now - replay.startedAt) / 1000;
    // Practice goes around again, as its laptop does; a match ends.
    if (!replay.match) t %= lengthOf(replay.trace);
    const strays = !state.enabled && enabledAt(replay.trace, t);
    replay.strayed = strays ? (replay.strayed ?? now) : undefined;
    if (t < lengthOf(replay.trace) && !(replay.strayed && now - replay.strayed > 1000)) return voltsAt(replay.trace, t);
    replay = null;
  }
  return restingAt(trace, now / 1000);
}
/** Where a roboRIO turns its motors off, volts. */
const BROWNOUT = 6.75;

/** Timers only do whole milliseconds; the rest is waited out. */
const pause = new Int32Array(new SharedArrayBuffer(4));
function after(ms: number, then: () => void): void {
  const due = performance.now() + ms;
  setTimeout(() => {
    const left = due - performance.now();
    if (left > 0) Atomics.wait(pause, 0, 0, left);
    then();
  }, Math.floor(ms));
}

// ── Its three devices ───────────────────────────────────────────────

let up: { robot: DemoRobot; close(): void } | null = null;

const page = (title: string) => `<!doctype html><html><head><title>${title}</title></head><body>${title}</body></html>`;

function niSysApi(team: number, robot: DemoRobot): string {
  const bag = (props: Record<string, string>) =>
    `<PropertyBag>${Object.entries(props)
      .map(([tag, v]) => `<Property tag='${tag}' type='6'>${v}</Property>`)
      .join('')}</PropertyBag>`;
  return `<?xml version='1.0'?><NISysAPI_Results hr='0'>${bag({
    '1000000': '//localhost/nisyscfg/system',
    '101F000': robot.hostname ?? `roboRIO-${team}-FRC`,
    D15C000: 'FRC_roboRIO2_2026_v1.2',
  })}${bag({ '1000000': '//localhost/nisyscfg/eth0', D107000: `${subnetOf(team)}.2` })}</NISysAPI_Results>`;
}

function http(ip: string, port: number, handler: Parameters<typeof createServer>[1]): Server {
  const server = createServer(handler!);
  server.on('error', err => console.error(`rob${n}: ${ip}:${port}: ${err.message}`));
  server.listen(port, ip);
  return server;
}

function powerOn(robot: DemoRobot): { robot: DemoRobot; close(): void } {
  const { team } = robot;
  const subnet = subnetOf(team);
  const core = robot.controller === 'systemcore';
  const addresses = [`${subnet}.1`, `${subnet}.2`, ...(robot.camera ? [`${subnet}.11`] : [])];
  for (const a of addresses) execFileSync('ip', ['addr', 'add', `${a}/24`, 'dev', 'eth0']);
  // The gateway pFMS's DHCP hands out.
  execFileSync('ip', ['route', 'replace', 'default', 'via', `${subnet}.254`]);

  const servers: { close(): unknown }[] = [];
  // The radio.
  servers.push(
    http(`${subnet}.1`, 80, (req, res) => {
      if (req.url !== '/status') {
        res.setHeader('Content-Type', 'text/html');
        return void res.end(page('Vivid-Hosting Radio'));
      }
      res.setHeader('Content-Type', 'application/json');
      const link = (ssid: string, isLinked: boolean) => ({
        ssid,
        isLinked,
        bandwidthUsedMbps: isLinked ? robot.mbps[state.enabled ? 1 : 0] : 0,
      });
      res.end(
        JSON.stringify({
          teamNumber: team,
          version: robot.radioFirmware ?? 'VH-109_2.0.1-02062026',
          systemcoreEnabled: core,
          qosEnabled: false,
          networkStatus6: link(robot.ssid, true),
          networkStatus24: link(`FRC-${robot.ssid}`, false),
        }),
      );
    }),
  );
  // The robot controller.
  servers.push(
    http(`${subnet}.2`, 80, (req, res) => {
      if (!core && req.url === '/nisysapi/server') {
        res.setHeader('Content-Type', 'text/xml');
        return void res.end(niSysApi(team, robot));
      }
      if (!core) res.setHeader('Server', 'Embedthis-http');
      res.setHeader('Content-Type', 'text/html');
      res.end(page(core ? 'SystemCore' : 'HTML Device Configuration'));
    }),
  );
  const ssh = net.createServer(s => s.destroy());
  ssh.on('error', err => console.error(`rob${n}: ssh: ${err.message}`));
  ssh.listen(22, `${subnet}.2`);
  servers.push(ssh);
  if (robot.camera === 'limelight')
    servers.push(http(`${subnet}.11`, 80, (_, res) => void res.end(page('Limelight Web Interface'))));
  if (robot.camera === 'photonvision')
    servers.push(
      http(`${subnet}.11`, 5800, (_, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end(page('PhotonVision'));
      }),
    );

  servers.push(
    controlSocket(robot, `${subnet}.2`),
    mdnsResponder(robot),
    serveNt(`${subnet}.2`, () => state.station),
  );
  console.log(`rob${n}: ${robot.ssid} on`);
  return {
    robot,
    close() {
      for (const s of servers) s.close();
      for (const a of addresses) execFileSync('ip', ['addr', 'del', `${a}/24`, 'dev', 'eth0']);
      state.enabled = false;
      console.log(`rob${n}: ${robot.ssid} off`);
    },
  };
}

/** Driver Station control in on UDP 1110, status and battery back. */
function controlSocket(robot: DemoRobot, ip: string): { close(): void } {
  const sock = dgram.createSocket('udp4');
  // A roboRIO answers from a port of its own; a SystemCore from 1110.
  const own = dgram.createSocket('udp4').bind(0, ip);
  const roundTrips = ROUND_TRIPS.field[robot.ssid];
  let answers = 0;
  sock.on('error', err => console.error(`rob${n}: control: ${err.message}`));
  sock.on('message', (msg, from) => {
    if (msg.length < 4 || fault.noRio) return;
    const now = Date.now();
    const control = msg[3];
    const core = msg[2] === 0x02;
    state.enabled = (control & 0x04) !== 0 && !state.eStop;
    state.mode = control & 0x03;
    state.auto = state.mode === (core ? 1 : 2);
    state.eStop ||= (control & 0x80) !== 0;
    state.lastControl = now;
    state.station = msg[5];
    const volts = battery(robot, now);
    const reply = Buffer.alloc(8);
    msg.copy(reply, 0, 0, 2); // echo the sequence number
    reply[2] = msg[2];
    const status = (state.eStop ? 0x80 : 0) | (state.enabled ? 0x04 : 0) | state.mode;
    reply[3] = status | (volts < BROWNOUT && !core ? 0x10 : 0);
    reply[4] = core ? 0x21 : 0x30 | (state.enabled ? (state.mode === 2 ? 0x04 : 0x02) : 0x01);
    reply[5] = Math.floor(volts);
    reply[6] = Math.floor((volts % 1) * 256);
    after(roundTrips[answers++ % roundTrips.length] / 10, () => {
      try {
        if (core) sock.send(reply, from.port, from.address);
        else own.send(reply, 1150, from.address);
      } catch {
        // powered off meanwhile
      }
    });
  });
  sock.bind(1110, ip);
  return { close: () => (sock.close(), own.close()) };
}

// ── .local names ────────────────────────────────────────────────────

function dnsName(name: string): Buffer {
  return Buffer.concat([
    ...name.split('.').map(l => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])),
    Buffer.from([0]),
  ]);
}
function record(name: string, type: number, data: Buffer): Buffer {
  const head = Buffer.alloc(10);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(0x8001, 2); // IN, cache-flush
  head.writeUInt32BE(120, 4);
  head.writeUInt16BE(data.length, 8);
  return Buffer.concat([dnsName(name), head, data]);
}
const a = (name: string, ip: string) => record(name, 1, Buffer.from(ip.split('.').map(Number)));

function mdnsResponder(robot: DemoRobot): dgram.Socket {
  const subnet = subnetOf(robot.team);
  const core = robot.controller === 'systemcore';
  const names: Record<string, string> = {
    'radio.local': `${subnet}.1`,
    ...(core
      ? { 'robot.local': `${subnet}.2` }
      : { [`${robot.hostname ?? `roboRIO-${robot.team}-FRC`}.local`]: `${subnet}.2` }),
    ...(robot.camera && { [`${robot.camera}.local`]: `${subnet}.11` }),
  };
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', err => console.error(`rob${n}: mdns: ${err.message}`));
  sock.on('message', (msg, from) => {
    if (msg.length < 12 || msg.readUInt16BE(2) & 0x8000) return;
    // First question only: pFMS asks one at a time.
    const labels: string[] = [];
    let at = 12;
    while (at < msg.length && msg[at] !== 0) {
      labels.push(msg.subarray(at + 1, at + 1 + msg[at]).toString());
      at += 1 + msg[at];
    }
    const asked = labels.join('.').toLowerCase();
    const type = msg.readUInt16BE(at + 1);
    const answers: Buffer[] = [];
    for (const [name, ip] of Object.entries(names)) {
      if (type === 1 && asked === name.toLowerCase()) answers.push(a(name, ip));
      const reverse = `${ip.split('.').reverse().join('.')}.in-addr.arpa`;
      if (type === 12 && asked === reverse) answers.push(record(reverse, 12, dnsName(name)));
    }
    if (core && asked === '_systemcore._tcp.local') {
      const instance = 'robot._SystemCore._tcp.local';
      const srv = Buffer.concat([Buffer.from([0, 0, 0, 0, 1740 >> 8, 1740 & 0xff]), dnsName('robot.local')]);
      answers.push(
        record('_SystemCore._tcp.local', 12, dnsName(instance)),
        record(instance, 33, srv),
        a('robot.local', `${subnet}.2`),
      );
    }
    if (!answers.length) return;
    const head = Buffer.alloc(12);
    msg.copy(head, 0, 0, 2);
    head.writeUInt16BE(0x8400, 2);
    head.writeUInt16BE(answers.length, 6);
    const reply = Buffer.concat([head, ...answers]);
    // A question from an ordinary port wants its answer there (RFC 6762 §6.7).
    if (from.port === 5353) sock.send(reply, 5353, '224.0.0.251');
    else sock.send(reply, from.port, from.address);
  });
  sock.bind(5353, () => {
    sock.addMembership('224.0.0.251', `${subnet}.2`);
    sock.setMulticastInterface(`${subnet}.2`);
  });
  return sock;
}

// ── Follow the radio ────────────────────────────────────────────────

let toldDriving: boolean | undefined;
setInterval(() => {
  const ssid = readJson<Record<string, string | undefined>>(STATIONS_FILE)?.[station];
  const robot = ssid ? robotNamed(ssid) : undefined;
  fault = (robot && readJson<Faults>(FAULTS_FILE)?.[robot.ssid]) || {};
  const wanted = robot && !fault.off ? robot : undefined;
  if (up && up.robot !== wanted) {
    up.close();
    up = null;
  }
  if (!up && wanted) {
    state.eStop = false;
    replay = null;
    up = powerOn(wanted);
  }
  // A robot that stops hearing its Driver Station disables itself.
  if (Date.now() - state.lastControl > 500) state.enabled = false;
  if (state.enabled !== toldDriving) writeFileSync(drivingFile(station), state.enabled ? '1' : '0');
  toldDriving = state.enabled;
}, 250);
