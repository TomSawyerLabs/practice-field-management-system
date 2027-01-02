import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kiosk } from './kiosk.js';
import { KIOSK_DIR, KIOSK_UNIT, kioskFiles } from './kioskFiles.js';
import type { KioskHost } from './kioskHost.js';
import { ProblemRegistry } from './problems.js';

/** A Debian computer with a display on HDMI, and nothing installed for this. */
class PretendComputer implements KioskHost {
  platform: NodeJS.Platform = 'linux';
  root = true;
  dryRun = false;
  container: string | null = null;
  cores = 4;
  packages = new Set(['kbd']);
  /** What apt would install, by name. */
  candidates: Record<string, string> = { chromium: '156.0', 'chromium-browser': '(none)' };
  canGraphical = 'yes';
  desktop = false;
  apt = true;
  installError: string | null = null;
  /** Commands that fail, by their start. */
  failing: string[] = [];
  ran: string[] = [];
  files = new Map<string, string>([
    ['/etc/os-release', 'ID=debian\n'],
    ['/etc/passwd', 'root:x:0:0:root:/root:/bin/bash\nsam:x:1000:1000:Sam:/home/sam:/bin/bash\n'],
    ['/run/systemd/system/x', ''],
    ['/sys/class/drm/card1/dev', '226:1'],
    ['/sys/class/drm/card1-DP-1/status', 'disconnected\n'],
    ['/sys/class/drm/card1-HDMI-A-1/status', 'connected\n'],
    ['/sys/class/drm/card1-Writeback-1/status', 'unknown\n'],
    ['/sys/class/tty/tty0/active', 'tty1\n'],
    ['/sys/module/kernel/parameters/consoleblank', '600\n'],
  ]);

  async run(command: string, args: string[]) {
    const line = [command, ...args].join(' ');
    this.ran.push(line);
    if (this.failing.some(f => line.startsWith(f))) return { code: 1, out: `${command}: no` };
    const ok = (out = '') => ({ code: 0, out });
    switch (command) {
      case 'dpkg-query':
        return ok(
          args
            .slice(3)
            .map(p => (this.packages.has(p) ? `installed ${p}\n` : `dpkg-query: no packages found matching ${p}\n`))
            .join(''),
        );
      case 'dpkg':
        return ok('amd64\n');
      case 'apt-cache':
        return ok(`${args[1]}:\n  Installed: (none)\n  Candidate: ${this.candidates[args[1]]}\n`);
      case 'apt-get':
        return ok(
          [...args.slice(3), 'dep-a', 'dep-b'].map(p => `Inst ${p} (1.0 Debian [amd64])\nConf ${p}\n`).join(''),
        );
      case 'loginctl':
        return ok(`${this.canGraphical}\n`);
      case 'systemctl':
        return args[0] === 'is-active' ? ok(this.desktop ? 'active\n' : 'inactive\n') : ok();
      case 'useradd': {
        const user = args[args.length - 1];
        const comment = args[args.indexOf('--comment') + 1];
        const home = args[args.indexOf('--home-dir') + 1];
        this.files.set(
          '/etc/passwd',
          `${this.files.get('/etc/passwd')}${user}:x:995:995:${comment}:${home}:/usr/sbin/nologin\n`,
        );
        return ok();
      }
      case 'userdel':
        this.files.set(
          '/etc/passwd',
          this.files.get('/etc/passwd')!.replace(new RegExp(`^${args[args.length - 1]}:.*\n`, 'm'), ''),
        );
        return ok();
      case 'chvt':
        this.files.set('/sys/class/tty/tty0/active', `tty${args[0]}\n`);
        return ok();
      default:
        return ok();
    }
  }
  async has(program: string) {
    return program === 'apt-get' ? this.apt : false;
  }
  read(path: string) {
    return this.files.get(path) ?? null;
  }
  list(dir: string) {
    return [
      ...new Set(
        [...this.files.keys()].filter(f => f.startsWith(`${dir}/`)).map(f => f.slice(dir.length + 1).split('/')[0]),
      ),
    ];
  }
  write(path: string, text: string) {
    this.files.set(path, text);
  }
  remove(path: string) {
    if (this.list(path).length > 0) throw new Error(`${path} isn't empty`);
    this.files.delete(path);
  }
  async install(packages: string[], onOutput: (text: string) => void) {
    this.ran.push(`INSTALL ${packages.join(' ')}`);
    onOutput('Setting up…\n');
    if (this.installError) return this.installError;
    for (const p of packages) {
      const name = p.includes('google-chrome') ? 'google-chrome-stable' : p;
      this.packages.add(name);
      if (/chrom/.test(name)) this.files.set(`/usr/bin/${name}`, '#!/bin/sh\n');
    }
    return null;
  }
  async download(url: string, name: string) {
    this.ran.push(`DOWNLOAD ${url}`);
    this.files.set(`/tmp/pfms-kiosk-1/${name}`, 'deb');
    return `/tmp/pfms-kiosk-1/${name}`;
  }
  /** What the service does when it starts. */
  kioskStarted() {
    this.files.set('/sys/class/tty/tty0/active', 'tty8\n');
  }
}

