/**
 * The demo field's camera: field.mp4 (film.ts) played in a loop to whoever
 * asks, as a live MPEG-TS stream (`bun camera.ts <file>`). /field.mp4 is the
 * film as it is, for the scoreboard.
 */
import { CAMERA_URL } from './teams.ts';

const file = process.argv[2];
const { port } = new URL(CAMERA_URL);
Bun.serve({
  port: Number(port),
  idleTimeout: 0,
  fetch(req) {
    if (new URL(req.url).pathname === '/field.mp4') return new Response(Bun.file(file));
    const play = Bun.spawn(
      ['ffmpeg', '-v', 'error', '-re', '-stream_loop', '-1', '-i', file, '-c', 'copy', '-f', 'mpegts', '-'],
      { stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' },
    );
    req.signal.addEventListener('abort', () => play.kill());
    return new Response(play.stdout, { headers: { 'Content-Type': 'video/mp2t' } });
  },
});
console.log(`camera: ${file} at ${CAMERA_URL}`);
