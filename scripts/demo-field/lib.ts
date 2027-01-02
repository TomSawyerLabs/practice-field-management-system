/**
 * Running the demo field from the picture script (node, in the container's
 * main namespace): messages to pFMS as its pages send them, orders for the
 * laptops, faults for the robots, and browsers sitting on a given device.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright';
import { FAULTS_FILE, LAPTOPS, PFMS_IP, WAITING_TEAMS, laptopIp, wpaKeyOf, type Faults } from './teams.ts';

// Playwright is installed in /shots, not among pFMS's dependencies.
const { chromium } = createRequire('/shots/')('playwright') as typeof import('playwright');

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const BASE = `http://${PFMS_IP}`;
export const OUT = process.env.OUT ?? '/out';
mkdirSync(OUT, { recursive: true });

// ── pFMS ────────────────────────────────────────────────────────────

/** The last message of each type pFMS broadcast. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- whatever the server sends
export const last: Record<string, any> = {};
let ws: WebSocket;

export async function connect(): Promise<void> {
  ws = new WebSocket(`ws://${PFMS_IP}/ws`);
  ws.onmessage = e => {
    const msg = JSON.parse(String(e.data));
    for (const m of Array.isArray(msg) ? msg : [msg]) {
      if (m?.type) last[m.type] = m;
      if (m?.radioUpdate) last.radio = m.radioUpdate;
      if (m?.error) console.log('pFMS says:', m.error, m.details ?? '');
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
}
export const send = (msg: object) => ws.send(JSON.stringify(msg));

/** Set the admin passphrase on a new field, or sign in to one that has it.
 *  Pages opened on `staff` afterwards are signed in too. */
let adminToken = '';
export async function signIn(): Promise<void> {
  const passphrase = 'demo field passphrase';
  send({ type: 'adminCheckAuth', token: '' });
  await until('the admin state', () => last.adminAuthResult);
  send({ type: last.adminAuthResult.passphraseConfigured ? 'adminLogin' : 'adminSetPassphrase', passphrase });
  await until('the admin sign-in', () => last.adminAuthResult.token);
  adminToken = last.adminAuthResult.token;
}

export async function until(what: string, ok: () => unknown, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!ok()) {
    if (Date.now() > deadline) throw new Error(`gave up waiting for ${what}`);
    await sleep(100);
  }
}

const stationOf = (ssid: string) =>
  Object.entries(
    (last.radio?.stationStatuses ?? {}) as Record<string, { ssid: string; isLinked: boolean } | null>,
  ).find(([, s]) => s?.ssid === ssid);
export const isOn = (ssid: string) => stationOf(ssid)?.[1]?.isLinked === true;
export const slotOf = (ssid: string) => {
  const slot = stationOf(ssid)?.[0];
  if (!slot) throw new Error(`${ssid} isn't on the field`);
  return slot;
};

/** Run a robot's equipment checks again until they pass: this field sometimes
 *  misses a name lookup (ISSUES.md). */
export async function checksPass(ssid: string): Promise<void> {
  const station = slotOf(ssid);
  const passed = () => {
    const results = last.teamCheckResults;
    return results?.station === station && results.checks.every((c: { status: string }) => c.status === 'pass');
  };
  for (let tries = 0; !passed(); tries++) {
    if (tries === 12) throw new Error(`${ssid}'s equipment checks never all passed`);
    send({ type: 'runTeamChecks', station });
    await until('the checks', passed, 8000).catch(() => {});
  }
}

/** Put these robots on the field and take any others off, as their team pages
 *  would, then wait until they're all connected. */
export async function setField(robots: string[]): Promise<void> {
  // No radio change while a robot is driving: that is pFMS's own rule.
  await everyLaptop({ enabled: false, practice: false });
  await until('the radio', () => last.radio);
  const onField = () => Object.entries(last.radio.stationStatuses as Record<string, { ssid: string } | null>);
  const leaving = () => onField().filter(([, s]) => s?.ssid && !robots.includes(s.ssid));
  for (const [station] of leaving()) send({ type: 'station', station, ssid: '', wpaKey: '' });
  // A full field would put the newcomers in line.
  await until('robots to leave', () => leaving().length === 0, 60_000);
  const free = onField().filter(([, s]) => !s?.ssid);
  for (const ssid of robots.filter(r => !onField().some(([, s]) => s?.ssid === r)))
    send({ type: 'station', station: free.shift()![0], ssid, wpaKey: wpaKeyOf(ssid) });
  await until(`${robots.join(', ')} on the field`, () => robots.every(isOn), 90_000);
  // See "A Driver Station already running when its robot comes up" in ISSUES.md.
  await everyLaptop({ reopen: true });
}