let dir: string;
let pc: PretendComputer;
let problems: ProblemRegistry;
let now: number;
let speaker: string | null;
let matchRunning: boolean;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kiosk-test-'));
  pc = new PretendComputer();
  problems = new ProblemRegistry();
  now = 1_000_000;
  speaker = null;
  matchRunning = false;
});
afterEach(() => rmSync(dir, { recursive: true }));

const file = () => join(dir, 'kiosk.json');
const make = () =>
  new Kiosk({
    host: pc,
    problems,
    port: 3000,
    speaker: () => speaker,
    matchRunning: () => matchRunning,
    file: file(),
    now: () => now,
  });
const blocked = async () => {
  const kiosk = make();
  await kiosk.look();
  return kiosk.state().options!.blocked;
};
const restarts = () => pc.ran.filter(r => r === 'systemctl restart pfms-kiosk').length;

describe('what the admin is offered', () => {
  test('the packages that are missing, and how many more come along', async () => {
    const kiosk = make();
    await kiosk.look();
    const { options, displays, status } = kiosk.state();
    expect(status).toBe('off');
    expect(displays).toEqual(['HDMI-A-1']);
    expect(options!.blocked).toBeNull();
    expect(options!.browsers.map(b => b.id)).toEqual(['chromium', 'chrome']);
    const [chromium] = options!.browsers;
    expect(chromium.packages).toContain('xserver-xorg-core');
    expect(chromium.packages.at(-1)).toBe('chromium');
    expect(chromium.packages).not.toContain('kbd'); // already there
    expect(chromium.packages).not.toContain('xserver-xorg-legacy');
    expect(chromium.more).toBe(2);
  });

  test('not the Chromium that only fetches a snap', async () => {
    pc.files.set('/etc/os-release', 'ID=ubuntu\nID_LIKE=debian\n');
    pc.candidates = { chromium: '(none)', 'chromium-browser': '2:1snap1-0ubuntu2' };
    const kiosk = make();
    await kiosk.look();
    expect(kiosk.state().options!.browsers.map(b => b.id)).toEqual(['chrome']);
    // Nor when it's installed
    pc.files.set('/usr/bin/chromium-browser', '#!/bin/sh\nexec /snap/bin/chromium "$@"\n');
    await kiosk.look();
    expect(kiosk.state().options!.browsers.map(b => b.id)).toEqual(['chrome']);
  });

  test('a browser that is already there first, with nothing to install', async () => {
    pc.files.set('/usr/bin/google-chrome-stable', '#!/bin/bash\n');
    const kiosk = make();
    await kiosk.look();
    const [first] = kiosk.state().options!.browsers;
    expect(first.id).toBe('chrome');
    expect(first.packages).not.toContain('google-chrome-stable');
  });

  test('a reason when it can’t work here', async () => {
    pc.platform = 'win32';
    expect((await blocked())!.why).toContain('Linux');
    pc = new PretendComputer();
    pc.container = 'Docker';
    expect((await blocked())!.why).toContain('Docker');
    pc = new PretendComputer();
    pc.dryRun = true;
    expect((await blocked())!.why).toContain('dry run');
    pc = new PretendComputer();
    pc.root = false;
    expect((await blocked())!.why).toContain('root');
    pc = new PretendComputer();
    pc.files.delete('/run/systemd/system/x');
    expect((await blocked())!.why).toContain('systemd');
    pc = new PretendComputer();
    for (const f of [...pc.files.keys()]) if (/drm.*(HDMI|DP)/.test(f)) pc.files.delete(f);
    expect(await blocked()).toMatchObject({
      why: expect.stringContaining('display output'),
      command: expect.any(String),
    });
    pc = new PretendComputer();
    pc.canGraphical = 'no';
    expect((await blocked())!.why).toContain('graphics driver');
    pc = new PretendComputer();
    pc.apt = false;
    expect((await blocked())!.why).toContain('Xorg');
  });

  test('no display is not a reason: one can be plugged in later', async () => {
    pc.files.set('/sys/class/drm/card1-HDMI-A-1/status', 'disconnected\n');
    expect(await blocked()).toBeNull();
  });
});

