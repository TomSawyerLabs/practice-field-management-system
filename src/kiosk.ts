/**
 * Kiosk mode: the scoreboard, full screen, on a display plugged into the pFMS
 * computer. An admin turns it on from /setup or /admin; pFMS installs what is
 * missing, makes an account for the browser, and sets up a service that runs
 * it (src/kioskFiles.ts). Turning it off takes all of that away again, except
 * the packages, which something else may have come to need.
 *
 * From then on pFMS only looks after it: it brings the files up to date, says
 * whether the picture is there, and starts the browser over when it isn't. The
 * picture "is there" when the page itself has reported in, which covers every
 * way it can fail. Nothing here is waited for by anything that runs the field.
 */
import { dirname } from 'node:path';
import { kioskFiles, KIOSK_CONSOLE, KIOSK_DIR, KIOSK_RUN_DIR, KIOSK_SERVICE, KIOSK_UNIT } from './kioskFiles.js';
import type { KioskHost } from './kioskHost.js';
import type { ProblemInput, ProblemRegistry } from './problems.js';
import { loadStore, saveStore } from './storeFiles.js';
import type { KioskBrowser, KioskBrowserId, KioskOptions, KioskState, KioskStatus } from './types.js';

const DEFAULT_FILE = 'kiosk.json';
const WHAT = 'wired display settings';

const CHECK_MS = 5_000;
/** How long the picture may take to come up before something is wrong. */
const PATIENCE_MS = 60_000;
/** When to start a browser over that shows nothing, after the last time. */
const RESTART_AFTER_MS = [90_000, 5 * 60_000, 15 * 60_000];
/** The first time, if it was there and went: a page is back within seconds of
 *  a restart of pFMS, and a crashed one never is. */
const LOST_AFTER_MS = 30_000;

/** Marks an account as made here. pFMS uses and removes no other. */
const ACCOUNT_COMMENT = 'pFMS kiosk';
const ACCOUNT_NAME = /^[a-z_][a-z0-9_-]{0,31}$/;

/** Everything but the browser: [package, a program in it]. */
const PACKAGES: [name: string, program: string | null][] = [
  ['xserver-xorg-core', 'Xorg'],
  ['xserver-xorg-input-libinput', null],
  ['xinit', 'xinit'],
  ['xauth', 'xauth'],
  ['x11-xserver-utils', 'xrandr'],
  ['libgl1-mesa-dri', null],
  ['kbd', 'chvt'],
  ['alsa-utils', 'amixer'],
  ['fonts-liberation', null],
  ['fonts-noto-color-emoji', null],
];
/** Not offered for removal: pFMS plays the match sounds with it. */
const KEPT = new Set(['alsa-utils']);

const CHROME_PACKAGE = 'google-chrome-stable';
const chromeUrl = (arch: string) => `https://dl.google.com/linux/direct/${CHROME_PACKAGE}_current_${arch}.deb`;

const PROGRAMS: Record<KioskBrowserId, string[]> = {
  chromium: ['/usr/bin/chromium', '/usr/bin/chromium-browser'],
  chrome: ['/usr/bin/google-chrome-stable'],
};
const LABELS: Record<KioskBrowserId, string> = { chromium: 'Chromium', chrome: 'Google Chrome' };

interface Saved {
  on: boolean;
  user: string;
  browser: KioskBrowserId;
  name: string;
  /** Packages that weren't here before pFMS installed them for this. */
  installed: string[];
  /** The console that was in front before, and its blanking time (s). */
  console: string | null;
  blank: number;
  /** It has been on a display since it was turned on. */
  seen: boolean;
}

const FRESH: Saved = {
  on: false,
  user: 'pfms-kiosk',
  browser: 'chromium',
  name: 'Wired display',
  installed: [],
  console: null,
  blank: 0,
  seen: false,
};

