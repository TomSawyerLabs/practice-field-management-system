/**
 * Who is on the demo field. The team numbers are made up (counting, √2, φ,
 * √3, √5): higher than any FRC team has, so no picture says anything about a
 * real team.
 */
export type DemoRobot = {
  /** The robot's Wi-Fi name, as typed on its team page. */
  ssid: string;
  team: number;
  controller: 'roboRIO' | 'systemcore';
  /** Battery at rest, volts. */
  volts: number;
  /** What the field radio hears, dBm. */
  signal: number;
  /** Traffic at rest and while driving, Mbps. */
  mbps: [idle: number, driving: number];
  camera?: 'limelight' | 'photonvision';
  /** Robot radio firmware; the current one unless given. */
  radioFirmware?: string;
  /** What the roboRIO calls itself, when it isn't the expected name. */
  hostname?: string;
};

export const ROBOTS: DemoRobot[] = [
  {
    ssid: '12345',
    team: 12345,
    controller: 'roboRIO',
    volts: 12.7,
    signal: -47,
    mbps: [0.6, 2.9],
    camera: 'limelight',
  },
  { ssid: '12345-Practice', team: 12345, controller: 'roboRIO', volts: 12.3, signal: -55, mbps: [0.3, 1.4] },
  {
    ssid: '14142',
    team: 14142,
    controller: 'roboRIO',
    volts: 12.9,
    signal: -51,
    mbps: [0.8, 2.2],
    camera: 'limelight',
  },
  {
    ssid: '16180',
    team: 16180,
    controller: 'systemcore',
    volts: 12.5,
    signal: -53,
    mbps: [0.9, 3.1],
    camera: 'photonvision',
  },
  {
    ssid: '17320',
    team: 17320,
    controller: 'roboRIO',
    volts: 11.6,
    signal: -66,
    mbps: [0.4, 1.8],
    radioFirmware: 'VH-109_1.2.9-02102025',
    hostname: 'roboRIO-17230-FRC',
  },
  {
    ssid: '22360',
    team: 22360,
    controller: 'roboRIO',
    volts: 12.6,
    signal: -58,
    mbps: [0.5, 2.4],
    camera: 'limelight',
  },
  { ssid: '24680', team: 24680, controller: 'roboRIO', volts: 12.8, signal: -49, mbps: [0.4, 2.0] },
];

export const robotNamed = (ssid: string) => ROBOTS.find(r => r.ssid === ssid);
export const subnetOf = (team: number) => `10.${Math.floor(team / 100)}.${team % 100}`;
export const wpaKeyOf = (ssid: string) => `demo${ssid.replace(/\W/g, '')}key`;

/** Laptop n is 192.168.1.(100+n), in network namespace `lap<n>`. */
export type DemoLaptop = { n: number; team: number; ds: 'legacy' | 'ds2027'; name: string; closed?: boolean };
export const LAPTOPS: DemoLaptop[] = [
  { n: 1, team: 12345, ds: 'legacy', name: 'DS-12345-A' },
  { n: 2, team: 14142, ds: 'legacy', name: 'DS-14142' },
  { n: 3, team: 16180, ds: 'ds2027', name: 'DS-16180' },
  { n: 4, team: 17320, ds: 'legacy', name: 'DS-17320' },
  { n: 5, team: 22360, ds: 'legacy', name: 'DS-22360' },
  { n: 6, team: 24680, ds: 'legacy', name: 'DS-24680' },
  // Closed at first: a second laptop that is already on can be given the
  // team's first robot instead of its own.
  { n: 7, team: 12345, ds: 'legacy', name: 'DS-12345-B', closed: true },
];
export const laptopIp = (n: number) => `192.168.1.${100 + n}`;
/** pFMS's address on the site network. */
export const PFMS_IP = '192.168.1.5';
/** The field camera, played by camera.ts beside pFMS. */
export const CAMERA_URL = 'http://127.0.0.1:8090/field.ts';

/** Station order on the radio; station i is on VLAN (i + 1) × 10. */
export const RADIO_STATIONS = ['red1', 'red2', 'red3', 'blue1', 'blue2', 'blue3'] as const;
export type RadioStation = (typeof RADIO_STATIONS)[number];

/** Shared by the fake processes: the radio writes which robot each station
 *  serves, and the picture script writes the faults. */
export const RUN_DIR = process.env.DEMO_RUN ?? '/run/demo';
export const STATIONS_FILE = `${RUN_DIR}/stations.json`;
export const FAULTS_FILE = `${RUN_DIR}/faults.json`;
/** Per robot SSID. `off`: powered down. `noRio`: only its radio answers.
 *  `volts`: battery at rest. `brownoutAt`: epoch ms of a 1.2 s brownout. */
export type Faults = Record<string, { off?: boolean; noRio?: boolean; volts?: number; brownoutAt?: number }>;
