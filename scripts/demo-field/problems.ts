/**
 * Breaks the demo field in the ways a real one breaks, checks that the pages
 * say so to the right people, fixes it, and checks that they stop saying it:
 *
 *   scripts/demo-field/run.sh <output folder> problems-new problems-links problems-files problems-use
 *
 *   new     a field nobody has set up yet
 *   links   a missing program, the cable to the switch, the radio
 *   files   settings, data files, ports and ffmpeg
 *   use     who sees what, and that nothing gets in the way of running robots
 *
 * Each has a field of its own, and takes one to three minutes. Exits 1 if
 * anything failed.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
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

const scenes: Record<string, () => Promise<void>> = {
  async new() {
    await restartPfms({ VLAN_INTERFACE: undefined, LAN_URL: undefined }, () => {
      for (const file of ['setup-config.json', 'admin-auth.json']) rmSync(`/data/${file}`, { force: true });
    });
    await check('a new field is one problem, not a list', () => ids().join() === 'setup:new');
    const page = await f.pageOn('staff', { path: '/', ...TABLET });
    await check('whoever opens a page is told', () => isOpen(page));
    await f.sleep(500);
    await f.shot(page, 'problems-new');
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
    await f.shot(page, 'problems-tools');
    await page.getByRole('button', { name: 'Install missing tools' }).click();
    await check(
      'an install that fails says why',
      () =>
        page
          .getByText(/apt-get/)
          .first()
          .isVisible(),
      60_000,
    );
    await f.shot(page, 'problems-tools-failed');
    restore();
    await check('with the program back it goes away', clean, 40_000);
    await check(
      'and so does the list',
      async () =>
        !(await list(page)
          .getByText(/programs that are missing/)
          .count()),
    );

    sh('ip -n radio link set trunk1 down');
    await stays('a cable that comes loose for a moment is not shown', gone('setup:link'), 8000);
    await check('a cable that stays unplugged is', shown('setup:link'), 90_000);
    await check('and not what follows from it', () => !ids().includes('setup:radio'));
    await f.shot(page, 'problems-cable');
    sh('ip -n radio link set trunk1 up');
    await check('plugged in again, it goes away', clean, 60_000);

    for (const pid of pidsOf('demo-field/radio.ts')) process.kill(pid, 'SIGSTOP');
    await stays('a radio that stops answering is given time', gone('setup:radio'), 30_000);
    await check('then it is shown', shown('setup:radio'), 120_000);
    const team = await f.pageOn('lap1', { path: '/4438', ...TABLET });
    await check('a team page says it in a line', () => team.getByText('The field radio is down').isVisible());
    await f.shot(team, 'problems-radio-team');
    const csa = await f.pageOn('staff', { path: '/csa', ...TABLET });
    await f.sleep(3000);
    await check(
      'the CSA page says it once',
      async () => (await csa.getByText(/radio (isn't|is not) answering/i).count()) <= 1,
    );
    await f.shot(csa, 'problems-radio-csa');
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
    await f.shot(page, 'problems-many');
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
    await f.shot(admin, 'problems-match');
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
    await f.shot(admin, 'problems-in-use');

    const visitors = {
      tablet: await f.pageOn('lap2', { path: '/', ...TABLET }),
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
    await check('it says what is wrong, and where to log in', async () => {
      const text = await visitors.tablet.getByRole('region', { name: /needs? fixing/ }).innerText();
      return /A program some checks need is missing/.test(text) && /Log in/.test(text) && !/curl/.test(text);
    });
    await f.shot(visitors.tablet, 'problems-no-login');
    await check('a TV shows nothing', async () => !(await visitors.tv.getByText(/problem/i).count()));
    await check("a team page doesn't either", async () => !(await chip(visitors.team).count()));
    await f.shot(visitors.phone, 'problems-phone-chip');

    await f.laptop(1, { enabled: false });
    await stays(
      'the robot stopping does not bring it back at once',
      async () => !(await isOpen(visitors.phone)),
      20_000,
    );
    await check('half a minute later it does', () => isOpen(visitors.phone), 30_000);
    await f.sleep(500);
    await f.shot(visitors.phone, 'problems-phone');
    await visitors.phone.getByRole('button', { name: 'Not now' }).click();
    await visitors.phone.reload();
    await stays('"Not now" holds after a reload', async () => !(await isOpen(visitors.phone)), 6000);

    const typing = await f.pageOn('staff', { path: '/recordings', ...TABLET, storage: { 'problems-not-now': '{}' } });
    await check('another browser still opens it', () => isOpen(typing));
    restore();
    await check('and it closes by itself when it is fixed', async () => !(await isOpen(typing)), 60_000);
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