export interface KioskDeps {
  host: KioskHost;
  problems: ProblemRegistry;
  /** The port pFMS serves its pages on. */
  port: number;
  /** The sound card of the field speaker. */
  speaker: () => string | null;
  /** A working picture isn't interrupted during a match. */
  matchRunning: () => boolean;
  file?: string;
  now?: () => number;
}

type Blocked = NonNullable<KioskOptions['blocked']>;

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

export class Kiosk {
  private readonly host: KioskHost;
  private readonly file: string;
  private readonly now: () => number;
  private saved: Saved = { ...FRESH };
  private options: KioskOptions | null = null;
  private job: KioskState['job'] = null;
  private displays: string[] = [];
  /** The scoreboard page on the display is connected. */
  private connected = false;
  private darkSince: number;
  /** It was there since pFMS started. */
  private wasThere = false;
  /** Times it was started over since the picture was last there. */
  private restarts = 0;
  private restartedAt: number;
  /** Why the last check couldn't do its work. */
  private checkError: string | null = null;
  private checking = false;
  private looking: Promise<void> | null = null;
  private last = '';
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: KioskDeps) {
    this.host = deps.host;
    this.file = deps.file ?? DEFAULT_FILE;
    this.now = deps.now ?? Date.now;
    this.darkSince = this.restartedAt = this.now();
    loadStore(
      this.file,
      { what: WHAT, lost: "pFMS doesn't know how the display plugged into its computer was set up." },
      parsed => {
        this.saved = parseSaved(parsed);
      },
    );
    // Its settings are gone but it is still installed: look after it, so that
    // it can be turned off.
    const unit = this.saved.on ? null : this.host.read(KIOSK_UNIT);
    const user = unit?.match(/^User=(.+)$/m)?.[1];
    if (user) this.saved = { ...this.saved, on: true, user, browser: this.installedBrowsers()[0] ?? 'chromium' };
    this.displays = this.connectedDisplays();
  }

  start(): void {
    setInterval(() => void this.check(), CHECK_MS).unref();
    void this.check();
  }

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  state(): KioskState {
    const { on, name, user, installed } = this.saved;
    const removable = on ? [] : installed.filter(p => !KEPT.has(p));
    return {
      type: 'kioskState',
      on,
      status: this.status(),
      displays: this.displays,
      name,
      user,
      options: this.options,
      job: this.job,
      cleanup: removable.length > 0 ? `sudo apt purge --autoremove ${removable.join(' ')}` : null,
    };
  }

  /** Whether the page on the display may say that it is there. */
  get on(): boolean {
    return this.saved.on;
  }

  get name(): string {
    return this.saved.name;
  }

  rename(name: string): void {
    const clean = name.trim().slice(0, 60);
    if (clean) this.save({ name: clean });
  }

  /** The scoreboard page on the display connected or went away. */
  setConnected(connected: boolean): void {
    if (connected === this.connected) return;
    this.connected = connected;
    this.darkSince = this.restartedAt = this.now();
    this.restarts = 0;
    this.wasThere ||= connected;
    if (connected && !this.saved.seen) this.save({ seen: true });
    this.changed();
  }

  // ── What this computer can do ─────────────────────────────────────

  /** Work out the options again. */
  look(): Promise<void> {
    this.looking ??= this.findOptions()
      .then(options => {
        this.options = options;
        this.changed();
      })
      .finally(() => (this.looking = null));
    return this.looking;
  }

  private async findOptions(): Promise<KioskOptions> {
    const blocked = this.cannotEver() ?? (await this.noScreen());
    if (blocked) return { blocked, browsers: [], desktop: false };

    const apt = await this.host.has('apt-get');
    if (apt) {
      // Someone may have removed them since.
      const installed = await this.installedOf(this.saved.installed);
      if (installed.length < this.saved.installed.length) this.save({ installed });
    }
    const missing = apt ? await this.missingPackages() : await this.missingPrograms();
    const browsers = apt
      ? await this.browsersWithApt(missing)
      : this.installedBrowsers().map(id => ({ id, label: LABELS[id], packages: [], more: 0 }));
    const desktop = (await this.host.run('systemctl', ['is-active', 'display-manager'])).out.trim() === 'active';
    return {
      blocked:
        !apt && missing.length > 0
          ? {
              why: `pFMS can't install programs on this kind of Linux, and ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`,
              steps: ['Install them with its own package manager.', 'Press Check again.'],
            }
          : browsers.length === 0
            ? {
                why: 'pFMS finds no browser it can use on the pFMS computer.',
                steps: ['Install Chromium or Google Chrome on it, but not the snap version.', 'Press Check again.'],
              }
            : null,
      browsers,
      desktop,
    };
  }

  /** What no amount of installing changes. */
  private cannotEver(): Blocked | null {
    const { platform, container, root, dryRun } = this.host;
    if (platform !== 'linux') return { why: 'pFMS can only do this when it runs on Linux.' };
    if (dryRun) return { why: 'This is a dry run, which changes nothing on the pFMS computer.' };
    if (container) {
      return {
        why: `pFMS runs in ${container}, where it can't reach the computer's screen.`,
        steps: ['To use this, run pFMS directly on the computer instead.'],
      };
    }
    if (!this.host.list('/run/systemd').includes('system')) {
      return { why: "The pFMS computer doesn't use systemd, which pFMS needs to keep the browser running." };
    }
    if (!root) {
      return {
        why: "pFMS isn't running as root, so it can't set this up.",
        steps: ['Run pFMS as a service. The last step on the setup page does that.'],
      };
    }
    return null;
  }

  /** Nowhere to put a picture. */
  private async noScreen(): Promise<Blocked | null> {
    const graphics = {
      steps: [
        "If the computer has two sets of outputs, plug the display into the graphics card's. Otherwise, check in its BIOS settings that the outputs are turned on.",
        'Run the command below on the pFMS computer. It lists the graphics hardware, which needs a line that says "Kernel driver in use".',
        'Press Check again.',
      ],
      command: 'lspci -nnk | grep -iA3 -E "vga|3d|display"',
    };
    if (this.host.list('/sys/class/drm').every(name => !CONNECTOR.test(name))) {
      return { why: 'Linux finds no HDMI, DisplayPort, or other display output on the pFMS computer.', ...graphics };
    }
    const seat = await this.host.run('loginctl', ['show-seat', 'seat0', '-p', 'CanGraphical', '--value']);
    if (seat.out.trim() !== 'yes') {
      return { why: "Linux has no working graphics driver for the pFMS computer's display outputs.", ...graphics };
    }
    return null;
  }

  /** Those of these packages that are installed. */
  private async installedOf(names: string[]): Promise<string[]> {
    if (names.length === 0) return [];
    const { out } = await this.host.run('dpkg-query', ['-W', '-f', '${db:Status-Status} ${Package}\n', ...names]);
    const installed = new Set([...out.matchAll(/^installed (\S+)$/gm)].map(m => m[1]));
    return names.filter(name => installed.has(name));
  }

  private async missingPackages(): Promise<string[]> {
    const names = PACKAGES.map(([name]) => name);
    const installed = await this.installedOf(names);
    return names.filter(name => !installed.includes(name));
  }

  private async missingPrograms(): Promise<string[]> {
    const missing: string[] = [];
    for (const [, program] of PACKAGES) if (program && !(await this.host.has(program))) missing.push(program);
    return missing;
  }

  private async browsersWithApt(missing: string[]): Promise<KioskBrowser[]> {
    const installed = this.installedBrowsers();
    const choices: { id: KioskBrowserId; install: string | null }[] = installed.map(id => ({ id, install: null }));
    if (!installed.includes('chromium')) {
      const name = await this.chromiumPackage();
      if (name) choices.push({ id: 'chromium', install: name });
    }
    if (!installed.includes('chrome')) {
      const arch = (await this.host.run('dpkg', ['--print-architecture'])).out.trim();
      if (arch === 'amd64' || arch === 'arm64') choices.push({ id: 'chrome', install: CHROME_PACKAGE });
    }
    return Promise.all(
      choices.map(async ({ id, install }) => {
        const packages = install ? [...missing, install] : missing;
        // Chrome comes from Google, so apt knows nothing about it yet.
        const known = packages.filter(p => p !== CHROME_PACKAGE);
        const more = known.length === 0 ? 0 : await this.comingAlong(known);
        return { id, label: LABELS[id], packages, more };
      }),
    );
  }

  /** How many packages apt would add to these. */
  private async comingAlong(packages: string[]): Promise<number | null> {
    const { code, out } = await this.host.run('apt-get', ['install', '-s', '--no-install-recommends', ...packages]);
    if (code !== 0) return null;
    return Math.max(0, [...out.matchAll(/^Inst /gm)].length - packages.length);
  }

  /** Chromium's package here, when it's a real one: Ubuntu's only fetches the
   *  snap, which can't start from a service. */
  private async chromiumPackage(): Promise<string | null> {
    for (const name of ['chromium', 'chromium-browser']) {
      const { out } = await this.host.run('apt-cache', ['policy', name]);
      const candidate = out.match(/^\s*Candidate: (\S+)$/m)?.[1];
      if (candidate && candidate !== '(none)' && !candidate.includes('snap')) return name;
    }
    // A new Debian has no package lists until the first `apt-get update`.
    return /^ID=debian$/m.test(this.host.read('/etc/os-release') ?? '') ? 'chromium' : null;
  }

  private installedBrowsers(): KioskBrowserId[] {
    return (['chromium', 'chrome'] as const).filter(id => this.program(id) !== null);
  }

  private program(id: KioskBrowserId): string | null {
    return (
      PROGRAMS[id].find(path => {
        const text = this.host.read(path);
        return text !== null && !text.includes('/snap/');
      }) ?? null
    );
  }

  // ── On and off ────────────────────────────────────────────────────

  async turnOn(user: string, browser: KioskBrowserId): Promise<void> {
    if (this.saved.on || !this.begin('on')) return;
    try {
      if (!ACCOUNT_NAME.test(user)) {
        throw new Error(
          'An account name starts with a lowercase letter, has only lowercase letters, digits, -, and _, and is at most 32 characters long.',
        );
      }
      const account = this.account(user);
      if (account && !account.ours) {
        throw new Error(`There's already an account called ${user} on the pFMS computer. Choose another name.`);
      }
      const options = await this.findOptions();
      if (options.blocked) throw new Error(options.blocked.why);
      const choice = options.browsers.find(b => b.id === browser);
      if (!choice) throw new Error("That browser can't be used on the pFMS computer.");

      await this.install(choice.packages);
      if (!this.program(browser)) throw new Error(`${choice.label} was installed, but pFMS can't find it.`);
      if (!account) {
        this.log(`Making the account ${user}\n`);
        await this.must('useradd', [
          '--system',
          '--create-home',
          ...['--home-dir', homeOf(user)],
          ...['--shell', '/usr/sbin/nologin'],
          ...['--comment', ACCOUNT_COMMENT, user],
        ]);
      }
      this.darkSince = this.now();
      this.save({
        on: true,
        user,
        browser,
        seen: false,
        console: this.frontConsole(),
        blank: Number(this.host.read('/sys/module/kernel/parameters/consoleblank')) || 0,
      });
      this.log('Starting it\n');
      try {
        await this.apply();
      } catch (err) {
        await this.takeAway().catch(also => this.log(`${reason(also)}\n`));
        throw err;
      }
      console.log(`Kiosk: on, as ${user} with ${choice.label}`);
      this.end();
    } catch (err) {
      this.end(reason(err));
    }
    await this.look();
    await this.check();
  }

  async turnOff(): Promise<void> {
    if (!this.saved.on || !this.begin('off')) return;
    try {
      await this.takeAway();
      console.log('Kiosk: off');
      this.end();
    } catch (err) {
      this.end(reason(err));
    }
    await this.look();
    await this.check();
  }

  /** Start the browser over. */
  async restart(): Promise<void> {
    if (!this.saved.on || this.job?.status === 'running') return;
    this.restartedAt = this.now();
    await this.must('systemctl', ['restart', KIOSK_SERVICE]);
  }

  private async install(packages: string[]): Promise<void> {
    if (packages.length === 0) return;
    const onOutput = (text: string) => this.log(text);
    let chrome: string | null = null;
    try {
      if (packages.includes(CHROME_PACKAGE)) {
        const arch = (await this.host.run('dpkg', ['--print-architecture'])).out.trim();
        this.log(`Downloading ${chromeUrl(arch)}\n`);
        chrome = await this.host.download(chromeUrl(arch), `${CHROME_PACKAGE}.deb`);
      }
      const error = await this.host.install(
        packages.map(p => (p === CHROME_PACKAGE && chrome ? chrome : p)),
        onOutput,
      );
      if (error) throw new Error(error);
      this.save({ installed: [...new Set([...this.saved.installed, ...packages])] });
    } finally {
      if (chrome) {
        this.host.remove(chrome);
        this.host.remove(dirname(chrome));
      }
    }
  }

  /** Write what has changed and start it. */
  private async apply(): Promise<void> {
    for (const [path, text] of this.files()) if (this.host.read(path) !== text) this.host.write(path, text);
    await this.must('systemctl', ['daemon-reload']);
    await this.must('systemctl', ['enable', KIOSK_SERVICE]);
    await this.must('systemctl', ['restart', KIOSK_SERVICE]);
    this.restartedAt = this.darkSince = this.now();
  }

  /** Undo all of turnOn but the packages. */
  private async takeAway(): Promise<void> {
    const { user, console: front, blank } = this.saved;
    const account = this.account(user);
    this.log('Stopping it\n');
    // Not there (any more) is fine: what has to be gone is checked below.
    await this.host.run('systemctl', ['disable', '--now', KIOSK_SERVICE]);
    if (this.frontConsole() === `tty${KIOSK_CONSOLE}`) {
      await this.host.run('chvt', [front?.match(/^tty(\d+)$/)?.[1] ?? '1']);
    }
    await this.host.run('sh', ['-c', `TERM=linux setterm --blank ${Math.ceil(blank / 60)} >/dev/tty${KIOSK_CONSOLE}`]);

    if (account?.ours) {
      this.log(`Removing the account ${user}\n`);
      await this.host.run('loginctl', ['terminate-user', user]);
      let removed = { code: 1, out: '' };
      for (let tries = 0; tries < 10 && this.account(user); tries++) {
        if (tries > 0) await new Promise(resolve => setTimeout(resolve, 1000)); // its programs are still ending
        removed = await this.host.run('userdel', ['--remove', user]);
      }
      if (this.account(user)) throw new Error(`The account ${user} couldn't be removed: ${removed.out.trim()}`);
      const limits = `/etc/systemd/system/user-${account.uid}.slice.d`;
      this.host.remove(`${limits}/${KIOSK_SERVICE}.conf`);
      this.host.remove(limits);
    }
    for (const name of this.host.list(KIOSK_DIR)) this.host.remove(`${KIOSK_DIR}/${name}`);
    this.host.remove(KIOSK_DIR);
    this.host.remove(KIOSK_UNIT);
    await this.must('systemctl', ['daemon-reload']);
    await this.host.run('systemctl', ['reset-failed', KIOSK_SERVICE]); // being stopped counts as failing
    this.connected = false;
    this.checkError = null;
    this.save({ on: false });
  }

  // ── Looking after it ──────────────────────────────────────────────

  async check(): Promise<void> {
    if (this.checking || this.job?.status === 'running') return;
    this.checking = true;
    try {
      this.displays = this.connectedDisplays();
      if (this.saved.on) await this.lookAfter();
      this.checkError = null;
    } catch (err) {
      if (this.checkError !== reason(err)) console.error(`Kiosk: ${reason(err)}`);
      this.checkError = reason(err);
    } finally {
      this.checking = false;
    }
    this.changed();
  }

  private async lookAfter(): Promise<void> {
    const blocked = this.cannotEver();
    if (blocked) throw new Error(blocked.why);
    const stale = [...this.files()].some(([path, text]) => this.host.read(path) !== text);
    if (stale) {
      if (this.deps.matchRunning()) return;
      console.log('Kiosk: bringing its files up to date');
      return this.apply();
    }
    if (this.connected || this.displays.length === 0) return;
    const wait =
      this.restarts === 0 && this.wasThere
        ? LOST_AFTER_MS
        : RESTART_AFTER_MS[Math.min(this.restarts, RESTART_AFTER_MS.length - 1)];
    if (this.now() - this.restartedAt < wait) return;
    console.warn(`Kiosk: no scoreboard on the display for ${Math.round(wait / 1000)} s, starting it over`);
    this.restarts++;
    await this.restart();
  }

  private status(): KioskStatus {
    if (!this.saved.on) return 'off';
    if (this.displays.length === 0) return 'no-display';
    if (this.connected) return this.frontConsole() === `tty${KIOSK_CONSOLE}` ? 'showing' : 'hidden';
    return this.now() - this.darkSince < PATIENCE_MS ? 'starting' : 'stuck';
  }

  private files(): Map<string, string> {
    const { user, browser } = this.saved;
    const account = this.account(user);
    if (!account?.ours) throw new Error(`Its account, ${user}, is gone from the pFMS computer.`);
    const program = this.program(browser);
    if (!program) throw new Error(`Its browser, ${LABELS[browser]}, is gone from the pFMS computer.`);
    return kioskFiles({
      user,
      uid: account.uid,
      cores: this.host.cores,
      browser: program,
      port: this.deps.port,
      speaker: this.deps.speaker(),
    });
  }

  private account(user: string): { uid: number; ours: boolean } | null {
    for (const line of (this.host.read('/etc/passwd') ?? '').split('\n')) {
      const [name, , uid, , comment] = line.split(':');
      if (name === user) return { uid: Number(uid), ours: Number(uid) > 0 && comment === ACCOUNT_COMMENT };
    }
    return null;
  }

  private connectedDisplays(): string[] {
    return this.host
      .list('/sys/class/drm')
      .filter(name => this.host.read(`/sys/class/drm/${name}/status`)?.trim() === 'connected')
      .flatMap(name => name.match(CONNECTOR)?.[1] ?? []);
  }

  private frontConsole(): string | null {
    return this.host.read('/sys/class/tty/tty0/active')?.trim() || null;
  }

  // ── Telling people ────────────────────────────────────────────────

  private changed(): void {
    this.deps.problems.setGroup('kiosk:', this.findProblems());
    const now = JSON.stringify(this.state());
    if (now === this.last) return;
    this.last = now;
    for (const fn of this.listeners) fn();
  }

  private findProblems(): Map<string, ProblemInput> {
    const found = new Map<string, ProblemInput>();
    if (!this.saved.on || this.job?.status === 'running' || this.host.dryRun) return found;
    const common = {
      severity: 'warning' as const,
      actions: [{ kind: 'open' as const, href: '/admin#scoring', label: 'Open Wired display settings' }],
    };
    const restart = { label: 'Restart display', run: () => this.restart() };
    const status = this.status();
    if (this.checkError) {
      found.set('kiosk:setup', {
        ...common,
        title: "pFMS can't look after the wired display",
        detail: 'The scoreboard on the display plugged into the pFMS computer may be missing or out of date.',
        adminDetail: this.checkError,
        steps: ['Turn the wired display off and on again. That sets it up from scratch.'],
      });
    } else if (status === 'stuck') {
      const step = this.host.read(`${KIOSK_RUN_DIR}/state`)?.trim();
      found.set('kiosk:stuck', {
        ...common,
        title: "The scoreboard isn't showing on the wired display",
        detail: 'A display is plugged into the pFMS computer, but the scoreboard page on it never connected.',
        adminDetail: `The display is on ${this.displays.join(', ')}. ${step ? `The browser got as far as "${step}".` : 'The service that runs the browser is not running.'}`,
        steps: [
          'Press Restart display, and give it a minute.',
          "If that doesn't help, the command below, on the pFMS computer, shows what the browser says.",
        ],
        command: `sudo journalctl -t ${KIOSK_SERVICE} -n 50`,
        note: 'pFMS also tries again by itself every few minutes.',
        resolve: restart,
        after: 30_000,
      });
    } else if (status === 'hidden') {
      found.set('kiosk:hidden', {
        ...common,
        title: 'The wired display shows something else',
        detail: 'The scoreboard is running on the pFMS computer, behind its login prompt or desktop.',
        steps: [`Press Restart display, or Ctrl+Alt+F${KIOSK_CONSOLE} on the computer's keyboard, to bring it back.`],
        resolve: restart,
        after: 5 * 60_000,
      });
    } else if (status === 'no-display' && !this.saved.seen) {
      // Once it has been seen, a missing display is usually a TV that is off.
      found.set('kiosk:no-display', {
        ...common,
        title: 'No display is plugged into the pFMS computer',
        detail: 'The wired display is turned on, but pFMS has never detected a TV or monitor.',
        steps: [
          'Turn the TV on, and choose the input the pFMS computer is plugged into.',
          "Check both ends of the cable. If the computer has two sets of outputs, use the graphics card's.",
        ],
        note: 'The scoreboard appears by itself when pFMS finds a display.',
        after: 2 * 60_000,
      });
    }
    return found;
  }

  // ── Plumbing ──────────────────────────────────────────────────────

  private begin(kind: 'on' | 'off'): boolean {
    if (this.job?.status === 'running') return false;
    this.job = { kind, status: 'running', log: '' };
    this.changed();
    return true;
  }

  private end(error?: string): void {
    if (!this.job) return;
    if (error) console.error(`Kiosk: turning it ${this.job.kind} failed: ${error}`);
    this.job = error ? { ...this.job, status: 'failed', error } : null;
    this.changed();
  }

  private log(text: string): void {
    if (!this.job) return;
    this.job = { ...this.job, log: (this.job.log + text).slice(-8192) };
    this.changed();
  }

  /** Run a program that has to work. */
  private async must(command: string, args: string[]): Promise<void> {
    const { code, out } = await this.host.run(command, args);
    if (code !== 0) throw new Error(`${command} ${args.join(' ')} failed: ${out.trim() || `code ${code}`}`);
  }

  private save(change: Partial<Saved>): void {
    this.saved = { ...this.saved, ...change };
    saveStore(this.file, WHAT, JSON.stringify(this.saved, null, 2));
    this.changed();
  }
}

/** A display output, as the kernel names them: "card1-HDMI-A-1". */
const CONNECTOR = /^card\d+-(?!Writeback)(.+)$/;

const homeOf = (user: string) => `/var/lib/${user}`;

function parseSaved(raw: Partial<Saved>): Saved {
  const text = (value: unknown, fallback: string) => (typeof value === 'string' && value ? value : fallback);
  const user = text(raw.user, FRESH.user);
  return {
    on: raw.on === true,
    user: ACCOUNT_NAME.test(user) ? user : FRESH.user,
    browser: raw.browser === 'chrome' ? 'chrome' : 'chromium',
    name: text(raw.name, FRESH.name),
    installed: Array.isArray(raw.installed) ? raw.installed.filter(p => typeof p === 'string') : [],
    console: typeof raw.console === 'string' ? raw.console : null,
    blank: typeof raw.blank === 'number' ? raw.blank : 0,
    seen: raw.seen === true,
  };
}
