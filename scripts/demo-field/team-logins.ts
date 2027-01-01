/**
 * Plays out a field that only lets a team's logged-in laptops reach its robots
 * (the `teamLoginRequired` setting), on a demo field left running with KEEP=1:
 *
 *   docker exec pfms-demo-practice node /app/scripts/demo-field/team-logins.ts
 *
 * Checks that the firewall, the drive sessions and the pages agree, with a
 * laptop that isn't the team's set to its number throughout. Pictures go to
 * $OUT. About a minute. Exits 1 if anything failed.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as f from './lib.ts';
import { laptopIp, PFMS_IP } from './teams.ts';

const run = promisify(execFile);
let failed = 0;
async function check(what: string, ok: () => unknown, timeoutMs = 15_000): Promise<void> {
  const from = Date.now();
  let error = '';
  for (;;) {
    try {
      if (await ok()) break;
      error = '';
    } catch (err) {
      error = (err as Error).message;
    }
    if (Date.now() - from > timeoutMs) {
      failed++;
      console.log(`FAIL  ${what} ${error}`);
      return;
    }
    await f.sleep(200);
  }
  console.log(`PASS  ${what} (${((Date.now() - from) / 1000).toFixed(1)} s)`);
}
/** Still so after a while, not only now. */
async function stays(what: string, ok: () => Promise<boolean> | boolean, forMs = 3000): Promise<void> {
  for (const until = Date.now() + forMs; Date.now() < until; await f.sleep(200)) {
    if (await ok()) continue;
    failed++;
    return console.log(`FAIL  ${what}`);
  }
  console.log(`PASS  ${what}`);
}

const on = (n: number, ...cmd: string[]) =>
  run('ip', ['netns', 'exec', `lap${n}`, ...cmd]).then(
    r => r.stdout,
    (err: { stdout?: string }) => err.stdout ?? '',
  );
const linked = async (n: number): Promise<boolean> => (await f.laptop(n, {})).robot.linked;
const attached = async (n: number): Promise<boolean> => (await f.laptop(n, {})).field.attached;
const driver = (ssid: string) => f.last.driveSessionState?.sessions[f.slotOf(ssid)]?.dsIp;
const shutOut = (ssid: string): string[] => f.last.driveSessionState?.notLoggedInDs[f.slotOf(ssid)] ?? [];
const blocked = (ssid: string): string[] => f.last.driveSessionState?.blockedDs[f.slotOf(ssid)] ?? [];
const http = (n: number, url: string) =>
  on(n, 'curl', '-s', '-m', '3', '-o', '/dev/null', '-w', '%{http_code} %{redirect_url}', url);
const tcp = (n: number, ip: string, port: number) =>
  on(n, 'curl', '-s', '-m', '3', '-o', '/dev/null', '-w', '%{time_connect}', `telnet://${ip}:${port}`).then(
    t => Number(t) > 0,
  );

/** Lap7 is set to team 4438 and is nobody's: the one to keep out. */
const STRANGER = 7;
const ROBOT = 'http://10.44.38.2/';

await f.connect();
await f.signIn();
await f.setField(['4438', '792', '2296']);
await Promise.all([1, 2, 3].map(n => check(`lap${n} drives its robot`, () => linked(n), 40_000)));

const tall = (height: number) => ({ viewport: { width: 1280, height }, deviceScaleFactor: 1 });
const admin = await f.pageOn('staff', { path: '/admin#access', ...tall(1500) });
await admin.getByText('Who can reach a robot').waitFor();
await f.shot(admin, 'logins-admin-open');
await admin.getByRole('button', { name: "Only its team's laptops" }).click();
await f.shot(admin, 'logins-admin-confirm');
await admin.getByRole('button', { name: 'Make every team log in' }).click();

console.log('— every team has to log in, and none has a password');
await Promise.all([1, 2, 3].map(async n => check(`lap${n} loses its robot`, async () => !(await linked(n)))));
await f.laptop(STRANGER, { open: true });
await check('both laptops set to 4438 are listed as not logged in', () =>
  [1, STRANGER].every(n => shutOut('4438').includes(laptopIp(n))),
);
await check('nobody drives', () => ['4438', '792', '2296'].every(r => !driver(r)));
await check("a robot's web page goes to the login page", async () =>
  (await http(1, ROBOT)).startsWith(`302 http://${PFMS_IP}/login?team=4438&return=`),
);
await check('ssh to the robot is refused', async () => !(await tcp(1, '10.44.38.2', 22)));

