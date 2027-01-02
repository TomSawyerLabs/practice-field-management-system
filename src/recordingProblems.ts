/**
 * What is wrong with recording video: cameras that don't deliver, a disk that
 * is filling up, a recording that couldn't be saved. Cameras are only
 * connected to while something is being recorded, so a camera's problem stays
 * up afterwards, until it works again or its settings change.
 */
import { problems, type ProblemInput } from './problems.js';
import type { RecordingStreamConfig, TimelapseFrameEntry } from './types.js';

/** A camera that drops and comes straight back isn't worth a mention. */
const CAMERA_AFTER_MS = 60_000;

const OPEN_VIDEO = { kind: 'open', href: '/admin#video', label: 'Open Video settings' } as const;

/** Address of each camera that failed, by name. */
const failing = new Map<string, string>();

const cameraId = (name: string) => `camera:${name}`;

/** ffmpeg repeats the address it was given, which may hold a password. */
const withoutLogin = (text: string) => text.replace(/\/\/[^/@\s]*@/g, '//***@');

export function cameraFailed(stream: RecordingStreamConfig, why: string): void {
  failing.set(stream.name, stream.url);
  problems.raise(cameraId(stream.name), {
    severity: 'warning',
    after: CAMERA_AFTER_MS,
    title: `The camera "${stream.name}" isn't being recorded`,
    detail: `pFMS can't get video from ${withoutLogin(stream.url)}: ${withoutLogin(why)}`,
    steps: [
      'Check that the camera has power and is on the network.',
      'Check its address on the admin page, under Video, or turn it off there if you no longer use it. Then press Save.',
    ],
    note: 'This goes away the next time the camera records.',
    actions: [OPEN_VIDEO],
  });
}

export const cameraIsFailing = (stream: RecordingStreamConfig) => failing.has(stream.name);

export function cameraWorks(stream: RecordingStreamConfig): void {
  if (failing.delete(stream.name)) problems.clear(cameraId(stream.name));
}

/** Drop the problems of cameras that were removed, turned off, or given
 *  another address. `streams` is the list as it is now. */
export function reviewCameras(streams: RecordingStreamConfig[]): void {
  for (const [name, url] of [...failing]) {
    if (streams.some(s => s.enabled && s.name === name && s.url === url)) continue;
    failing.delete(name);
    problems.clear(cameraId(name));
  }
}

export interface RecordingHealth {
  /** Cameras that are switched on. */
  cameras: number;
  /** Why ffmpeg can't run, or undefined when it can (or isn't known yet). */
  ffmpegProblem?: string;
  space: 'ok' | 'low' | 'critical';
  freeGb?: string;
}

/** ffmpeg and disk space, which only matter when something is recorded. */
export function reviewRecording({ cameras, ffmpegProblem, space, freeGb }: RecordingHealth): void {
  problems.set(
    'recording:ffmpeg',
    cameras > 0 && ffmpegProblem
      ? {
          severity: 'warning',
          title: 'Nothing is being recorded: a program is missing',
          detail: `Cameras are set up, but pFMS can't run ffmpeg, which records them: ${ffmpegProblem}`,
          steps: ['Run the command below on the pFMS computer.'],
          note: 'After that, recording starts by itself within a few minutes.',
          command: 'sudo apt install ffmpeg',
        }
      : null,
  );
  const free = freeGb ? `Only ${freeGb} is free.` : 'The disk is nearly full.';
  problems.set(
    'recording:space',
    cameras > 0 && space !== 'ok'
      ? {
          severity: space === 'critical' ? 'critical' : 'warning',
          title:
            space === 'critical'
              ? 'Nothing is being recorded: the disk is full'
              : "Practice isn't being recorded: the disk is nearly full",
          detail:
            space === 'critical'
              ? `${free} Matches and practice aren't recorded until there is room.`
              : `${free} Matches are still recorded. Practice clips start again when there is room.`,
          steps: ['Delete recordings nobody needs.', 'Or keep them for fewer days: on the admin page, under Video.'],
          actions: [{ kind: 'open', href: '/recordings', label: 'Open recordings' }, OPEN_VIDEO],
        }
      : null,
  );
}

/** A recording that was made but couldn't be kept. It can't be redone, so it
 *  stays up until someone has seen it. */
export function recordingLost(what: string, why: string): void {
  problems.raise('recording:lost', {
    severity: 'warning',
    title: `${what} couldn't be saved`,
    detail: withoutLogin(why),
    steps: ['Check that the disk with the recordings is healthy and has room.'],
    actions: [{ kind: 'open', href: '/recordings', label: 'Open recordings' }],
    resolve: { label: 'Got it', run: () => problems.clear('recording:lost') },
  });
}

/** How the last timelapse photo went. Photos are hours apart, so one that
 *  failed stays up until one works, or someone has seen it. */
export function reviewFrame({
  error,
  lights,
  lightsError,
}: Pick<TimelapseFrameEntry, 'error' | 'lights' | 'lightsError'>): void {
  const show = (id: string, input: Pick<ProblemInput, 'title' | 'detail' | 'steps'> | null) =>
    problems.set(
      id,
      input && {
        severity: 'warning',
        ...input,
        actions: [OPEN_VIDEO],
        resolve: { label: 'Got it', run: () => problems.clear(id) },
      },
    );
  show(
    'timelapse:photo',
    error
      ? {
          title: 'The last timelapse photo failed',
          detail: withoutLogin(error),
          steps: [
            'Check that the camera has power and is on the network.',
            'On the admin page, under Video, find Field Timelapse and press Capture now.',
          ],
        }
      : null,
  );
  show(
    'timelapse:lights',
    lights === 'failed'
      ? {
          title: "The timelapse couldn't control the lights",
          detail: `They may still be as it left them. The error: ${withoutLogin(lightsError ?? 'none given')}`,
          steps: [
            'Look at the lights, and set them by hand if they are wrong.',
            'On the admin page, under Video, check the lights in Field Timelapse, then press Capture now (with lights).',
          ],
        }
      : null,
  );
}