describe('turning it on', () => {
  test('installs, makes the account, and starts the service', async () => {
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    expect(kiosk.state()).toMatchObject({ on: true, job: null, user: 'pfms-kiosk', status: 'starting' });
    expect(pc.read('/etc/passwd')).toContain('pfms-kiosk:x:995:995:pFMS kiosk:/var/lib/pfms-kiosk:/usr/sbin/nologin');
    expect(pc.read(KIOSK_UNIT)).toContain('User=pfms-kiosk');
    expect(pc.read(`${KIOSK_DIR}/session.sh`)).toContain("'/usr/bin/chromium'");
    expect(pc.read('/etc/systemd/system/user-995.slice.d/pfms-kiosk.conf')).toContain('CPUQuota=300%');
    expect(pc.ran).toContain('systemctl enable pfms-kiosk');
    expect(restarts()).toBe(1);
    expect(make().state().on).toBe(true); // and it is remembered
  });

  test('fetches Chrome from Google, and leaves no download behind', async () => {
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chrome');
    expect(pc.ran).toContain('DOWNLOAD https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb');
    expect(pc.ran.find(r => r.startsWith('INSTALL'))).toEndWith(' /tmp/pfms-kiosk-1/google-chrome-stable.deb');
    expect(pc.list('/tmp')).toEqual([]);
    expect(kiosk.state().on).toBe(true);
  });

  test('never uses an account that isn’t its own', async () => {
    const kiosk = make();
    for (const user of ['root', 'sam', 'Sam', '../x', '-r', 'a b', '']) {
      await kiosk.turnOn(user, 'chromium');
      expect(kiosk.state()).toMatchObject({ on: false, job: { status: 'failed' } });
    }
    expect(pc.ran.some(r => /^(INSTALL|useradd|systemctl (enable|restart))/.test(r))).toBe(false);
  });

  test('a failed install changes nothing else, and says why', async () => {
    pc.installError = 'apt-get install failed — see the output';
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    expect(kiosk.state()).toMatchObject({
      on: false,
      job: { status: 'failed', error: pc.installError, log: expect.stringContaining('Setting up') },
    });
    expect(pc.read(KIOSK_UNIT)).toBeNull();
    expect(pc.read('/etc/passwd')).not.toContain('pfms-kiosk');
  });

  test('a service that can’t be started is taken away again', async () => {
    pc.failing = ['systemctl enable'];
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    expect(kiosk.state()).toMatchObject({ on: false, job: { status: 'failed' } });
    expect(pc.list('/etc/pfms-kiosk')).toEqual([]);
    expect(pc.read(KIOSK_UNIT)).toBeNull();
    expect(pc.read('/etc/passwd')).not.toContain('pfms-kiosk');
  });
});

describe('turning it off', () => {
  test('puts the computer back as it was, but for the packages', async () => {
    const before = new Map(pc.files);
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    pc.kioskStarted();
    await kiosk.turnOff();
    expect(kiosk.state()).toMatchObject({ on: false, job: null });
    pc.files.delete('/usr/bin/chromium');
    expect(pc.files).toEqual(before);
    expect(pc.ran).toContain('systemctl disable --now pfms-kiosk');
    expect(pc.ran).toContain('chvt 1');
    expect(pc.ran.find(r => r.includes('setterm'))).toContain('--blank 10 ');
    expect(pc.ran).toContain('userdel --remove pfms-kiosk');
    // Match audio plays through alsa-utils
    expect(kiosk.state().cleanup).toStartWith('sudo apt purge --autoremove xserver-xorg-core ');
    expect(kiosk.state().cleanup).not.toMatch(/alsa-utils|kbd/);
    // Once they're gone there is nothing left to offer
    pc.packages.clear();
    await kiosk.look();
    expect(kiosk.state().cleanup).toBeNull();
  });

  test('works when someone took the account away', async () => {
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    await pc.run('userdel', ['pfms-kiosk']);
    await kiosk.turnOff();
    expect(kiosk.state().on).toBe(false);
    expect(pc.read(KIOSK_UNIT)).toBeNull();
  });

  test('still possible when the settings were lost', async () => {
    await make().turnOn('scoreboard-tv', 'chromium');
    writeFileSync(file(), '{}');
    const kiosk = make();
    expect(kiosk.state()).toMatchObject({ on: true, user: 'scoreboard-tv' });
    await kiosk.turnOff();
    expect(pc.read('/etc/passwd')).not.toContain('scoreboard-tv');
  });
});

