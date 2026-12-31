/**
 * Films sketch.ts in place of a field camera, since there is no real field to
 * point one at (`node film.ts <dir>`):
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
import { sketch } from './sketch.ts';

const { chromium } = createRequire('/shots/')('playwright') as typeof import('playwright');
const dir = process.argv[2];
if (!dir) throw new Error('usage: film.ts <directory>');
mkdirSync(dir, { recursive: true });

async function film(name: string, frames: number, secondsPerFrame: number, fps: number): Promise<void> {
  const file = `${dir}/${name}.mp4`;
  if (existsSync(file)) return;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.evaluate(`window.draw = (${sketch.toString()})()`);
  // JPEG is full range; left that way in H.264, players show it too bright.
  const encoder = spawn(
    'ffmpeg',
    `-v error -f image2pipe -c:v mjpeg -framerate ${fps} -i - -vf scale=out_range=tv -color_range tv -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -g ${fps * 2} -movflags +faststart -f mp4 -y ${file}.part`.split(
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