const team = await f.pageOn('lap1', { path: '/4438', ...tall(1100) });
const phone = await f.pageOn('staff', { path: '/2296', ...f.PHONE });
const csa = await f.pageOn('staff', { path: '/csa', ...tall(1000) });
const login = await f.pageOn('lap1', { path: '/', ...tall(700) });
await login.goto(ROBOT);
const reads = (page: typeof team, text: string) => page.getByText(text).first().isVisible();
await check('the CSA page says who is shut out', () => reads(csa, '2 Driver Stations for 4438 aren’t logged in'), 5000);
await check(
  "a shut-out laptop's page doesn't say it's on the robot's network",
  async () => (await reads(team, 'has no password yet')) && !(await reads(team, 'This device is on')),
);
await f.sleep(2000);
await Promise.all([
  f.shot(admin, 'logins-admin-need-password'),
  f.shot(team, 'logins-team-no-password'),
  f.shot(phone, 'logins-phone-no-password'),
  f.shot(csa, 'logins-csa'),
  f.shot(login, 'logins-login-no-password'),
]);

console.log('— the admin gives 4438 a password');
await admin.getByRole('button', { name: 'Give Team 4438 a password' }).click();
const shown = admin.getByText(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
await shown.waitFor();
const password = (await shown.textContent())!;
await f.shot(admin, 'logins-admin-password');
await login.getByLabel('Team 4438 password').waitFor();
await f.shot(login, 'logins-login');
await login.getByLabel('Team 4438 password').fill(password);
await login.getByLabel('Team 4438 password').press('Enter');
await check('logging in goes on to the robot', () => login.url() === ROBOT);
await check('lap1 drives again, without touching its Driver Station', () => linked(1));
await check(
  "lap1 holds the robot, and the stranger isn't a duplicate",
  () => driver('4438') === laptopIp(1) && !blocked('4438').length && shutOut('4438').includes(laptopIp(STRANGER)),
);
await stays('the stranger stays off it', async () => !(await linked(STRANGER)) && (await linked(1)));
await check(
  'ssh works for lap1, not for the stranger',
  async () => (await tcp(1, '10.44.38.2', 22)) && !(await tcp(STRANGER, '10.44.38.2', 22)),
);
await stays("other teams' robots still take their own logins", async () => !(await linked(2)) && !(await linked(3)));
// Another browser on that laptop: the address is let through, this page isn't
// logged in.
await check('the team page warns about the stranger', () => reads(team, "isn't logged in, so it can't drive"));
await Promise.all([f.shot(team, 'logins-team-logged-in'), f.shot(admin, 'logins-admin-after')]);

console.log('— a match');
f.send({ type: 'matchCreate' });
f.send({ type: 'stationJoinAlliance', station: f.slotOf('4438'), alliance: 'red' });
f.send({ type: 'stationJoinAlliance', station: f.slotOf('792'), alliance: 'blue' });
await check("the field takes lap1's Driver Station", () => attached(1), 30_000);
await stays(
  "and not the stranger's, nor one that isn't logged in",
  async () => !(await attached(STRANGER)) && !(await attached(2)),
);

console.log('— stops');
await on(
  3,
  'node',
  '-e',
  `const ws = new WebSocket('ws://${PFMS_IP}/ws');
   ws.onopen = () => { ws.send('{"type":"adminGlobalEStop"}'); setTimeout(() => process.exit(), 300); }`,
);
await check('a laptop that is not logged in can still stop the field', () => f.last.matchState.fieldEStop);
f.send({ type: 'adminClearFieldEStop' });
f.send({ type: 'adminClearEStop' });
f.send({ type: 'matchCancel' });
f.send({ type: 'matchClear' });

console.log('— back to each team choosing');
await admin.getByRole('button', { name: 'Anyone at the field' }).click();
await Promise.all([1, 2, 3].map(n => check(`lap${n} drives its robot`, () => linked(n), 40_000)));
await check('no lock is left in the firewall', async () => !/pfms-lock/.test((await run('iptables-save')).stdout));

await f.laptop(STRANGER, { open: false });
await f.closeBrowsers();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
