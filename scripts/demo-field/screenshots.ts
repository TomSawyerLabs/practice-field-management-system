/**
 * Takes the pictures (`node screenshots.ts <scene>`, in the container), into
 * $OUT. Scenes:
 *
 *   practice   six robots driving, two of them one team's (3 min)
 *   queue      a schedule, a line, and the first match being set up (1 min)
 *   match      that match from the ready check to the end, with scores, then
 *              the next scene (6 min)
 *   after      what a match leaves: results, video, timelapse, usage
 */
import type { Page } from 'playwright';
import * as f from './lib.ts';

type Shot = [name: string, device: string, path: string, options: Parameters<typeof f.shotOf>[3]];
const all = (shots: Shot[]) => Promise.all(shots.map(s => f.shotOf(...s)));

const tall = (height: number, width = 1280) => ({ viewport: { width, height }, deviceScaleFactor: 2 });

/** Six matches in the queue, three teams in line, and match 1 set up. */
async function setUpMatch1(): Promise<void> {
  const [red, blue] = [
    [4438, 792, 2296],
    [6257, 1383, 10049],
  ];
  await f.setField(['4438', '792', '2296', '6257', '1383', '10049']);
  f.send({ type: 'queueClear' });
  const first = Math.ceil(Date.now() / 600_000) * 600_000;
  const later: [number[], number[]][] = [
    [red, blue],
    [
      [1471, 1383, 792],
      [929, 4438, 7062],
    ],
    [
      [10049, 2296, 929],
      [6257, 1471, 792],
    ],
    [
      [7062, 4438, 6257],
      [1383, 10049, 2296],
    ],
    [
      [929, 792, 10049],
      [7062, 2296, 1471],
    ],
    [
      [6257, 1471, 4438],
      [10049, 7062, 1383],
    ],
  ];
  f.send({
    type: 'queueImport',
    replace: true,
    entries: later.map(([r, b], i) => ({ red: r, blue: b, scheduledAt: first + i * 8 * 60_000 })),
  });
  f.send({ type: 'queueSettings', settings: { lineOpen: true, noShowMinutes: 5 } });
  f.send({ type: 'queueJoinLine', team: 3689, alliance: 'blue' });
  f.send({ type: 'queueJoinLine', team: 1267 });
  f.send({ type: 'queueJoinLine', team: 523, alliance: 'red' });
  await f.sleep(1500);
  f.send({ type: 'queueSetupNext', mode: 'all' });
  await f.until('six teams in the match', () => f.joined().length === 6);
  await f.sleep(12_000);
}

