/**
 * Who is on the demo field. No FRC team has ever had these numbers, or 6275,
 * the typo in one robot's hostname, so no picture says anything about a real
 * team. Checked 2026-12-31 against The Blue Alliance, Statbotics, and FIRST's
 * list for 2026 and 2027. Check any number you add, and keep them like real
 * ones: mostly four digits, and five only when they start with 1.
 */
export type DemoRobot = {
  /** The robot's Wi-Fi name, as typed on its team page. */
  ssid: string;
  team: number;
  controller: 'roboRIO' | 'systemcore';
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
    ssid: '4438',
    team: 4438,
    controller: 'roboRIO',
    signal: -47,
    mbps: [0.6, 2.9],
    camera: 'limelight',
  },
  { ssid: '4438-Practice', team: 4438, controller: 'roboRIO', signal: -55, mbps: [0.3, 1.4] },
  {
    ssid: '792',
    team: 792,
    controller: 'roboRIO',
    signal: -51,
    mbps: [0.8, 2.2],
    camera: 'limelight',
  },
  {
    ssid: '2296',
    team: 2296,
    controller: 'systemcore',
    signal: -53,
    mbps: [0.9, 3.1],
    camera: 'photonvision',
  },
  {
    ssid: '6257',
    team: 6257,
    controller: 'roboRIO',
    signal: -66,
    mbps: [0.4, 1.8],
    radioFirmware: 'VH-109_1.2.9-02102025',
    hostname: 'roboRIO-6275-FRC',
  },
  {
    ssid: '1383',
    team: 1383,
    controller: 'roboRIO',
    signal: -58,
    mbps: [0.5, 2.4],
    camera: 'limelight',
  },
  { ssid: '10049', team: 10049, controller: 'roboRIO', signal: -49, mbps: [0.4, 2.0] },
];

/** Teams in the queue and the line whose robots aren't on the field. */
export const WAITING_TEAMS = [1471, 929, 7062, 3689, 1267, 523];

export const robotNamed = (ssid: string) => ROBOTS.find(r => r.ssid === ssid);
export const subnetOf = (team: number) => `10.${Math.floor(team / 100)}.${team % 100}`;
export const wpaKeyOf = (ssid: string) => `demo${ssid.replace(/\W/g, '')}key`;

/** Laptop n is 192.168.1.(100+n), in network namespace `lap<n>`. */
export type DemoLaptop = {
  n: number;
  team: number;
  /** The robot it drives, when that isn't the one named for the team. */
  robot?: string;
  ds: 'legacy' | 'ds2027';
  name: string;
  closed?: boolean;
};
export const LAPTOPS: DemoLaptop[] = [
  { n: 1, team: 4438, ds: 'legacy', name: 'DS-4438-A' },
  { n: 2, team: 792, ds: 'legacy', name: 'DS-792' },
  { n: 3, team: 2296, ds: 'ds2027', name: 'DS-2296' },
  { n: 4, team: 6257, ds: 'legacy', name: 'DS-6257' },
  { n: 5, team: 1383, ds: 'legacy', name: 'DS-1383' },
  { n: 6, team: 10049, ds: 'legacy', name: 'DS-10049' },
  // Closed at first: a second laptop that is already on can be given the
  // team's first robot instead of its own.
  { n: 7, team: 4438, robot: '4438-Practice', ds: 'legacy', name: 'DS-4438-B', closed: true },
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
 *  serves, the robots whether they're driving, and the picture script the
 *  faults. */
export const RUN_DIR = process.env.DEMO_RUN ?? '/run/demo';
export const STATIONS_FILE = `${RUN_DIR}/stations.json`;
export const FAULTS_FILE = `${RUN_DIR}/faults.json`;
/** '1' while that station's robot is enabled, written by the robot. */
export const drivingFile = (station: RadioStation) => `${RUN_DIR}/driving-${station}`;
/** Per robot SSID. `off`: powered down. `noRio`: only its radio answers.
 *  `off` for "radio": the field radio accepts a configuration and ignores it.
 *  `offseason`: it runs the firmware that leaves DHCP to pFMS. */
export type Faults = Record<string, { off?: boolean; noRio?: boolean; offseason?: boolean }>;
