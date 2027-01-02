/**
 * Breaks the demo field in the ways a real one breaks, checks that the pages
 * say so to the right people, fixes it, and checks that they stop saying it:
 *
 *   scripts/demo-field/run.sh <output folder> problems-new problems-links problems-files \
 *     problems-use problems-network problems-around
 *
 *   new     a field nobody has set up yet
 *   links   a missing program, the cable to the switch, the radio
 *   files   settings, data files, ports and ffmpeg
 *   use     who sees what, and that nothing gets in the way of running robots
 *   network the firewall, addresses, packet capture, the radio's log and teams
 *   around  cameras, disk, timelapse, games, Slack, and updates
 *
 * Each has a field of its own, and takes one to three minutes. Exits 1 if
 * anything failed.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:net';
import type { Page } from 'playwright';
import * as f from './lib.ts';

type Problem = { id: string; title: string; detail?: string; steps?: string[]; resolve?: string };

let failed = 0;
async function check(what: string, ok: () => unknown, timeoutMs = 15_000): Promise<void> {
  const from = Date.now();
  let error = '';
  for (;;) {
    try {
      if (await ok()) break;
      error = '';
    } catch (err) {
      error = (err as Error).message.split('\n')[0];
    }
    if (Date.now() - from > timeoutMs) {
      failed++;
      console.log(`FAIL  ${what} ${error} | now: ${ids().join(', ')}`);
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
    return console.log(`FAIL  ${what} | now: ${ids().join(', ')}`);
  }
  console.log(`PASS  ${what}`);
}

const problems = (): Problem[] => f.last.problemsState?.problems ?? [];
const ids = () => problems().map(p => p.id);
const shown = (id: string) => () => ids().includes(id);
const gone = (id: string) => () => f.last.problemsState && !ids().includes(id);

const sh = (command: string) => execFileSync('sh', ['-c', command], { encoding: 'utf8' });
const pidsOf = (script: string) => sh(`pgrep -f '^bun .*${script}' || true`).split('\n').filter(Boolean).map(Number);

/** How start.sh starts pFMS. */
const ENV: Record<string, string> = {
  WEBSOCKET_PORT: '80',
  WEB_ROOT: '/app/frontend/dist',
  VLAN_INTERFACE: 'trunk0',
  MDNS_REFLECTOR: 'true',
  RADIO_RECONCILE_DEBOUNCE_MS: '2000',
  LAN_URL: 'http://192.168.1.5/',
};

/** Stop pFMS, do something while it is down, and start it again. */
async function restartPfms(env: Record<string, string | undefined> = {}, meanwhile = () => {}): Promise<void> {
  const [pid] = pidsOf('src/index.ts');
  process.kill(pid, 'SIGTERM');
  await f.until('pFMS to stop', () => !existsSync(`/proc/${pid}`), 20_000);
  meanwhile();
  const log = openSync('/run/demo/pfms.log', 'a');
  const all = Object.fromEntries(Object.entries({ ...process.env, ...ENV, ...env }).filter(([, v]) => v !== undefined));
  spawn('bun', ['--no-env-file', '/app/src/index.ts'], {
    cwd: '/data',
    env: all as NodeJS.ProcessEnv,
    stdio: ['ignore', log, log],
    detached: true,
  }).unref();
  delete f.last.problemsState;
  for (let tries = 0; ; tries++) {
    try {
      await f.connect();
      break;
    } catch (err) {
      if (tries === 60) throw err;
      await f.sleep(500);
    }
  }
}

const TABLET = { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 };
const list = (page: Page) => page.getByRole('dialog', { name: /needs? fixing/ });
const chip = (page: Page) => page.getByRole('button', { name: /problems? with the field/ });
const isOpen = (page: Page) => list(page).isVisible();

/** Give a program another name for a while. */
function hide(program: string): () => void {
  const path = sh(`command -v ${program}`).trim();
  renameSync(path, `${path}.hidden`);
  return () => renameSync(`${path}.hidden`, path);
}

/** Put a program that fails, saying this, in place of a real one. */
function breaks(program: string, says: string, code: number): () => void {
  const path = sh(`command -v ${program}`).trim();
  renameSync(path, `${path}.hidden`);
  writeFileSync(path, `#!/bin/sh\necho '${says}' >&2\nexit ${code}\n`);
  chmodSync(path, 0o755);
  return () => renameSync(`${path}.hidden`, path);
}
const about = (id: string) => problems().find(p => p.id === id);

