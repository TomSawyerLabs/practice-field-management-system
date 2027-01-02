import { afterEach, beforeEach, expect, test } from 'bun:test';
import { problems } from './problems.js';
import {
  cameraFailed,
  cameraIsFailing,
  cameraWorks,
  recordingLost,
  reviewCameras,
  reviewFrame,
  reviewRecording,
} from './recordingProblems.js';

const camera = { name: 'Field', url: 'rtsp://user:secret@192.0.2.9/main', enabled: true };
const shown = () => problems.list().map(p => p.id);

/** Every test file shares the one list. */
beforeEach(() => problems.setGroup('', new Map()));

afterEach(() => {
  reviewCameras([]);
  reviewRecording({ cameras: 0, space: 'ok' });
  reviewFrame({ lights: 'none' });
  problems.clear('recording:lost');
});

test('a camera that works again, was changed, or was turned off is no longer a problem', () => {
  for (const mend of [
    () => cameraWorks(camera),
    () => reviewCameras([{ ...camera, url: 'rtsp://192.0.2.10/main' }]),
    () => reviewCameras([{ ...camera, enabled: false }]),
  ]) {
    cameraFailed(camera, 'refused');
    expect(cameraIsFailing(camera)).toBe(true);
    expect(problems.has('camera:Field')).toBe(true);
    expect(shown()).toEqual([]); // not at once: it may come straight back
    reviewCameras([camera]);
    expect(problems.has('camera:Field')).toBe(true);
    mend();
    expect(problems.has('camera:Field')).toBe(false);
  }
});

test('recording problems matter only to a field with cameras', () => {
  reviewRecording({ cameras: 0, ffmpegProblem: 'not found', space: 'critical' });
  expect(shown()).toEqual([]);
  reviewRecording({ cameras: 1, ffmpegProblem: 'not found', space: 'critical', freeGb: '1 GB' });
  expect(shown()).toEqual(['recording:space', 'recording:ffmpeg']);
  reviewRecording({ cameras: 1, space: 'ok' });
  expect(shown()).toEqual([]);
});

test("a lost recording stays up until someone has seen it, without the camera's password", async () => {
  recordingLost('The video of match 3', `${camera.url}: disk error`);
  expect(problems.list()[0].detail).toBe('rtsp://***@192.0.2.9/main: disk error');
  await problems.resolve('recording:lost');
  expect(shown()).toEqual([]);
});

test('a timelapse photo that works takes back what the last one said', () => {
  reviewFrame({ lights: 'failed', lightsError: 'timeout', error: 'no video' });
  expect(shown().sort()).toEqual(['timelapse:lights', 'timelapse:photo']);
  reviewFrame({ lights: 'ran' });
  expect(shown()).toEqual([]);
});
