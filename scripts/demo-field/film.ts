/**
 * Draws the demo field as a camera above the stands would see it, since there
 * is no real one to point a camera at (`node film.ts <dir>`):
 *
 *   <dir>/field.mp4  a minute of driving, which camera.ts plays in a loop
 *   <dir>/day.mp4    the same field sampled every 2 s, played at 30 fps: what
 *                    half an hour of timelapse looks like
 *
 * Already drawn films are kept.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ROBOTS } from './teams.ts';

const { chromium } = createRequire('/shots/')('playwright') as typeof import('playwright');
const dir = process.argv[2];
if (!dir) throw new Error('usage: film.ts <directory>');
mkdirSync(dir, { recursive: true });

/** Runs in the page: sets up `draw(t)`, the field at second `t`. */
function scene(teams: number[]) {
  const W = 1280;
  const H = 720;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d')!;
  type P = [x: number, y: number, z: number];
  // Meters: x along the field (0–16.5), y away from the camera (0–8.1), z up.
  const eye: P = [8.25, -8.6, 8.2];
  const pitch = -0.6;
  const focal = 830;
  const project = ([x, y, z]: P): [number, number, number] => {
    const dx = x - eye[0];
    const dy = y - eye[1];
    const dz = z - eye[2];
    const depth = dy * Math.cos(pitch) + dz * Math.sin(pitch);
    const up = -dy * Math.sin(pitch) + dz * Math.cos(pitch);
    return [W / 2 + (dx / depth) * focal, H / 2 + 42 - (up / depth) * focal, depth];
  };
  const poly = (points: P[], fill: string, stroke?: string, width = 1) => {
    g.beginPath();
    points.forEach((p, i) => {
      const [x, y] = project(p);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  };
  const flat = (x0: number, y0: number, x1: number, y1: number, fill: string) =>
    poly(
      [
        [x0, y0, 0],
        [x1, y0, 0],
        [x1, y1, 0],
        [x0, y1, 0],
      ],
      fill,
    );
  /** An upright prism from its footprint, near faces last. */
  const prism = (base: [number, number][], z0: number, z1: number, side: (shade: number) => string, top: string) => {
    const faces = base.map((a, i) => ({ a, b: base[(i + 1) % base.length] }));
    faces.sort((p, q) => q.a[1] + q.b[1] - (p.a[1] + p.b[1]));
    for (const { a, b } of faces) {
      const facing = Math.abs(b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      poly(
        [
          [...a, z0],
          [...b, z0],
          [...b, z1],
          [...a, z1],
        ],
        side(0.62 + facing * 0.3),
      );
    }
    poly(
      base.map(([x, y]) => [x, y, z1] as P),
      top,
    );
  };
  const shaded = (r: number, gr: number, b: number) => (k: number) =>
    `rgb(${Math.round(r * k)},${Math.round(gr * k)},${Math.round(b * k)})`;
  const RED = shaded(205, 45, 50);
  const BLUE = shaded(40, 95, 205);
  const HUBS: [number, number][] = [
    [4.6, 4.05],
    [11.9, 4.05],
  ];
  const hexagon = (cx: number, cy: number, r: number) =>
    [0, 1, 2, 3, 4, 5].map(i => {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
    });
  // Fixed pseudo-random numbers, so both films show the same field.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const balls = Array.from({ length: 110 }, () => ({
    x: 6.6 + (random() + random()) * 1.65,
    y: 0.5 + random() * 7.1,
    gone: random() * 240,
  }));

  /** Where robot `i` is at `t`: loops around the field, keeping off the goals. */
  const at = (i: number, t: number): [number, number] => {
    const red = i < 3;
    const w = 0.42 + i * 0.031;
    let x = (red ? 6.1 : 10.4) + Math.sin(t * w + i * 2.1) * 4.6;
    let y = 4.05 + Math.sin(t * w * 1.62 + i * 1.3) * 3.1;
    for (const [hx, hy] of HUBS) {
      const d = Math.hypot(x - hx, y - hy);
      if (d < 1.7) {
        x = hx + ((x - hx) / (d || 1)) * 1.7;
        y = hy + ((y - hy) / (d || 1)) * 1.7;
      }
    }
    return [Math.min(15.6, Math.max(0.9, x)), Math.min(7.5, Math.max(0.7, y))];
  };

  const robot = (i: number, t: number) => {
    const [x, y] = at(i, t);
    const [nx, ny] = at(i, t + 0.15);
    const h = Math.atan2(ny - y, nx - x);
    const box = (r: number) =>
      [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ].map(
        ([a, b]) => [x + a * Math.cos(h) - b * Math.sin(h), y + a * Math.sin(h) + b * Math.cos(h)] as [number, number],
      );
    g.globalAlpha = 0.28;
    poly(
      box(0.56).map(([a, b]) => [a + 0.08, b - 0.06, 0] as P),
      '#000',
    );
    g.globalAlpha = 1;
    const color = i < 3 ? RED : BLUE;
    prism(box(0.46), 0.08, 0.28, color, color(0.55));
    prism(box(0.34), 0.28, 0.62, shaded(120, 126, 134), '#59606a');
    prism(
      box(0.17).map(([a, b]) => [a + Math.cos(h) * 0.12, b + Math.sin(h) * 0.12]),
      0.62,
      0.98,
      shaded(165, 170, 178),
      '#8b929c',
    );
    const [sx, sy, depth] = project([x, y - 0.47, 0.17]);
    g.fillStyle = '#fff';
    g.font = `700 ${(0.2 * focal) / depth}px Roboto, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(teams[i]), sx, sy);
  };

  return (t: number): string => {
    const hall = g.createLinearGradient(0, 0, 0, H);
    hall.addColorStop(0, '#1b1d20');
    hall.addColorStop(1, '#3a3d42');
    g.fillStyle = hall;
    g.fillRect(0, 0, W, H);
    flat(-0.6, -0.6, 17.1, 8.7, '#2b2e33');
    flat(0, 0, 16.5, 8.1, '#5b6067');
    flat(0, 0, 4.0, 8.1, '#6a5a5e');
    flat(12.5, 0, 16.5, 8.1, '#585f70');
    flat(3.97, 0, 4.05, 8.1, '#d4363b');
    flat(12.45, 0, 12.53, 8.1, '#2f66d8');
    flat(8.21, 0, 8.29, 8.1, '#e8e8e8');
    // Far rail and the alliance walls.
    prism(
      [
        [0, 8.1],
        [16.5, 8.1],
        [16.5, 8.2],
        [0, 8.2],
      ],
      0,
      0.5,
      shaded(150, 156, 164),
      '#c9ced4',
    );
    for (const [x0, x1, c] of [
      [-0.15, 0, RED],
      [16.5, 16.65, BLUE],
    ] as const)
      prism(
        [
          [x0, 0],
          [x1, 0],
          [x1, 8.1],
          [x0, 8.1],
        ],
        0,
        1.9,
        c,
        c(0.9),
      );
    const things: { y: number; draw: () => void }[] = [];
    // Balls get picked up over time, and a few come back.
    for (const b of balls) {
      if ((t * 0.9 + b.gone) % 240 > 150) continue;
      things.push({
        y: b.y,
        draw: () => {
          const [x, y, d] = project([b.x, b.y, 0.075]);
          const r = (0.075 * focal) / d;
          g.fillStyle = 'rgba(0,0,0,.3)';
          g.beginPath();
          g.ellipse(x + 1, y + r * 0.8, r, r * 0.45, 0, 0, 7);
          g.fill();
          g.fillStyle = '#f2c230';
          g.beginPath();
          g.arc(x, y, r, 0, 7);
          g.fill();
        },
      });
    }
    HUBS.forEach(([hx, hy], i) =>
      things.push({
        y: hy,
        draw: () => {
          const c = i ? BLUE : RED;
          prism(hexagon(hx, hy, 0.72), 0, 1.15, shaded(105, 110, 118), '#565b62');
          prism(hexagon(hx, hy, 0.86), 1.15, 1.75, c, c(0.45));
        },
      }),
    );
    teams.forEach((_, i) => things.push({ y: at(i, t)[1], draw: () => robot(i, t) }));
    things.sort((a, b) => b.y - a.y);
    for (const th of things) th.draw();
    // Near rail, see-through.
    g.globalAlpha = 0.35;
    prism(
      [
        [0, -0.1],
        [16.5, -0.1],
        [16.5, 0],
        [0, 0],
      ],
      0,
      0.5,
      shaded(170, 176, 184),
      '#dfe3e8',
    );
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.fillRect(16, H - 44, 186, 28);
    g.fillStyle = '#fff';
    g.font = '500 15px Roboto, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('Simulated field camera', 26, H - 29);
    return canvas.toDataURL('image/jpeg', 0.92).slice(23);
  };
}

const teams = ['12345', '14142', '16180', '17320', '22360', '24680'].map(s => ROBOTS.find(r => r.ssid === s)!.team);

async function film(name: string, frames: number, secondsPerFrame: number, fps: number): Promise<void> {
  const file = `${dir}/${name}.mp4`;
  if (existsSync(file)) return;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.evaluate(`window.draw = (${scene.toString()})(${JSON.stringify(teams)})`);
  const encoder = spawn(
    'ffmpeg',
    `-v error -f image2pipe -c:v mjpeg -framerate ${fps} -i - -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -g ${fps * 2} -movflags +faststart -f mp4 -y ${file}.part`.split(
      ' ',
    ),
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const BATCH = 30;
  for (let i = 0; i < frames; i += BATCH) {
    const times = Array.from({ length: Math.min(BATCH, frames - i) }, (_, k) => (i + k) * secondsPerFrame);
    const jpegs = await page.evaluate(
      ts => ts.map(t => (window as unknown as { draw: (t: number) => string }).draw(t)),
      times,
    );
    for (const j of jpegs) if (!encoder.stdin.write(Buffer.from(j, 'base64'))) await once(encoder.stdin, 'drain');
  }
  encoder.stdin.end();
  const [code] = await once(encoder, 'close');
  await browser.close();
  if (code !== 0) throw new Error(`ffmpeg: exit ${code}`);
  renameSync(`${file}.part`, file);
  console.log(`film: ${file}`);
}

await Promise.all([film('field', 900, 1 / 15, 15), film('day', 900, 2, 30)]);