const scenes: Record<string, () => Promise<void>> = {
  async practice() {
    await f.setField(['4438', '792', '2296', '6257', '1383', '4438-Practice']);
    await f.laptop(1, { drive: f.slotOf('4438') });
    // The team's second laptop opens its Driver Station once it has a robot.
    await f.laptop(7, { drive: f.slotOf('4438-Practice') });
    await f.laptop(7, { open: true });
    for (const n of [1, 2, 3, 5, 7]) await f.laptop(n, { practice: true });
    // The team page's chart goes back two minutes.
    await Promise.all([f.sleep(115_000), f.checksPass('4438')]);
    await all([
      ['team', 'lap1', '/4438', tall(1000)],
      ['team-robots', 'lap1', '/4438#robots', tall(1000)],
      ['team-equipment', 'lap4', '/6257#equipment', tall(1000)],
      ['team-phone', 'staff', '/4438', { ...f.PHONE, viewport: { width: 390, height: 1300 } }],
      ['network', 'staff', '/network', tall(1900)],
      ['home', 'staff', '/', tall(720)],
      ['admin-game', 'staff', '/admin', tall(1000)],
    ]);
  },

  async queue() {
    // Trouble for the CSA page.
    f.fault('10049', { noRio: true });
    await setUpMatch1();
    await all([
      ['queue', 'staff', '/queue', tall(1000)],
      ['line-phone', 'staff', '/line', { ...f.PHONE, storage: { 'line-team': '1267' } }],
      ['line-kiosk', 'staff', '/line?kiosk', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }],
      ['queue-tv', 'staff', '/scores?view=queue', f.TV],
      // The missing roboRIO takes a while to count as a problem.
      [
        'csa',
        'staff',
        '/csa',
        { ...tall(900), before: page => page.getByText('2 problems').waitFor({ timeout: 90_000 }) },
      ],
    ]);
  },

  async match() {
    await setUpMatch1();
    f.send({ type: 'matchRequestReady', requested: true });
    await f.sleep(6000);
    const stations = f.joined();
    for (const s of stations.slice(0, 4)) f.send({ type: 'stationReady', station: s, ready: true });
    // Staff phones that stay open.
    const roles = ['headRef', 'scorekeeper', 'safety'];
    const beat = () => roles.forEach(role => f.send({ type: 'staffHeartbeat', role }));
    beat();
    setInterval(beat, 1000);
    f.send({ type: 'staffReady', role: 'scorekeeper', ready: true });
    await all([
      ['match-ready', 'staff', '/match', tall(1100)],
      ['team-ready', 'lap5', '/1383', tall(900)],
      ['staff-phone', 'staff', '/staff?role=headRef', f.PHONE],
    ]);
    for (const s of stations) f.send({ type: 'stationReady', station: s, ready: true });
    for (const role of roles) f.send({ type: 'staffReady', role, ready: true });
    await f.sleep(1000);

    // Pages open before the start, as they would be.
    const open = await Promise.all([
      // With the field's camera, as the TV shows it.
      f.pageOn('staff', { path: `/scores?video=1&videoSrc=${f.BASE}:8090/field.mp4`, ...f.TV }),
      f.pageOn('staff', { path: '/match', ...tall(1100) }),
      f.pageOn('lap1', { path: '/4438', ...tall(1000) }),
      f.pageOn('staff', { path: '/csa', ...tall(700) }),
    ]);
    const names = ['scores', 'match', 'team-match', 'csa-match'];
    const shoot = (when: string) => Promise.all(open.map((p, i) => f.shot(p, `${names[i]}-${when}`)));
    f.send({ type: 'stationStartMatch' });
    await f.until('auto', () => f.last.matchState.phase === 'auto', 20_000);
    let scoring = true;
    const goals = (async () => {
      while (scoring) {
        const off = f.last.matchState.inactiveGoalAlliance;
        const [r, b] = [1 + Math.random() * 3.4, 1 + Math.random() * 3].map(Math.floor);
        if (off !== 'red') await f.score('red', 'fuel', r);
        if (off !== 'blue') await f.score('blue', 'fuel', b);
        await f.sleep(900 + Math.random() * 900);
      }
    })();
    await f.sleep(12_000);
    await shoot('auto');
    await f.until('endgame', () => f.last.matchState.phase === 'endgame', 150_000);
    await f.sleep(9000);
    await shoot('endgame');
    await f.until('the end', () => f.last.matchState.phase === 'postMatch', 60_000);
    await f.sleep(3000);
    scoring = false;
    await goals;
    await f.sleep(4000);
    await shoot('over');
    await scenes.after();
  },

  async after() {
    f.send({ type: 'matchClear' });
    f.send({ type: 'subscribe', topic: 'matchHistory' });
    await f.until('the match history', () => f.last.matchHistoryState);
    // The recording is joined up a few seconds after the match.
    const filmed = () =>
      (f.last.matchHistoryState.matches as { shareToken: string; recordings?: unknown[] }[]).find(
        m => m.recordings?.length,
      );
    await f.until('the match video', filmed, 60_000);
    // Staff let the match's robots go, so no Wi-Fi change is waiting.
    f.send({ type: 'applyConfig' });
    await f.until('the robots to leave', () => !f.last.pendingCommitState?.pending, 60_000);
    const toMinute = (page: Page) =>
      page.evaluate(async () => {
        const video = document.querySelector('video')!;
        video.preload = 'auto';
        video.currentTime = 60;
        await new Promise(r => (video.onseeked = r));
      });
    /** To the match (purple, in the row at y) nearest two thirds of the day. */
    const toMatch = async (page: Page) => {
      const y = 699;
      const x = await page.evaluate(y => {
        const canvases = document.elementsFromPoint(1000, y).filter(e => e instanceof HTMLCanvasElement);
        const purple = canvases.flatMap(canvas => {
          const box = canvas.getBoundingClientRect();
          const scale = canvas.width / box.width;
          const row = canvas.getContext('2d')!.getImageData(0, (y - box.top) * scale, canvas.width, 1).data;
          return Array.from({ length: canvas.width }, (_, px) => px)
            .filter(px => row[4 * px] > 120 && row[4 * px + 1] < 100 && row[4 * px + 2] > 120)
            .map(px => box.left + px / scale);
        });
        if (!purple.length) throw new Error('no match on the timelapse');
        const nearest = purple.reduce((best, x) => (Math.abs(x - 1000) < Math.abs(best - 1000) ? x : best));
        // Its middle: no match is 30 px wide, and none are that close together.
        const match = purple.filter(x => Math.abs(x - nearest) < 15);
        return (Math.min(...match) + Math.max(...match)) / 2;
      }, y);
      await page.mouse.click(x, y - 14);
      await page.mouse.move(700, 250);
    };
    await all([
      ['summary', 'staff', `/matches/${filmed()!.shareToken}`, { ...tall(1500, 900), before: toMinute }],
      ['summary-phone', 'staff', `/matches/${filmed()!.shareToken}`, f.PHONE],
      ['recordings', 'staff', '/recordings', tall(1100)],
      ['timelapse', 'staff', '/timelapse', { ...tall(860, 1440), before: toMatch }],
      ['usage', 'staff', '/usage', tall(1000)],
      // Without the radio's status, a line every few seconds.
      ['logs', 'staff', '/logs', { ...tall(700), before: page => page.getByText('Status', { exact: true }).click() }],
    ]);
  },
};

const scene = scenes[process.argv[2]];
if (!scene) throw new Error(`usage: screenshots.ts <${Object.keys(scenes).join('|')}>`);
await f.connect();
await f.signIn();
await scene();
await f.closeBrowsers();
process.exit(0);