const scenes: Record<string, () => Promise<void>> = {
  async new() {
    await restartPfms({ VLAN_INTERFACE: undefined, LAN_URL: undefined }, () => {
      for (const file of ['setup-config.json', 'admin-auth.json']) rmSync(`/data/${file}`, { force: true });
    });
    await check('a new field is one problem, not a list', () => ids().join() === 'setup:new');
    const page = await f.pageOn('staff', { path: '/', ...TABLET });
    await check('whoever opens a page is told', () => isOpen(page));
    await f.sleep(500);
    await f.shot(page, 'problems-new', { whole: true });
    await page.getByRole('link', { name: 'Open setup' }).click();
    await check('the button goes to setup', () => page.url().endsWith('/setup'));
    await stays('where nothing covers the steps', async () => !(await isOpen(page)));

    await f.signIn();
    await check('with a passphrase, the network port is next', () => ids()[0] === 'setup:trunk');
    await check('and not what needs it', () => !ids().some(id => /link|network|fieldControl|radio/.test(id)));
    f.send({ type: 'updateSetupSettings', settings: { vlanInterface: 'trunk0' } });
    await check('picking the port settles it', gone('setup:trunk'), 60_000);
    await check('and the field network comes up', gone('setup:network'), 60_000);
    // No speaker in the demo field, and nobody has said so yet.
    await check('a missing speaker is mentioned', shown('setup:audio'), 60_000);
    f.send({ type: 'resolveProblem', id: 'setup:audio' });
    await check('"This field has no speaker" settles that', gone('setup:audio'));
  },

  async links() {
    await f.signIn();
    await check('the field starts without problems with its links', gone('setup:radio'));
    const page = await f.pageOn('staff', { path: '/', ...TABLET });
    const clean = () => !ids().some(id => /tools|link|radio|network|fieldControl/.test(id));

    const restore = hide('fping');
    await check('a missing program is shown', shown('setup:tools'), 40_000);
    await check('and the page opens the list', () => isOpen(page));
    await f.shot(page, 'problems-tools', { whole: true });
    await page.getByRole('button', { name: 'Install what is missing' }).click();
    await check('an install that fails says why', () => page.getByText('apt-get install failed').isVisible(), 60_000);
    await check('and can be tried again', () =>
      page.getByRole('button', { name: 'Install what is missing' }).isEnabled(),
    );
    await f.shot(page, 'problems-tools-failed', { whole: true });
    restore();
    await check('with the program back it goes away', clean, 40_000);
    await check(
      'and so does the list',
      async () =>
        !(await list(page)
          .getByText(/needs a missing program/)
          .count()),
    );

    sh('ip -n radio link set trunk1 down');
    await stays('a cable that comes loose for a moment is not shown', gone('setup:link'), 8000);
    await check('a cable that stays unplugged is', shown('setup:link'), 90_000);
    await check('and not what follows from it', () => !ids().includes('setup:radio'));
    // The demo's devices are all on the far side of that cable.
    const beside = await f.pageOn('pfms', { path: '/', ...TABLET });
    await check('a page that still reaches pFMS shows it', () =>
      list(beside)
        .getByText(/cable to the field switch/)
        .isVisible(),
    );
    await check(
      'and one that is cut off says so',
      async () => (await page.locator('[aria-label="PFMS disconnected"]').count()) > 0,
      40_000,
    );
    await f.shot(beside, 'problems-cable', { whole: true });
    sh('ip -n radio link set trunk1 up');
    await check('plugged in again, it goes away', clean, 60_000);

    for (const pid of pidsOf('demo-field/radio.ts')) process.kill(pid, 'SIGSTOP');
    await stays('a radio that stops answering is given time', gone('setup:radio'), 30_000);
    await check('then it is shown', shown('setup:radio'), 120_000);
    const team = await f.pageOn('lap1', { path: '/4438', ...TABLET });
    await check('a team page says it in a line', () => team.getByText('The field radio is down').isVisible());
    await f.shot(team, 'problems-radio-team', { whole: true });
    const csa = await f.pageOn('staff', { path: '/csa', ...TABLET });
    await f.sleep(3000);
    await check(
      'the CSA page says it once',
      async () => (await csa.getByText(/radio.*(isn't|is not) answering/i).count()) === 1,
    );
    await f.shot(csa, 'problems-radio-csa', { whole: true });
    for (const pid of pidsOf('demo-field/radio.ts')) process.kill(pid, 'SIGCONT');
    await check('with the radio back it goes away', clean, 60_000);
    await check('on the team page too', async () => !(await team.getByText('The field radio is down').count()));
  },

  async files() {
    await f.signIn();
    await f.until('the list', () => f.last.problemsState);

    // While pFMS is down: a damaged file, two ports taken, settings it can't use.
    const taken: Server[] = [];
    await restartPfms({ KEEP_NETWORK: 'TRUE', TEAM_PORTAL_PORT: '81a80', SCORING_REQUIRE_KEY: undefined }, () => {
      writeFileSync('/data/match-queue.json', '{"line": [');
      for (const port of [1750]) taken.push(createServer().listen(port));
    });
    await f.signIn();
    await check('a switch set to neither true nor false', shown('config:KEEP_NETWORK'));
    await check('a number that is none', shown('config:TEAM_PORTAL_PORT'));
    await check('the Driver Station port in use', shown('fms-server'), 60_000);
    const damaged = () => ids().find(id => id.startsWith('store:load:'));
    await check('a damaged file', damaged);
    await check('which is kept', () => existsSync('/data/match-queue.json.unreadable'));
    const page = await f.pageOn('staff', { path: '/admin', ...TABLET });
    await check('all in one window', () => isOpen(page));
    await f.sleep(1000);
    await f.shot(page, 'problems-many', { whole: true });
    for (const server of taken) server.close();
    await check('with the port free again it goes away', gone('fms-server'), 60_000);
    f.send({ type: 'resolveProblem', id: damaged()! });
    await check('a damaged file can be settled', () => !damaged());

    // Root can write anywhere, so a folder takes the place of the temporary file.
    mkdirSync('/data/setup-config.json.tmp/in-the-way', { recursive: true });
    f.send({ type: 'updateSetupSettings', settings: { idleReleaseMinutes: 17 } });
    await check('a save that fails', shown('store:save'));
    rmdirSync('/data/setup-config.json.tmp/in-the-way');
    rmdirSync('/data/setup-config.json.tmp');
    await check('is tried again until it works', gone('store:save'), 60_000);
    await check('with nothing lost', () => readFileSync('/data/setup-config.json', 'utf8').includes('17'));

    const restore = hide('ffmpeg');
    await restartPfms();
    await f.signIn();
    await check('settings put right are no longer a problem', () => gone('config:KEEP_NETWORK')());
    await check('recording without ffmpeg', shown('recording:ffmpeg'), 30_000);
    restore();
    await check('starts by itself once it is there', gone('recording:ffmpeg'), 90_000);

    // A damaged passphrase file must not hand the field to whoever asks first.
    const good = readFileSync('/data/admin-auth.json', 'utf8');
    const auth = async () => {
      delete f.last.adminAuthResult;
      f.send({ type: 'adminCheckAuth', token: '' });
      await f.until('the admin state', () => f.last.adminAuthResult);
      return f.last.adminAuthResult;
    };
    const lock = shown('store:load:admin-auth.json');
    await restartPfms({}, () => writeFileSync('/data/admin-auth.json', good.slice(0, 50)));
    await check('a damaged passphrase file is shown without a login', lock);
    await check('and nobody can log in', async () => (await auth()).locked);
    f.send({ type: 'adminSetPassphrase', passphrase: 'somebody else entirely' });
    f.send({ type: 'updateSetupSettings', settings: { idleReleaseMinutes: 18 } });
    await stays('or set a passphrase', async () => (await auth()).locked);
    await check('or change the setup', () => readFileSync('/data/setup-config.json', 'utf8').includes('17'));
    const visitor = await f.pageOn('lap7', { path: '/admin', ...TABLET });
    await check('the admin page says so', () => visitor.getByText('Nobody can log in right now').isVisible());
    await check('and how to fix it', () =>
      list(visitor)
        .getByText(/admin-auth\.json\.unreadable/)
        .first()
        .isVisible(),
    );
    await f.sleep(1000);
    await f.shot(visitor, 'problems-locked', { whole: true });
    await restartPfms();
    await check('a restart does not open it', async () => lock() && (await auth()).locked);
    writeFileSync('/data/admin-auth.json', good);
    await check('with a good copy back it goes away', () => !lock(), 60_000);
    await check('and the page asks for the passphrase', () => visitor.getByLabel('Passphrase').isVisible(), 30_000);
    await f.signIn();
    await check('which still works', () => f.last.adminAuthResult.authenticated);
  },

  async use() {
    await f.signIn();
    await f.setField(['4438', '792']);
    await f.sleep(32_000); // the hold after the robots' last move
    const restore = hide('curl');
    await check('something to look at', shown('setup:optional-tools'), 40_000);

    const admin = await f.pageOn('staff', { path: '/match', ...TABLET });
    await check('an admin page opens the list', () => isOpen(admin));
    await check('with the E-Stop in it, in full view', () =>
      list(admin)
        .getByRole('button', { name: /E-STOP/i })
        .click({ trial: true, timeout: 1000 })
        .then(() => true),
    );
    await f.shot(admin, 'problems-match', { whole: true });
    await f.laptop(1, { drive: f.slotOf('4438') });
    await f.sleep(3000);
    await check('driving alone leaves it open', () => isOpen(admin));
    await f.laptop(1, { enabled: true });
    await check('which closes as soon as a robot is enabled', async () => !(await isOpen(admin)), 1500);
    await stays('and stays closed', async () => !(await isOpen(admin)), 5000);
    await chip(admin).click();
    await check('the count opens it without covering anything', () =>
      admin.getByRole('region', { name: /needs? fixing/ }).isVisible(),
    );
    await check('no window, nothing in front of the page', async () => !(await admin.getByRole('dialog').count()));
    await f.shot(admin, 'problems-in-use', { whole: true });

    const visitors = {
      tablet: await f.pageOn('lap2', { path: '/match', ...TABLET }),
      home: await f.pageOn('lap2', { path: '/', ...TABLET }),
      tv: await f.pageOn('staff', { path: '/scores', ...f.TV }),
      team: await f.pageOn('lap1', { path: '/4438', ...TABLET }),
      phone: await f.pageOn('staff', { path: '/match', ...f.PHONE }),
    };
    await f.sleep(4000);
    await check('without an admin login there is a count, and no window', async () => {
      const { tablet } = visitors;
      return (await chip(tablet).isVisible()) && !(await isOpen(tablet));
    });
    await chip(visitors.tablet).click();
    await f.sleep(500);
    await check('it says where to log in, and nothing about this computer', async () => {
      const text = await visitors.tablet.getByRole('region', { name: /needs? fixing/ }).innerText();
      return /Log in as an admin to see 1 problem/.test(text) && !/curl|program/.test(text);
    });
    await f.shot(visitors.tablet, 'problems-no-login', { whole: true });
    await check('a TV shows nothing', async () => !(await visitors.tv.getByText(/problem/i).count()));
    await check("a team page doesn't either", async () => !(await chip(visitors.team).count()));
    await check('nor the page teams start on', async () => !(await chip(visitors.home).count()));
    await f.shot(visitors.phone, 'problems-phone-chip', { whole: true });

    await f.laptop(1, { enabled: false });
    await stays(
      'the robot stopping does not bring it back at once',
      async () => !(await isOpen(visitors.phone)),
      20_000,
    );
    await check('half a minute later it does', () => isOpen(visitors.phone), 30_000);
    await f.sleep(500);
    await f.shot(visitors.phone, 'problems-phone', { whole: true });
    await visitors.phone.getByRole('button', { name: 'Not now' }).click();
    await visitors.phone.reload();
    await stays('"Not now" holds after a reload', async () => !(await isOpen(visitors.phone)), 6000);

    const typing = await f.pageOn('staff', { path: '/recordings', ...TABLET, storage: { 'problems-not-now': '{}' } });
    await check('another browser still opens it', () => isOpen(typing));
    restore();
    await check('and it closes by itself when it is fixed', async () => !(await isOpen(typing)), 60_000);
  },

  async network() {
    await f.signIn();
    await f.setField(['4438', '792']);
    const slot = f.slotOf('4438');

    // Another program holding the firewall's lock, which is exit code 4.
    const locked = () => breaks('iptables', 'Another app is currently holding the xtables lock.', 4);
    let mend = locked();
    f.send({ type: 'stationTeamStop', station: slot, stop: true });
    await check("a stop that couldn't cut the robot off", shown('stop-cut'));
    await check('naming the robot', () => about('stop-cut')!.title.includes('4438'));
    mend();
    await check('is tried again until it did', gone('stop-cut'), 5000);
    await check('for real', () => sh('iptables -S FORWARD').includes(`estop-${slot}`));
    mend = locked();
    f.send({ type: 'stationTeamStop', station: slot, stop: false });
    await check('a robot still cut off after its stop was cleared', shown('stop-cut-lift'));
    mend();
    await check('gets through again', gone('stop-cut-lift'), 5000);
    await check('for real', () => !sh('iptables -S FORWARD').includes(`estop-${slot}`));

    // pFMS hands out addresses only with the firmware that leaves it to pFMS,
    // which it looks at as it starts.
    f.fault('radio', { offseason: true });
    const taken = createSocket('udp4').bind(514);
    await restartPfms({ RADIO_RECONCILE_MAX_WAIT_MS: '3000', SYSLOG_ENDPOINT: 'true' });
    await f.signIn();
    await check("the radio's log without its port", shown('syslog'));
    taken.close();
    await check('which works once the port is free', gone('syslog'), 60_000);
    await f.until('DHCP servers', () => sh('pgrep -x dnsmasq || true').trim(), 60_000);

    const restoreCapture = breaks('tcpdump', 'tcpdump: trunk0: packet socket failed', 1);
    const restoreDhcp = breaks('dnsmasq', 'dnsmasq: failed to bind DHCP server socket: Address already in use', 2);
    sh('pkill -x tcpdump; pkill -x dnsmasq; true');
    const dhcp = () => ids().some(id => id.startsWith('dhcp:'));
    await stays(
      'programs that stop are started again before anyone is told',
      () => !dhcp() && !ids().includes('packet-capture'),
      10_000,
    );
    await check('a team without addresses', shown(`dhcp:${slot}`), 40_000);
    await check("robots' replies not watched", shown('packet-capture'), 40_000);
    restoreCapture();
    restoreDhcp();
    await check('both come back by themselves', () => gone('packet-capture')() && !dhcp(), 40_000);
    f.fault('radio', null);

    // The radio says yes to its new teams, and keeps the old ones.
    await f.until('the field', () => f.isOn('4438'), 60_000);
    f.fault('radio', { off: true });
    f.send({ type: 'station', station: f.slotOf('792'), ssid: '', wpaKey: '' });
    await check('a radio that ignores its settings', shown('radio:config'), 120_000);
    f.fault('radio', null);
    await check('once it takes them it goes away', gone('radio:config'), 60_000);
  },

  async around() {
    const slackFile = '/data/slack-config.json';
    await restartPfms({}, () => {
      mkdirSync('/data/games', { recursive: true });
      writeFileSync('/data/games/broken.json', '{"id": "broken"');
      writeFileSync(slackFile, JSON.stringify({ botToken: 'demo', appToken: 'demo', channelId: 'C0' }));
      writeFileSync(
        '/data/self-update.json',
        JSON.stringify({ reverted: { from: '1.0', to: '1.1', at: '2026-01-01', reason: "it didn't answer" } }),
      );
    });
    await f.signIn();
    await check('an update that was undone', shown('update:reverted'));
    f.send({ type: 'resolveProblem', id: 'update:reverted' });
    await check('until someone has seen it', gone('update:reverted'));
    await check("a game file that can't be used", shown('games:broken'));
    rmSync('/data/games/broken.json');
    f.send({ type: 'gameReload' });
    await check('until it is gone', gone('games:broken'));

    await f.setField(['4438']);
    for (const pid of pidsOf('demo-field/camera.ts')) process.kill(pid, 'SIGTERM');
    sh('pkill -x ffmpeg; true');
    f.send({ type: 'captureTimelapseFrame', withActions: false });
    await check('a timelapse photo that failed', shown('timelapse:photo'), 60_000);
    await f.laptop(1, { drive: f.slotOf('4438') });
    await f.sleep(2000);
    await f.laptop(1, { enabled: true });
    await check('a camera that is down', shown('camera:Field cam'), 120_000);
    await check('Slack without internet', shown('slack:connect'), 90_000);
    f.send({ type: 'resolveProblem', id: 'slack:connect' });
    await check('until the field stops using it', gone('slack:connect'));
    await check('which forgets the tokens', () => !readFileSync(slackFile, 'utf8').includes('demo'));
    spawn('bun', ['/app/scripts/demo-field/camera.ts', '/film/field.mp4'], { stdio: 'ignore', detached: true }).unref();
    await check('the camera back again', gone('camera:Field cam'), 120_000);
    await f.laptop(1, { enabled: false });
    f.send({ type: 'captureTimelapseFrame', withActions: false });
    await check('and a photo that works', gone('timelapse:photo'), 60_000);

    await restartPfms({}, () => {
      renameSync('/data/recordings', '/data/recordings.kept');
      mkdirSync('/data/recordings');
      sh('mount -t tmpfs -o size=64m tmpfs /data/recordings');
    });
    await f.signIn();
    await check('a full disk', shown('recording:space'), 30_000);
    await check('which says nothing is recorded', () => about('recording:space')!.title.includes('full'));
    sh('mount -o remount,size=40g /data/recordings');
    await check('until there is room', gone('recording:space'), 120_000);
  },
};

const scene = scenes[process.argv[2]];
if (!scene) throw new Error(`usage: problems.ts <${Object.keys(scenes).join('|')}>`);
await f.connect();
try {
  await scene();
} catch (err) {
  failed++;
  console.log(`FAIL  stopped: ${(err as Error).message}`);
}
await f.closeBrowsers();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