describe('looking after it', () => {
  const turnedOn = async () => {
    const kiosk = make();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    pc.kioskStarted();
    kiosk.setConnected(true);
    return kiosk;
  };

  test('showing, once the page on the display connects', async () => {
    const kiosk = await turnedOn();
    expect(kiosk.state().status).toBe('showing');
    pc.files.set('/sys/class/tty/tty0/active', 'tty1\n');
    expect(kiosk.state().status).toBe('hidden');
  });

  test('leaves a working one alone, also when pFMS restarts', async () => {
    const kiosk = await turnedOn();
    await kiosk.check();
    const again = make();
    await again.check();
    expect(restarts()).toBe(1);
  });

  test('brings changed files along, but not during a match', async () => {
    const kiosk = await turnedOn();
    speaker = "Bob's USB Audio";
    matchRunning = true;
    await kiosk.check();
    expect(restarts()).toBe(1);
    matchRunning = false;
    await kiosk.check();
    expect(restarts()).toBe(2);
    expect(pc.read(`${KIOSK_DIR}/session.sh`)).toContain(`field_speaker='Bob'\\''s USB Audio'`);
  });

  test.each([
    ['went away', true, [0.5, 5.5, 20.5, 35.5]],
    ['never came', false, [1.5, 6.5, 21.5, 36.5]],
  ])('starts it over when the page %s, less and less often', async (_, wasThere, expected) => {
    let kiosk = await turnedOn();
    if (wasThere) kiosk.setConnected(false);
    else kiosk = make(); // pFMS restarted
    const at: number[] = [];
    const start = now;
    for (; now < start + 45 * 60_000; now += 5_000) {
      const before = restarts();
      await kiosk.check();
      if (restarts() > before) at.push((now - start) / 60_000);
    }
    expect(at).toEqual(expected);
    expect(problems.has('kiosk:stuck')).toBe(true);
    kiosk.setConnected(true);
    expect(problems.has('kiosk:stuck')).toBe(false);
  });

  test('a display that is off isn’t a problem, unless there never was one', async () => {
    const kiosk = await turnedOn();
    kiosk.setConnected(false);
    pc.files.set('/sys/class/drm/card1-HDMI-A-1/status', 'disconnected\n');
    now += 60 * 60_000;
    await kiosk.check();
    expect(kiosk.state().status).toBe('no-display');
    expect(restarts()).toBe(1);
    expect(problems.has('kiosk:no-display')).toBe(false);
    await kiosk.turnOff();
    await kiosk.turnOn('pfms-kiosk', 'chromium');
    expect(problems.has('kiosk:no-display')).toBe(true);
  });

  test('says so when its browser or account is gone', async () => {
    const kiosk = await turnedOn();
    pc.files.delete('/usr/bin/chromium');
    await kiosk.check();
    expect(problems.list().find(p => p.id === 'kiosk:setup')?.adminDetail).toContain('Chromium');
    await kiosk.turnOff();
    expect(problems.list()).toEqual([]);
  });

  test('the name is kept', async () => {
    const kiosk = await turnedOn();
    kiosk.rename('  Pit TV ');
    kiosk.rename('   ');
    expect(kiosk.name).toBe('Pit TV');
    expect(JSON.parse(readFileSync(file(), 'utf-8')).name).toBe('Pit TV');
  });
});

describe('the files', () => {
  const files = kioskFiles({
    user: 'pfms-kiosk',
    uid: 995,
    cores: 1,
    browser: '/usr/bin/chromium',
    port: 3000,
    speaker: null,
  });

  test('the browser runs as the kiosk’s account, and only reaches this computer', () => {
    expect(files.get(KIOSK_UNIT)).toMatch(/^User=pfms-kiosk$/m);
    expect(files.get(KIOSK_UNIT)).toMatch(/^Restart=always$/m);
    const session = files.get(`${KIOSK_DIR}/session.sh`)!;
    expect(session).toContain('http://127.0.0.1:3000/scores?display=wired');
    expect(session).toContain("--host-rules='MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'");
    expect(session).not.toContain('--no-sandbox');
  });

  test.skipIf(process.platform === 'win32')('the scripts are valid bash', () => {
    for (const name of ['start.sh', 'session.sh']) {
      const { stderr, status } = spawnSync('bash', ['-n'], { input: files.get(`${KIOSK_DIR}/${name}`) });
      expect(String(stderr)).toBe('');
      expect(status).toBe(0);
    }
  });
});
