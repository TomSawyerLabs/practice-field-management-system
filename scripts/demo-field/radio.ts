/**
 * The field radio: the part of the VH-113's HTTP API pFMS uses, at 10.0.100.2.
 * A reconfiguration takes every robot off the Wi-Fi, like the real one, only
 * for RECONFIGURE_MS rather than ~30 s.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { FAULTS_FILE, RADIO_STATIONS, STATIONS_FILE, robotNamed, type Faults, type RadioStation } from './teams.ts';

const RECONFIGURE_MS = Number(process.env.RECONFIGURE_MS ?? 4000);
type Station = { ssid: string; hash: string; salt: string; linkedFrom: number };
const stations: Partial<Record<RadioStation, Station>> = {};
let configuringUntil = 0;
let syslogIpAddress = '10.0.100.5';

const faults = (): Faults => (existsSync(FAULTS_FILE) ? JSON.parse(readFileSync(FAULTS_FILE, 'utf8')) : {});
const publish = () =>
  writeFileSync(STATIONS_FILE, JSON.stringify(Object.fromEntries(RADIO_STATIONS.map(s => [s, stations[s]?.ssid]))));
publish();

function details(name: RadioStation, i: number, now: number) {
  const s = stations[name];
  if (!s) return null;
  const robot = robotNamed(s.ssid);
  const isLinked = !!robot && !faults()[s.ssid]?.off && now > s.linkedFrom;
  const second = Math.floor(now / 1000);
  const wobble = Math.sin(second / 3 + i * 1.7);
  const signalDbm = isLinked ? Math.round(robot!.signal + wobble * 2.5) : 0;
  const noiseDbm = isLinked ? Math.round(-95 + Math.sin(second / 7 + i) * 1.5) : 0;
  const up = isLinked ? (now - s.linkedFrom) / 1000 : 0;
  const strong = signalDbm > -62;
  return {
    ssid: s.ssid,
    hashedWpaKey: s.hash,
    wpaKeySalt: s.salt,
    isLinked,
    macAddress: isLinked ? `02:00:00:00:00:${(0x10 + i).toString(16).toUpperCase()}` : '',
    dataAgeMs: isLinked ? Math.round(8 + (now % 1000) / 14) : 0,
    signalDbm,
    noiseDbm,
    signalNoiseRatio: signalDbm - noiseDbm,
    rxRateMbps: isLinked ? (strong ? 172.1 : 103.2) : 0,
    rxPackets: Math.round(up * (170 + i * 9)),
    rxBytes: Math.round(up * 262_000),
    txRateMbps: isLinked ? (strong ? 154.9 : 86) : 0,
    txPackets: Math.round(up * (90 + i * 5)),
    txBytes: Math.round(up * 21_000),
    bandwidthUsedMbps: isLinked
      ? Math.round((robot!.mbps[0] + (robot!.mbps[1] - robot!.mbps[0]) * (0.55 + wobble * 0.35)) * 100) / 100
      : 0,
    connectionQuality: !isLinked ? '' : signalDbm > -60 ? 'excellent' : signalDbm > -70 ? 'good' : 'caution',
  };
}

Bun.serve({
  hostname: '10.0.100.2',
  port: 80,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const now = Date.now();
    if (req.method === 'GET' && pathname === '/status') {
      return Response.json({
        channel: 37,
        channelBandwidth: '40MHz',
        redVlans: '10_20_30',
        blueVlans: '40_50_60',
        status: now < configuringUntil ? 'CONFIGURING' : 'ACTIVE',
        stationStatuses: Object.fromEntries(RADIO_STATIONS.map((s, i) => [s, details(s, i, now)])),
        syslogIpAddress,
        version: 'VH-113_AP_PRACTICE_1.3.0-02062026',
      });
    }
    if (req.method === 'POST' && pathname === '/configuration') {
      const body = (await req.json()) as {
        stationConfigurations?: Partial<Record<RadioStation, { ssid: string; wpaKey: string }>>;
        syslogIpAddress?: string;
      };
      configuringUntil = now + RECONFIGURE_MS;
      for (const [i, s] of RADIO_STATIONS.entries()) {
        const c = body.stationConfigurations?.[s];
        if (!c) {
          delete stations[s];
          continue;
        }
        const salt = randomBytes(12).toString('base64url');
        const hash = createHash('sha256')
          .update(c.wpaKey + salt)
          .digest('hex');
        stations[s] = { ssid: c.ssid, salt, hash, linkedFrom: configuringUntil + 700 + i * 250 };
      }
      if (body.syslogIpAddress) syslogIpAddress = body.syslogIpAddress;
      publish();
      console.log('radio:', RADIO_STATIONS.map(s => stations[s]?.ssid ?? '-').join(' '));
      return Response.json({}, { status: 202 });
    }
    return new Response('not found', { status: 404 });
  },
});
console.log('radio: up');