/** Score, as a goal sensor would. */
export async function score(alliance: 'red' | 'blue', element: string, count = 1): Promise<void> {
  const events = Array.from({ length: count }, () => ({ source: `${alliance}-goal`, alliance, element, ageMs: 300 }));
  const res = await fetch(`${BASE}/api/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(events),
  });
  if (!res.ok && res.status !== 207) throw new Error(`score: ${res.status} ${await res.text()}`);
}

// ── Laptops and robots ──────────────────────────────────────────────

export async function laptop(
  n: number,
  orders: { enabled?: boolean; practice?: boolean; mode?: string; drive?: string; reopen?: boolean; open?: boolean },
) {
  const res = await fetch(`http://${laptopIp(n)}:7000/`, { method: 'POST', body: JSON.stringify(orders) });
  return res.json();
}
export const everyLaptop = (orders: Parameters<typeof laptop>[1]) => Promise.all(LAPTOPS.map(l => laptop(l.n, orders)));

export function fault(ssid: string, f: Faults[string] | null): void {
  const all: Faults = existsSync(FAULTS_FILE) ? JSON.parse(readFileSync(FAULTS_FILE, 'utf8')) : {};
  if (f) all[ssid] = f;
  else delete all[ssid];
  writeFileSync(`${FAULTS_FILE}.new`, JSON.stringify(all));
  renameSync(`${FAULTS_FILE}.new`, FAULTS_FILE);
}

// ── Browsers ────────────────────────────────────────────────────────

const browsers = new Map<string, Promise<Browser>>();

/** A browser on a device: `staff` (the tablet), `lap1`…`lap7`, or `pfms`, the
 *  pFMS computer. */
export function browserOn(device: string): Promise<Browser> {
  let b = browsers.get(device);
  if (!b) {
    const wrapper = `/run/demo/chromium-${device}`;
    writeFileSync(
      wrapper,
      `#!/bin/sh\nexec ip netns exec ${device} ${chromium
        .executablePath()
        .replace(
          /chromium-(\d+)\/chrome-linux\d*\/chrome$/,
          'chromium_headless_shell-$1/chrome-headless-shell-linux64/chrome-headless-shell',
        )} "$@"\n`,
    );
    chmodSync(wrapper, 0o755);
    b = chromium.launch({ executablePath: wrapper, args: ['--no-sandbox', '--force-color-profile=srgb'] });
    browsers.set(device, b);
  }
  return b;
}
export const closeBrowsers = async () => {
  for (const b of browsers.values()) await (await b).close();
};

/** Made-up team logos: no two teams have the same shape and color. */
const LOGO_COLORS = ['#0f766e', '#b45309', '#6d28d9', '#be123c', '#1d4ed8', '#4d7c0f', '#a21caf'];
const LOGO_TEAMS = [...new Set(LAPTOPS.map(l => l.team)), ...WAITING_TEAMS];
function logo(team: number): string {
  const i = Math.max(0, LOGO_TEAMS.indexOf(team));
  const shapes = [
    '<path d="M20 7 33 32H7Z"/>',
    '<circle cx="20" cy="20" r="12"/>',
    '<path d="M20 5 24 16 35 16 26 23 29 34 20 27 11 34 14 23 5 16 16 16Z"/>',
    '<path d="M12 8h16l8 12-8 12H12L4 20Z"/>',
    '<path d="M20 5 35 20 20 35 5 20Z"/>',
    '<path d="M9 9h9v22H9zM22 9h9v22h-9z"/>',
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="6" fill="${LOGO_COLORS[i % LOGO_COLORS.length]}"/><g fill="#fff">${shapes[i % shapes.length]}</g></svg>`;
}

export async function pageOn(
  device: string,
  options: BrowserContextOptions & { path: string; storage?: Record<string, string> },
): Promise<Page> {
  const { path, storage, ...context } = options;
  const ctx: BrowserContext = await (
    await browserOn(device)
  ).newContext({ colorScheme: 'dark', timezoneId: process.env.TZ, locale: 'en-US', ...context });
  await ctx.route(/\/team-avatar\/(\d+)/, route => {
    const team = Number(/team-avatar\/(\d+)/.exec(route.request().url())![1]);
    return route.fulfill({ contentType: 'image/svg+xml', body: logo(team) });
  });
  // The status bar's internet check. The demo field has none.
  await ctx.route(/google\.com\/favicon/, route => route.fulfill({ contentType: 'image/svg+xml', body: logo(0) }));
  await ctx.addInitScript(
    s => {
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    },
    // A visitor who has already seen the "Click here for help" bubble.
    {
      'support-noticed': 'true',
      ...(['staff', 'pfms'].includes(device) && adminToken && { 'pfms-admin-token': adminToken }),
      ...storage,
    },
  );
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`${path}: page error: ${e.message}`));
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
  return page;
}

/** A picture of the page, down to the end of what's on it, or with `whole`
 *  all of the screen. */
export async function shot(page: Page, name: string, { whole = false } = {}): Promise<void> {
  if (whole) {
    await page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled' });
    return console.log(`  ${name}.png`);
  }
  const { width, height } = page.viewportSize()!;
  const contentEnd = () =>
    page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('#root *')]
          .filter(e => !e.childElementCount)
          .map(e => e.getBoundingClientRect().bottom),
      ),
    );
  // Again if the page grew or shrank meanwhile.
  for (let end = -1, now = await contentEnd(); now !== end; now = await contentEnd()) {
    end = now;
    await page.screenshot({
      path: `${OUT}/${name}.png`,
      animations: 'disabled',
      clip: { x: 0, y: 0, width, height: Math.min(height, Math.ceil(end) + 40) },
    });
  }
  console.log(`  ${name}.png`);
}

export const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
/** A Chromecast's TV, which shows no controls. */
export const TV = {
  viewport: { width: 1920, height: 1080 },
  userAgent:
    'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 CrKey/1.56',
};

/** Open a page, give it time to fill in, and take its picture. */
export async function shotOf(
  name: string,
  device: string,
  path: string,
  {
    before,
    ...options
  }: BrowserContextOptions & {
    storage?: Record<string, string>;
    /** Something to do on the page before the picture. */
    before?: (page: Page) => Promise<unknown>;
  },
): Promise<void> {
  const page = await pageOn(device, { path, ...options });
  await sleep(5000);
  if (before) {
    await before(page);
    await sleep(2500);
  }
  await shot(page, name);
  await page.context().close();
}

/** Stations whose robots are in the match. */
export const joined = () =>
  Object.entries((last.matchState?.stationStates ?? {}) as Record<string, { joined?: boolean }>)
    .filter(([, s]) => s.joined)
    .map(([station]) => station);
