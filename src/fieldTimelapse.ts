/**
 * FieldTimelapse — the field, over a season.
 *
 * Two capture modes sharing one store and one set of streams:
 *
 *  - **Archival frames.** At a few fixed local times a day, one full-resolution
 *    JPEG per enabled stream. ~3 MB each on the stitched field stream, so three
 *    a day is about 3.4 GB a year; they are kept as stills rather than video so
 *    a film can be re-rendered later at any size, including crops and pans.
 *    Optional pre/post HTTP actions run either side of the shutter, which is
 *    how the bay lights get driven to a known level and put back (see
 *    `TimelapseAction`). They never fire while the field is in use.
 *
 *  - **Fast timelapse while robots are here.** One long-running ffmpeg per
 *    stream, sampling the source and writing half-hour chunks. The default
 *    samples keyframes only (`-skip_frame nokey`): the field stream has a 2 s
 *    GOP, so that is 0.5 fps for ~20 % of a core, against ~85 % to decode all
 *    30 fps and throw 29 of them away. Frames are retimed to 30 fps playback
 *    (`setpts=N/30/TB`) *before* encoding — x264 budgets bits per second of
 *    output, so leaving a 1 fps timebase costs ~20× the bytes for identical
 *    frames. At 30 fps playback the cost is ~19 MB per hour of field time.
 *
 * Everything lives under `<recordings>/.timelapse/`. The leading dot matters:
 * `MatchRecorder.sweep()` skips dot-prefixed names, so a season of frames is
 * not deleted as if it were a stale match. This module runs its own sweep with
 * its own (separate) retention for frames and chunks.
 *
 * Matches are left alone — the match recorder owns the streams then, and that
 * footage already exists at full rate. Once a match's recording is finished,
 * a chunk is made from it at the same settings (a keyframe-only decode of a
 * file, seconds of CPU), so the film has no hole where each match was.
 *
 * Every closed chunk is then finalized for the viewer (/timelapse): its
 * timing goes in a sidecar (`<chunk>.json`: wall-clock start/end and its
 * playback length, which is what places it on the timeline), it is remuxed
 * to a faststart MP4 so a browser can seek anywhere without reading the whole
 * file, a sheet of small frames (`<chunk>.scrub.jpg`) is cut from it so a
 * hover can show a picture instantly, and a scrub copy
 * (`<chunk>.scrub.m4v`) is encoded: the same frames at 960 px with every
 * frame a keyframe. A seek in the chunk itself decodes up to 30 frames of
 * 1920×1714 (~52 ms measured in Chrome); in the scrub copy it decodes one
 * small one (~2.4 ms), which is what lets a drag show a real frame for every
 * pointer move. Chunks from before this existed
 * are finalized in the background, one at a time, never during a match.
 */
import { cameraFailed, cameraIsFailing, cameraWorks, reviewFrame } from './recordingProblems.js';
import { skippedInDryRun } from './dryRun.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inputArgs, runCommand, slugify } from './matchRecorder.js';
import type { ChunkInfo } from './timelapseTimeline.js';
import {
  TIMELAPSE_DEFAULTS,
  TIMELAPSE_RESTORE_SCENE,
  type MatchState,
  type RecordingStreamConfig,
  type TimelapseAction,
  type TimelapseConfig,
  type TimelapseDayListing,
  type TimelapseFrameEntry,
  type TimelapseLightEntity,
  type TimelapseLights,
  type TimelapseLightsProbe,
  type TimelapseListing,
  type TimelapseRenderFile,
  type TimelapseRenderState,
  type TimelapseScrub,
  type TimelapseSource,
  type TimelapseSessionEntry,
  type TimelapseState,
} from './types.js';
import { recordWrite, loadStore, saveStore } from './storeFiles.js';

/** Schedule and presence are checked on this cadence. */
const TICK_MS = 15_000;
/** Capture keeps running this long after the last packet from any robot, so a
 *  practice night is one piece rather than confetti. */
const PRESENCE_HOLD_MS = 5 * 60_000;
/** The encoder is rotated this often, so a crash costs one chunk. */
const CHUNK_MS = 30 * 60_000;
/** An encoder that has written video for this long has a working camera. */
const CAMERA_WORKS_MS = 30_000;
const SWEEP_INTERVAL_MS = 60 * 60_000;
/** A scheduled frame missed by more than this (restart, field busy) is given
 *  up on rather than taken at the wrong time of day. */
const SLOT_GRACE_MS = 15 * 60_000;
const FRAME_TIMEOUT_MS = 60_000;
const ACTION_TIMEOUT_MS = 10_000;
const RENDER_TIMEOUT_MS = 60 * 60_000;
/** Playback rate of every timelapse this module writes. */
const PLAYBACK_FPS = 30;
/** Width of the small copy written beside each archival frame. A gallery of
 *  12 MP originals would be 3 MB a tile; these are ~40 KB. */
const THUMB_WIDTH = 480;
const RESPAWN_DELAY_MS = 5000;
const STOP_GRACE_MS = 8000;
const STDERR_KEEP_LINES = 8;
const DIRNAME = '.timelapse';
const STATE_FILE = 'timelapse.json';
const FRAMES_IN_STATE = 30;
const SESSIONS_IN_STATE = 30;
const LOG_KEEP = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Scrub sheets: one tile every this many frames of a chunk — 20 s of field
 *  time at the default 60× — this wide, this many to a row. A half-hour chunk
 *  makes a ~1600×1400 sheet of ~350 kB. */
const SCRUB_EVERY_FRAMES = 10;
const SCRUB_TILE_WIDTH = 160;
const SCRUB_COLS = 10;
/** The scrub copy: wide enough to read the field while dragging, and
 *  all-intra. About 1.5× the chunk's own size at these settings. */
const PROXY_WIDTH = 960;
const PROXY_CRF = 30;
const FINALIZE_TIMEOUT_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 60_000;

/** Sidecar beside each finalized chunk: what places it on the timeline. */
interface ChunkMeta {
  version: 1;
  /** Stream name (not slug). */
  stream: string;
  source: 'live' | 'match';
  matchId?: string;
  /** Wall-clock span the footage covers. */
  startedAt: number;
  endedAt: number;
  /** Playback length, and what it is made of. */
  mediaSeconds: number;
  frames: number;
  width: number;
  height: number;
  /** Remuxed with the index up front, so seeking is instant. */
  faststart: boolean;
  scrub?: Omit<TimelapseScrub, 'file'> & { name: string };
  /** File name of the all-intra scrub copy beside the chunk. */
  proxy?: string;
  error?: string;
}

/** A closed chunk waiting to be finalized. */
interface FinalizeJob {
  file: string;
  day: string;
  stream: string;
  source: 'live' | 'match';
  matchId?: string;
  startedAt: number;
  endedAt: number;
  /** Fragmented capture that needs its index moved up front. */
  remux: boolean;
  /** Made from a match recording: encode this file first. */
  derive?: { input: string };
}

/** A finished match recording, as the timelapse fills it in. */
export interface MatchForTimelapse {
  matchId: string;
  recordings: { name: string; path: string; startedAt: number; durationSeconds?: number }[];
}

/** `<stream slug>-HHMMSS.mp4` */
const CHUNK_NAME = /^(.+)-(\d{6})\.mp4$/;

/** Just enough of `fetch` for the pre/post actions, so a test can stand in
 *  for it without building a whole Response. */
export type TimelapseFetch = (
  url: string,
  init: RequestInit,
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export interface FieldTimelapseOptions {
  /** Recordings root; the store is `<directory>/.timelapse`. */
  directory: string;
  ffmpegPath: string;
  /** Defaults to the ffprobe next to `ffmpegPath`. */
  ffprobePath?: string;
  getStreams: () => RecordingStreamConfig[];
  getConfig: () => TimelapseConfig | undefined;
  /** ffmpeg works on this host (the match recorder checked at startup). */
  isAvailable: () => boolean;
  /** True while a match is running or a robot is enabled — the lights must not
   *  move, whatever the schedule says. */
  isFieldBusy: () => boolean;
  /** Input options placed before `-i` (tests read a file instead of a camera). */
  inputPrefixArgs?: string[];
  now?: () => number;
  /** Schedule/presence cadence; tests turn it down so they don't wait 15 s. */
  tickMs?: number;
  /** The field activity log, swept with the archival frames (it is the
   *  timeline those frames and films are watched against). */
  activity?: { sweep(beforeDay: string): number };
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: TimelapseFetch;
}

interface PersistedState {
  version: 1;
  frames: TimelapseFrameEntry[];
  sessions: TimelapseSessionEntry[];
}

/** One stream's encoder, while robots are on the field. */
interface ActiveJob {
  config: RecordingStreamConfig;
  slug: string;
  file: string;
  day: string;
  startedAt: number;
  proc: ChildProcess | null;
  respawnTimer?: NodeJS.Timeout;
  stderr: string[];
  error?: string;
}

export class FieldTimelapse {
  private readonly opts: FieldTimelapseOptions;
  private readonly now: () => number;
  private readonly fetchImpl: TimelapseFetch;
  readonly root: string;
  private readonly framesRoot: string;
  private readonly activeRoot: string;
  private readonly rendersRoot: string;

  private persisted: PersistedState = { version: 1, frames: [], sessions: [] };
  private jobs: ActiveJob[] | null = null;
  private lastTelemetryAt = 0;
  private matchPhase: MatchState['phase'] = 'idle';
  private tickTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private listeners: ((state: TimelapseState) => void)[] = [];
  private capturingFrame = false;
  private render?: TimelapseRenderState;
  /** Set while a capture is waiting for Home Assistant's "lights are on". */
  private pendingReady: { nonce: string; resolve: () => void } | null = null;
  private totals = { frameCount: 0, frameBytes: 0, sessionBytes: 0, renderBytes: 0 };
  private stopping = false;
  private readonly ffprobePath: string;
  private finalizeQueue: FinalizeJob[] = [];
  private finalizing: FinalizeJob | null = null;
  /** Parsed sidecars, reused while the file is unchanged. */
  private readonly metaCache = new Map<string, { mtimeMs: number; meta: ChunkMeta | null }>();
  /** Field seconds per film second, as last measured, per stream. */
  private readonly lastSpeed = new Map<string, number>();

  constructor(opts: FieldTimelapseOptions) {
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    this.ffprobePath = opts.ffprobePath ?? opts.ffmpegPath.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => fetch(url, init));
    this.root = join(opts.directory, DIRNAME);
    this.framesRoot = join(this.root, 'frames');
    this.activeRoot = join(this.root, 'active');
    this.rendersRoot = join(this.root, 'renders');
  }

  start(): void {
    this.load();
    this.sweep();
    this.queueUnfinalized();
    this.tickTimer = setInterval(() => this.tick(), this.opts.tickMs ?? TICK_MS);
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    const config = this.config();
    if (config.enabled) {
      console.log(
        `Field timelapse ready: frames at ${config.dailyTimes.join(', ')}` +
          (config.captureWhileRobotsPresent ? `, fast timelapse while robots are here (${config.activeMode})` : ''),
      );
    }
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.tickTimer = this.sweepTimer = null;
    await this.stopActive('shutdown');
  }

  addListener(fn: (state: TimelapseState) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  // ── inputs ─────────────────────────────────────────────────────────

  /** Any packet from any station means robots are here. */
  onTelemetry(): void {
    this.lastTelemetryAt = this.now();
  }

  onMatchState(state: MatchState): void {
    this.matchPhase = state.phase;
    if (!this.isIdlePhase() && this.jobs) void this.stopActive('match starting');
    // Leaving a match may be what the finalize queue was waiting for.
    if (this.isIdlePhase()) this.pumpFinalize();
  }

  /** Settings changed: apply them without waiting for the next tick. */
  onConfigChanged(): void {
    this.tick();
    this.emit();
  }

  // ── state ──────────────────────────────────────────────────────────

  getState(): TimelapseState {
    const config = this.config();
    return {
      type: 'timelapseState',
      enabled: config.enabled,
      unavailableReason: this.unavailableReason(),
      capturing: this.jobs !== null,
      robotsPresent: this.robotsPresent(),
      nextDailyAt: this.nextSlotAt(),
      lastFrame: this.persisted.frames.at(-1),
      recentFrames: this.persisted.frames.slice(-FRAMES_IN_STATE).reverse(),
      recentSessions: this.persisted.sessions.slice(-SESSIONS_IN_STATE).reverse(),
      ...this.totals,
      directory: this.root,
      render: this.render,
      renders: this.listRenders(),
    };
  }

  private config(): TimelapseConfig {
    return this.opts.getConfig() ?? TIMELAPSE_DEFAULTS;
  }

  private streams(): RecordingStreamConfig[] {
    return this.opts.getStreams().filter(s => s.enabled);
  }

  private unavailableReason(): string | undefined {
    if (!this.opts.isAvailable()) return 'ffmpeg is not available on this host';
    if (this.streams().length === 0) return 'no recording streams are enabled';
    return undefined;
  }

  private robotsPresent(): boolean {
    return this.now() - this.lastTelemetryAt < PRESENCE_HOLD_MS;
  }

  /** Not in a match: before the countdown, or after the final buzzer. The
   *  post-match count is included — robots are still on the field, and the
   *  match recorder stops a few seconds into it. */
  private isIdlePhase(): boolean {
    return this.matchPhase === 'idle' || this.matchPhase === 'created' || this.matchPhase === 'postMatch';
  }

  // ── scheduling ─────────────────────────────────────────────────────

  private tick(): void {
    if (this.stopping) return;
    const config = this.config();
    const blocked = !config.enabled || this.unavailableReason() !== undefined;

    if (!blocked) {
      const due = this.dueSlot(config);
      if (due && !this.capturingFrame) {
        void this.captureFrame(due, true).catch(err => console.error('Timelapse frame failed:', err));
      }
    }

    const wantActive =
      !blocked && config.captureWhileRobotsPresent && this.robotsPresent() && this.isIdlePhase() && !this.stopping;
    if (wantActive && !this.jobs) this.startActive();
    else if (!wantActive && this.jobs) void this.stopActive(this.robotsPresent() ? 'match starting' : 'field quiet');
    else if (this.jobs) this.rotateIfDue();
    this.pumpFinalize();
  }

  /** The scheduled time that should have fired by now and has not, if any. */
  private dueSlot(config: TimelapseConfig): string | undefined {
    const now = this.now();
    const day = localDay(now);
    for (const slot of config.dailyTimes) {
      const at = slotTime(now, slot);
      if (now < at || now - at > SLOT_GRACE_MS) continue;
      if (this.persisted.frames.some(f => f.day === day && f.slot === slot)) continue;
      return slot;
    }
    return undefined;
  }

  /** When the next archival frame is due, for the admin panel. */
  private nextSlotAt(): number | undefined {
    const config = this.config();
    if (!config.enabled || config.dailyTimes.length === 0) return undefined;
    const now = this.now();
    const day = localDay(now);
    let best: number | undefined;
    for (const slot of config.dailyTimes) {
      const today = slotTime(now, slot);
      const taken = this.persisted.frames.some(f => f.day === day && f.slot === slot);
      const at = today > now && !taken ? today : today + 24 * 60 * 60 * 1000;
      if (best === undefined || at < best) best = at;
    }
    return best;
  }

  // ── archival frames ────────────────────────────────────────────────

  /**
   * Take one full-resolution frame per enabled stream.
   *
   * The light actions are skipped — not the frame — whenever anyone is here:
   * the lights are already on in that case, and a frame lit differently is
   * worth more than a hole in the film.
   */
  async captureFrame(slot: string, withActions: boolean): Promise<TimelapseFrameEntry> {
    const config = this.config();
    const now = this.now();
    const day = localDay(now);
    const entry: TimelapseFrameEntry = { day, slot, at: now, files: [], lights: 'none' };
    this.capturingFrame = true;
    try {
      const hasLights = config.lights.mode !== 'none';
      // Only ever touch the lights in an empty shop. When anyone is here they
      // have already turned the lights on, so there is nothing to gain and a
      // flicker to lose.
      const occupied = this.opts.isFieldBusy() || this.robotsPresent();
      if (withActions && hasLights && occupied) entry.lights = 'skipped-field-in-use';

      if (!withActions || !hasLights || occupied) {
        await this.shoot(entry, day, slot);
      } else if (config.lights.mode === 'haWebhook') {
        await this.captureWithHandshake(entry, day, slot, config.lights);
      } else {
        let post: TimelapseAction[] = [];
        try {
          const plan = await this.lightPlan(config.lights);
          post = plan.post;
          for (const action of plan.pre) await this.runAction(action);
          entry.lights = 'ran';
          if (config.settleSeconds > 0) await sleep(config.settleSeconds * 1000);
        } catch (err) {
          // A light that would not come on must not cost us the frame.
          entry.lights = 'failed';
          entry.lightsError = (err as Error).message;
        }
        try {
          await this.shoot(entry, day, slot);
        } finally {
          // Whatever happened above, put the lights back.
          for (const action of post) {
            try {
              await this.runAction(action);
            } catch (err) {
              entry.lights = 'failed';
              entry.lightsError = `restore failed: ${(err as Error).message}`;
              console.error(`Timelapse: could not restore the lights: ${(err as Error).message}`);
            }
          }
        }
      }
    } finally {
      this.capturingFrame = false;
    }

    if (entry.files.length === 0 && !entry.error) entry.error = 'no frame was captured';
    this.persisted.frames.push(entry);
    if (this.persisted.frames.length > LOG_KEEP)
      this.persisted.frames.splice(0, this.persisted.frames.length - LOG_KEEP);
    this.persist();
    reviewFrame(entry);
    this.refreshTotals();
    const size = entry.files.reduce((n, f) => n + f.bytes, 0);
    if (entry.error) console.warn(`Timelapse frame ${day} ${slot} failed: ${entry.error}`);
    else console.log(`Timelapse frame ${day} ${slot}: ${entry.files.length} stream(s), ${(size / 1e6).toFixed(1)} MB`);
    this.emit();
    return entry;
  }

  /** One JPEG per enabled stream, taken one after another so the lights stay
   *  up for the shortest time and the decoder spike stays small. */
  private async shoot(entry: TimelapseFrameEntry, day: string, slot: string): Promise<void> {
    const dir = join(this.framesRoot, day);
    mkdirSync(dir, { recursive: true });
    const stamp = slot === 'manual' ? hhmmss(this.now()) : slot.replace(':', '');
    const errors: string[] = [];
    for (const stream of this.streams()) {
      const slug = slugify(stream.name);
      const name = `${stamp}-${slug}.jpg`;
      const thumbName = `${stamp}-${slug}.thumb.jpg`;
      const out = join(dir, name);
      const thumb = join(dir, thumbName);
      try {
        // Two outputs, one connection: the archival frame at full size and a
        // gallery-sized copy of the very same frame.
        await runCommand(
          this.opts.ffmpegPath,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            ...(this.opts.inputPrefixArgs ?? []),
            ...inputArgs(stream.url),
            '-frames:v',
            '1',
            '-q:v',
            '2',
            '-y',
            out,
            '-frames:v',
            '1',
            '-vf',
            // Quoted min(…) so a source narrower than this is copied rather
            // than blown up; the quotes keep the comma out of the filtergraph.
            `scale='min(${THUMB_WIDTH},iw)':-2`,
            '-q:v',
            '6',
            '-y',
            thumb,
          ],
          FRAME_TIMEOUT_MS,
        );
        entry.files.push({
          stream: stream.name,
          file: `${day}/${name}`,
          thumb: existsSync(thumb) ? `${day}/${thumbName}` : undefined,
          bytes: statSync(out).size,
        });
      } catch (err) {
        errors.push(`${stream.name}: ${errText(err)}`);
        rmSync(out, { force: true });
        rmSync(thumb, { force: true });
      }
    }
    if (errors.length > 0) entry.error = errors.join('; ');
  }

  /**
   * Home Assistant drives the lights and tells us when they are actually on.
   *
   * pFMS posts a nonce to the start webhook and waits for the automation to
   * call `/api/timelapse/lights-ready` back with it, then shoots immediately
   * — no guessed settle delay. If the callback never comes the frame is
   * still taken, recorded as `lights: failed`, which is the failure mode a
   * fire-and-forget webhook cannot give us: HA answers 200 before it has
   * done anything, so the callback is the only real proof.
   */
  private async captureWithHandshake(
    entry: TimelapseFrameEntry,
    day: string,
    slot: string,
    lights: Extract<TimelapseLights, { mode: 'haWebhook' }>,
  ): Promise<void> {
    const nonce = randomBytes(16).toString('hex');
    const hook = (id: string): TimelapseAction => ({
      method: 'POST',
      url: `${lights.baseUrl.replace(/\/+$/, '')}/api/webhook/${id}`,
      body: JSON.stringify({ nonce }),
    });

    try {
      const ready = new Promise<void>(resolve => {
        this.pendingReady = { nonce, resolve };
      });
      await this.runAction(hook(lights.startWebhookId), lights.connectAddress);
      const arrived = await this.raceTimeout(ready, lights.readyTimeoutSeconds * 1000);
      if (arrived) {
        entry.lights = 'ran';
      } else {
        entry.lights = 'failed';
        entry.lightsError = `Home Assistant did not confirm the lights within ${lights.readyTimeoutSeconds}s`;
        console.warn(`Timelapse: ${entry.lightsError}`);
      }
    } catch (err) {
      entry.lights = 'failed';
      entry.lightsError = (err as Error).message;
    } finally {
      this.pendingReady = null;
    }

    try {
      await this.shoot(entry, day, slot);
    } finally {
      // Always release the automation, so the lights are never left up
      // waiting for a "done" that is not coming.
      if (lights.doneWebhookId) {
        try {
          await this.runAction(hook(lights.doneWebhookId), lights.connectAddress);
        } catch (err) {
          entry.lights = 'failed';
          entry.lightsError = `could not tell Home Assistant we were done: ${(err as Error).message}`;
          console.error(`Timelapse: ${entry.lightsError}`);
        }
      }
    }
  }

  /** Resolves true if the promise won, false if the clock did. */
  private raceTimeout(promise: Promise<void>, ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), ms);
      void promise.then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  /**
   * Home Assistant reporting that the lights are on. Unauthenticated by
   * design — the nonce is the credential: unguessable, single use, and only
   * live while a capture is actually waiting for it.
   */
  notifyLightsReady(nonce: string): boolean {
    if (!this.pendingReady || this.pendingReady.nonce !== nonce) return false;
    this.pendingReady.resolve();
    this.pendingReady = null;
    return true;
  }

  /**
   * The calls to make either side of the shutter.
   *
   * `http` hands back what the operator wrote. `homeAssistant` is built here,
   * so the operator only picks entities: snapshot the current state into a
   * scene, turn the chosen entities on, and restore that scene afterwards.
   */
  private async lightPlan(lights: TimelapseLights): Promise<{ pre: TimelapseAction[]; post: TimelapseAction[] }> {
    if (lights.mode === 'none') return { pre: [], post: [] };
    if (lights.mode === 'http') return { pre: lights.preActions ?? [], post: lights.postActions ?? [] };
    // The webhook handshake is not a pre/post pair — captureFrame runs it.
    if (lights.mode === 'haWebhook') return { pre: [], post: [] };

    if (lights.entityIds.length === 0) throw new Error('no Home Assistant entities are selected');
    if (!lights.token) throw new Error('no Home Assistant token is saved');

    // Snapshot the leaves, not the groups: a group's state is derived from
    // its members, so restoring the group turns on members that were off.
    const leaves = await this.expandEntities(lights, lights.entityIds);
    const call = (service: string, body: unknown): TimelapseAction => ({
      method: 'POST',
      url: `${lights.baseUrl.replace(/\/+$/, '')}/api/services/${service}`,
      headers: { Authorization: `Bearer ${lights.token}` },
      body: JSON.stringify(body),
    });
    return {
      pre: [
        call('scene/create', { scene_id: TIMELAPSE_RESTORE_SCENE, snapshot_entities: leaves }),
        call('light/turn_on', { entity_id: lights.entityIds }),
      ],
      post: [call('scene/turn_on', { entity_id: `scene.${TIMELAPSE_RESTORE_SCENE}` })],
    };
  }

  /** Walk light groups down to the fixtures they are made of. A group states
   *  its members in its own `entity_id` attribute; anything without that is a
   *  leaf. Depth-limited, and cycle-safe via `seen`. */
  private async expandEntities(
    ha: { baseUrl: string; token?: string },
    entityIds: string[],
    seen = new Set<string>(),
    depth = 0,
  ): Promise<string[]> {
    if (depth > 5) return entityIds;
    const out: string[] = [];
    for (const id of entityIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      let members: string[] | undefined;
      try {
        const state = (await this.haGet(ha, `/api/states/${encodeURIComponent(id)}`)) as {
          attributes?: { entity_id?: unknown };
        };
        const listed = state?.attributes?.entity_id;
        if (Array.isArray(listed) && listed.every(m => typeof m === 'string')) members = listed as string[];
      } catch {
        // Unreadable entity: keep it as-is rather than dropping it from the
        // snapshot, which would leave it unrestored.
      }
      if (members && members.length > 0) out.push(...(await this.expandEntities(ha, members, seen, depth + 1)));
      else out.push(id);
    }
    return out;
  }

  /** One authenticated GET against Home Assistant, parsed. */
  private async haGet(ha: { baseUrl: string; token?: string }, path: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ACTION_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(`${ha.baseUrl.replace(/\/+$/, '')}${path}`, {
        method: 'GET',
        headers: ha.token ? { Authorization: `Bearer ${ha.token}` } : {},
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(
          res.status === 401 ? 'Home Assistant refused the token (401)' : `Home Assistant said ${res.status}`,
        );
      }
      return JSON.parse(await res.text());
    } catch (err) {
      throw new Error((err as Error).name === 'AbortError' ? 'Home Assistant timed out' : (err as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Reach Home Assistant and list its lights, for the admin panel's entity
   * picker. Doubles as the "does this token work" check — the picker filling
   * in is the proof.
   */
  async probeLights(baseUrl: string, token: string | undefined): Promise<TimelapseLightsProbe> {
    const ha = { baseUrl, token };
    try {
      const root = (await this.haGet(ha, '/api/')) as { message?: string };
      if (typeof root?.message !== 'string') throw new Error('that does not look like a Home Assistant API');
      const config = (await this.haGet(ha, '/api/config').catch(() => ({}))) as { version?: string };
      const states = (await this.haGet(ha, '/api/states')) as {
        entity_id?: string;
        state?: string;
        attributes?: { friendly_name?: string; entity_id?: unknown };
      }[];
      const lights: TimelapseLightEntity[] = (Array.isArray(states) ? states : [])
        .filter(e => typeof e.entity_id === 'string' && e.entity_id.startsWith('light.'))
        .map(e => {
          const members = e.attributes?.entity_id;
          return {
            entityId: e.entity_id!,
            name: e.attributes?.friendly_name ?? e.entity_id!,
            state: e.state ?? 'unknown',
            members: Array.isArray(members) ? (members as string[]) : undefined,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { type: 'timelapseLightsProbe', ok: true, version: config?.version, lights };
    } catch (err) {
      return { type: 'timelapseLightsProbe', ok: false, error: (err as Error).message, lights: [] };
    }
  }

  /** Fire one configured HTTP action. Failures are reported, never thrown at
   *  the scheduler — a light that would not turn on must not cost the frame. */
  private async runAction(action: TimelapseAction, connectAddress?: string): Promise<void> {
    if (action.method !== 'GET' && skippedInDryRun(`${action.method} ${action.url} (field lights)`)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ACTION_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        ...(action.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(action.headers ?? {}),
      };
      const send = connectAddress
        ? (url: string, init: RequestInit) => pinnedFetch(url, init, connectAddress)
        : this.fetchImpl;
      const res = await send(action.url, {
        method: action.method,
        headers,
        body: action.body,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(action.url).host}`);
    } catch (err) {
      throw new Error((err as Error).name === 'AbortError' ? 'timed out' : (err as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  // ── fast timelapse while robots are here ───────────────────────────

  private startActive(): void {
    if (this.jobs) return;
    const streams = this.streams();
    if (streams.length === 0) return;
    const jobs: ActiveJob[] = [];
    for (const config of streams) {
      const job = this.newJob(config);
      if (job) jobs.push(job);
    }
    if (jobs.length === 0) return;
    this.jobs = jobs;
    console.log(`Field timelapse started (${this.config().activeMode}): ${jobs.map(j => j.config.name).join(', ')}`);
    for (const job of jobs) this.spawn(job);
    this.emit();
  }

  private newJob(config: RecordingStreamConfig): ActiveJob | null {
    const now = this.now();
    const day = localDay(now);
    const dir = join(this.activeRoot, day);
    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      console.error(`Field timelapse: cannot create ${dir}: ${(err as Error).message}`);
      recordWrite('the timelapse', err);
      return null;
    }
    const slug = slugify(config.name);
    return {
      config,
      slug,
      day,
      file: join(dir, `${slug}-${hhmmss(now)}.mp4`),
      startedAt: now,
      proc: null,
      stderr: [],
    };
  }

  private spawn(job: ActiveJob): void {
    if (this.jobs === null || !this.jobs.includes(job)) return;
    const config = this.config();
    const proc = spawn(
      this.opts.ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-nostats',
        // Decoder option: only keyframes are decoded at all, which is where
        // nearly all of the CPU saving comes from.
        ...(config.activeMode === 'keyframes' ? ['-skip_frame', 'nokey'] : []),
        ...(this.opts.inputPrefixArgs ?? []),
        ...inputArgs(job.config.url),
        // A keyframe every second of film, so a chunk lost to a kill costs a
        // second of film (~a minute of field time) rather than the lot.
        ...this.encodeArgs(config),
        // Fragmented MP4: a chunk stays playable even if the process is killed
        // rather than asked to quit, which a plain moov-at-the-end file is not.
        // (`default_base_moof`, not `default_base_is_moof` — ffmpeg rejects the
        // latter outright and writes a zero-byte file.)
        '-movflags',
        '+frag_keyframe+empty_moov+default_base_moof',
        '-y',
        job.file,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    job.proc = proc;
    job.stderr = [];
    proc.stderr?.setEncoding('utf-8');
    proc.stderr?.on('data', (chunk: string) => {
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue;
        job.stderr.push(line.trim());
        if (job.stderr.length > STDERR_KEEP_LINES) job.stderr.shift();
      }
    });
    proc.on('error', err => {
      job.error = `ffmpeg failed to start: ${err.message}`;
      console.error(`Field timelapse ${job.config.name}: ${job.error}`);
    });
    proc.on('exit', (code, signal) => {
      if (job.proc !== proc) return;
      job.proc = null;
      if (this.jobs === null || !this.jobs.includes(job)) return;
      // An exit we did not ask for: the source dropped. Close this chunk and
      // start another rather than losing the rest of the session.
      job.error = job.stderr.at(-1) ?? `exit ${code ?? signal}`;
      console.warn(`Field timelapse ${job.config.name} dropped (${job.error}); reconnecting`);
      cameraFailed(job.config, job.error);
      this.closeChunk(job);
      job.respawnTimer = setTimeout(() => {
        job.respawnTimer = undefined;
        const fresh = this.newJob(job.config);
        if (!fresh || this.jobs === null) return;
        Object.assign(job, { file: fresh.file, day: fresh.day, startedAt: this.now(), stderr: [] });
        this.spawn(job);
      }, RESPAWN_DELAY_MS);
    });
  }

  /** Rotate any encoder that has been running for a full chunk. */
  private rotateIfDue(): void {
    const now = this.now();
    for (const job of this.jobs ?? []) {
      if (job.proc && cameraIsFailing(job.config) && now - job.startedAt >= CAMERA_WORKS_MS && bytesIn(job.file) > 0) {
        cameraWorks(job.config);
      }
      if (job.proc && now - job.startedAt >= CHUNK_MS) {
        void this.rotate(job);
      }
    }
  }

  private async rotate(job: ActiveJob): Promise<void> {
    const proc = job.proc;
    if (!proc) return;
    job.proc = null;
    await quit(proc);
    this.closeChunk(job);
    if (this.jobs === null || !this.jobs.includes(job)) return;
    const fresh = this.newJob(job.config);
    if (!fresh) return;
    Object.assign(job, { file: fresh.file, day: fresh.day, startedAt: this.now(), stderr: [] });
    this.spawn(job);
    this.emit();
  }

  private async stopActive(why: string): Promise<void> {
    const jobs = this.jobs;
    if (!jobs) return;
    this.jobs = null;
    await Promise.all(
      jobs.map(async job => {
        if (job.respawnTimer) clearTimeout(job.respawnTimer);
        const proc = job.proc;
        job.proc = null;
        if (proc) await quit(proc);
        this.closeChunk(job);
      }),
    );
    console.log(`Field timelapse stopped (${why})`);
    this.refreshTotals();
    this.emit();
  }

  /** Record a finished chunk, or delete it if nothing landed in it. */
  private closeChunk(job: ActiveJob): void {
    let bytes = 0;
    try {
      bytes = statSync(job.file).size;
    } catch {
      return;
    }
    // An mp4 with only headers is not worth keeping or showing.
    if (bytes < 2048) {
      rmSync(job.file, { force: true });
      return;
    }
    const endedAt = this.now();
    const entry: TimelapseSessionEntry = {
      day: job.day,
      startedAt: job.startedAt,
      endedAt,
      stream: job.config.name,
      file: `${job.day}/${job.file.split(/[\\/]/).pop()}`,
      bytes,
      coveredSeconds: Math.round((endedAt - job.startedAt) / 1000),
    };
    this.persisted.sessions.push(entry);
    if (this.persisted.sessions.length > LOG_KEEP)
      this.persisted.sessions.splice(0, this.persisted.sessions.length - LOG_KEEP);
    this.persist();
    this.enqueueFinalize({
      file: job.file,
      day: job.day,
      stream: job.config.name,
      source: 'live',
      startedAt: job.startedAt,
      endedAt,
      remux: true,
    });
  }

  // ── finalizing chunks for the viewer ───────────────────────────────

  private enqueueFinalize(job: FinalizeJob): void {
    if (this.finalizing?.file === job.file || this.finalizeQueue.some(j => j.file === job.file)) return;
    this.finalizeQueue.push(job);
    this.pumpFinalize();
  }

  /**
   * Chunks on disk with no sidecar: written before finalizing existed, or
   * cut off by a restart before it ran. Their timing comes from the session
   * log when it has them, otherwise from the name (start) and the file's last
   * write (end) — the moment the encoder stopped writing. Read before the
   * remux, which rewrites the file.
   */
  private queueUnfinalized(): void {
    const writing = new Set((this.jobs ?? []).map(j => j.file));
    let queued = 0;
    for (const day of this.days(this.activeRoot)) {
      const dir = join(this.activeRoot, day);
      for (const name of readdirSync(dir).sort()) {
        const m = CHUNK_NAME.exec(name);
        if (!m) continue;
        const file = join(dir, name);
        if (writing.has(file)) continue;
        const done = this.readMeta(file);
        if (done) {
          // Finalized before scrub copies existed: go round again for one.
          // Its timing is already measured; the file is not remuxed twice.
          if (done.proxy || done.frames === 0) continue;
          this.enqueueFinalize({
            file,
            day,
            stream: done.stream,
            source: done.source,
            ...(done.matchId ? { matchId: done.matchId } : {}),
            startedAt: done.startedAt,
            endedAt: done.endedAt,
            remux: !done.faststart,
          });
          queued++;
          continue;
        }
        const logged = this.persisted.sessions.find(s => s.file === `${day}/${name}`);
        let endedAt: number;
        try {
          endedAt = logged?.endedAt ?? statSync(file).mtimeMs;
        } catch {
          continue;
        }
        this.enqueueFinalize({
          file,
          day,
          stream: this.streamNameOf(m[1]),
          source: 'live',
          startedAt: logged?.startedAt ?? stampTime(day, m[2]),
          endedAt,
          remux: true,
        });
        queued++;
      }
    }
    if (queued > 0) console.log(`Field timelapse: finalizing ${queued} chunk(s) for the viewer in the background`);
  }

  /** One at a time, and never during a match. */
  private pumpFinalize(): void {
    if (this.finalizing || this.stopping || !this.isIdlePhase() || !this.opts.isAvailable()) return;
    const job = this.finalizeQueue.shift();
    if (!job) return;
    this.finalizing = job;
    void this.finalizeChunk(job)
      .catch(err => console.error(`Field timelapse: could not finalize ${job.file}: ${errText(err)}`))
      .finally(() => {
        this.finalizing = null;
        this.pumpFinalize();
      });
  }

  /** Resolves once nothing is waiting to be finalized (tests). */
  async whenFinalized(): Promise<void> {
    while (this.finalizing || this.finalizeQueue.length > 0) await sleep(50);
  }

  /**
   * Measure a closed chunk, move its index up front, cut its scrub sheet and
   * write the sidecar that places it on the timeline. For a chunk made from
   * a match recording, encode it first.
   *
   * A failure still writes the sidecar with whatever was measured: a chunk
   * that plays but has no scrub sheet is still on the timeline.
   */
  private async finalizeChunk(job: FinalizeJob): Promise<void> {
    if (job.derive) {
      const made = await this.encodeFromMatch(job);
      if (!made) return;
    }
    if (!existsSync(job.file)) return;
    const meta: ChunkMeta = {
      version: 1,
      stream: job.stream,
      source: job.source,
      ...(job.matchId ? { matchId: job.matchId } : {}),
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      mediaSeconds: 0,
      frames: 0,
      width: 0,
      height: 0,
      faststart: !job.remux,
    };
    const probe = await this.probe(job.file);
    if (!probe || probe.frames === 0) {
      meta.error = probe ? 'the chunk has no frames' : 'ffprobe could not read the chunk';
      this.writeMeta(job.file, meta);
      return;
    }
    Object.assign(meta, {
      frames: probe.frames,
      width: probe.width,
      height: probe.height,
      mediaSeconds: probe.frames / PLAYBACK_FPS,
    });

    const count = Math.ceil(probe.frames / SCRUB_EVERY_FRAMES);
    const cols = Math.min(SCRUB_COLS, count);
    const rows = Math.ceil(count / cols);
    const tileWidth = Math.min(SCRUB_TILE_WIDTH, probe.width - (probe.width % 2));
    const tileHeight = Math.max(2, 2 * Math.round((tileWidth * probe.height) / probe.width / 2));
    const sheet = scrubPathOf(job.file);
    const proxy = proxyPathOf(job.file);
    const proxyPart = `${proxy}.part`;
    const remuxed = `${job.file}.remux`;
    // One read of the chunk for all three outputs: the stream copy costs
    // nothing, the sheet only keeps what it needs, and the scrub copy is the
    // one real encode — small frames, intra only.
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '2', '-i', job.file];
    if (job.remux) args.push('-map', '0:v', '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', '-y', remuxed);
    args.push(
      '-map',
      '0:v',
      '-vf',
      `select=not(mod(n\\,${SCRUB_EVERY_FRAMES})),scale=${tileWidth}:${tileHeight},tile=${cols}x${rows}`,
      '-frames:v',
      '1',
      '-q:v',
      '5',
      '-y',
      sheet,
      '-map',
      '0:v',
      '-vf',
      // Quoted min(…): a source already narrower than the copy is not blown up.
      `scale='min(${PROXY_WIDTH},iw)':-2`,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(PROXY_CRF),
      // Every frame a keyframe: that is the whole point of the copy.
      '-g',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      '-y',
      proxyPart,
    );
    try {
      await runCommand(this.opts.ffmpegPath, args, FINALIZE_TIMEOUT_MS);
      renameSync(proxyPart, proxy);
      meta.proxy = proxy.split(/[\\/]/).pop()!;
      if (existsSync(sheet)) {
        meta.scrub = {
          name: sheet.split(/[\\/]/).pop()!,
          cols,
          count,
          tileWidth,
          tileHeight,
          interval: SCRUB_EVERY_FRAMES / PLAYBACK_FPS,
        };
      }
      if (job.remux) {
        renameSync(remuxed, job.file);
        meta.faststart = true;
      }
    } catch (err) {
      // The fragmented original still plays; it just seeks more slowly.
      meta.error = `finalize failed: ${errText(err)}`;
      console.warn(`Field timelapse: finalizing ${job.file} failed: ${meta.error}`);
    } finally {
      rmSync(remuxed, { force: true });
      rmSync(proxyPart, { force: true });
    }
    this.writeMeta(job.file, meta);
  }

  /** Frame count and size of a chunk's video. Counting packets reads the
   *  index only — no decoding. */
  private async probe(file: string): Promise<{ frames: number; width: number; height: number } | null> {
    try {
      const out = await runCommand(
        this.ffprobePath,
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-count_packets',
          '-show_entries',
          'stream=nb_read_packets,width,height',
          '-of',
          'json',
          file,
        ],
        PROBE_TIMEOUT_MS,
      );
      const stream = (JSON.parse(out) as { streams?: { nb_read_packets?: string; width?: number; height?: number }[] })
        .streams?.[0];
      if (!stream?.width || !stream.height) return null;
      return { frames: Number(stream.nb_read_packets ?? 0) || 0, width: stream.width, height: stream.height };
    } catch {
      return null;
    }
  }

  private writeMeta(chunk: string, meta: ChunkMeta): void {
    const file = metaPathOf(chunk);
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(meta, null, 2));
      renameSync(`${file}.tmp`, file);
      this.metaCache.delete(file);
      recordWrite('the timelapse', null);
    } catch (err) {
      recordWrite('the timelapse', err);
      console.error(`Field timelapse: could not write ${file}: ${errText(err)}`);
    }
  }

  private readMeta(chunk: string): ChunkMeta | null {
    const file = metaPathOf(chunk);
    let mtimeMs: number;
    try {
      mtimeMs = statSync(file).mtimeMs;
    } catch {
      return null;
    }
    const cached = this.metaCache.get(file);
    if (cached && cached.mtimeMs === mtimeMs) return cached.meta;
    let meta: ChunkMeta | null = null;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as ChunkMeta;
      if (typeof parsed.startedAt === 'number' && typeof parsed.endedAt === 'number') meta = parsed;
    } catch {
      // Unreadable: treated as not finalized.
    }
    this.metaCache.set(file, { mtimeMs, meta });
    return meta;
  }

  // ── matches, filled in from their recordings ───────────────────────

  /**
   * A match recording is finished. The live capture pauses for matches, so
   * make the chunk it could not from the recording itself, at the same
   * settings — the film then runs straight through each match. A
   * keyframe-only decode of a few minutes of file is seconds of CPU, and it
   * waits in the finalize queue until the match is over.
   */
  onMatchRecorded(match: MatchForTimelapse): void {
    this.fillFromMatch(match, false);
  }

  /**
   * Matches recorded before this filling-in existed, or while it was off:
   * make their chunks now. Called at startup with every match still on disk.
   * Skips a match already filled in, one whose time the live capture already
   * covers, and one older than the chunks are kept — the sweep would only
   * delete it again. Returns how many chunks were queued.
   */
  fillInPastMatches(matches: MatchForTimelapse[]): number {
    const config = this.config();
    const cutoff = localDay(this.now() - config.activeRetentionDays * DAY_MS);
    let queued = 0;
    for (const match of matches) {
      const first = Math.min(...match.recordings.map(r => r.startedAt));
      if (!Number.isFinite(first) || localDay(first) < cutoff) continue;
      queued += this.fillFromMatch(match, true);
    }
    if (queued > 0) console.log(`Field timelapse: filling in ${queued} chunk(s) from past match recordings`);
    return queued;
  }

  private fillFromMatch(match: MatchForTimelapse, skipIfCovered: boolean): number {
    const config = this.config();
    if (!config.enabled || !config.captureWhileRobotsPresent || this.unavailableReason() !== undefined) return 0;
    let queued = 0;
    for (const stream of this.streams()) {
      const rec = match.recordings.find(r => r.name === stream.name);
      if (!rec?.durationSeconds || !existsSync(rec.path)) continue;
      if (skipIfCovered) {
        const start = rec.startedAt;
        const end = start + rec.durationSeconds * 1000;
        // On film already if live chunks cover most of it; a few seconds is
        // only a live chunk closing as the match started.
        const covered =
          [this.finalizing, ...this.finalizeQueue].some(
            j => j?.matchId === match.matchId && j.stream === stream.name,
          ) ||
          this.chunkInfos(start, end).some(
            c =>
              c.stream === stream.name &&
              (c.matchId === match.matchId || Math.min(c.end, end) - Math.max(c.start, start) > (end - start) / 2),
          );
        if (covered) continue;
      }
      const day = localDay(rec.startedAt);
      const dir = join(this.activeRoot, day);
      const slug = slugify(stream.name);
      // Named by its start like a live chunk; a second later if that name is
      // taken (a live chunk that started the same second).
      let at = rec.startedAt;
      let file = join(dir, `${slug}-${hhmmss(at)}.mp4`);
      while (existsSync(file) || this.finalizeQueue.some(j => j.file === file)) {
        at += 1000;
        file = join(dir, `${slug}-${hhmmss(at)}.mp4`);
      }
      this.enqueueFinalize({
        file,
        day,
        stream: stream.name,
        source: 'match',
        matchId: match.matchId,
        startedAt: rec.startedAt,
        endedAt: rec.startedAt + rec.durationSeconds * 1000,
        remux: false,
        derive: { input: rec.path },
      });
      queued++;
    }
    return queued;
  }

  private async encodeFromMatch(job: FinalizeJob): Promise<boolean> {
    const config = this.config();
    const partial = `${job.file}.encoding`;
    try {
      mkdirSync(join(this.activeRoot, job.day), { recursive: true });
      await runCommand(
        this.opts.ffmpegPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          '-threads',
          '2',
          ...(config.activeMode === 'keyframes' ? ['-skip_frame', 'nokey'] : []),
          '-i',
          job.derive!.input,
          '-map',
          '0:v:0',
          ...this.encodeArgs(config),
          '-movflags',
          '+faststart',
          '-f',
          'mp4',
          '-y',
          partial,
        ],
        FINALIZE_TIMEOUT_MS,
      );
      renameSync(partial, job.file);
      console.log(`Field timelapse: made ${job.file.split(/[\\/]/).pop()} from match ${job.matchId}`);
      return true;
    } catch (err) {
      rmSync(partial, { force: true });
      console.warn(`Field timelapse: could not make a chunk from match ${job.matchId}: ${errText(err)}`);
      return false;
    }
  }

  /** Output side of every chunk encode: sample, scale, retime to 30 fps
   *  playback, x264. Live capture and match chunks must agree, or joining
   *  them into a film falls back to a re-encode. */
  private encodeArgs(config: TimelapseConfig): string[] {
    const sample = config.activeMode === 'everySecond' ? 'fps=1,' : '';
    return [
      '-vf',
      `${sample}scale=${config.activeWidth}:-2,setpts=N/${PLAYBACK_FPS}/TB`,
      '-r',
      String(PLAYBACK_FPS),
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(config.activeCrf),
      // One output keyframe per second of playback: a fragmented file is
      // flushed at each one, and a seek never decodes more than a second of
      // film to land.
      '-g',
      String(PLAYBACK_FPS),
      '-pix_fmt',
      'yuv420p',
    ];
  }

  // ── the viewer's timeline ──────────────────────────────────────────

  /** Every chunk overlapping [from, to], placed on the wall clock. */
  chunkInfos(from: number, to: number): ChunkInfo[] {
    const out: ChunkInfo[] = [];
    const now = this.now();
    const writing = new Map((this.jobs ?? []).map(j => [j.file, j]));
    const firstDay = localDay(from - DAY_MS);
    const lastDay = localDay(to);
    for (const day of this.days(this.activeRoot)) {
      if (day < firstDay || day > lastDay) continue;
      const dir = join(this.activeRoot, day);
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const m = CHUNK_NAME.exec(name);
        if (!m) continue;
        const file = join(dir, name);
        const info = this.chunkInfo(file, day, name, m, writing.get(file), now);
        if (info && info.end >= from && info.start <= to) out.push(info);
      }
    }
    return out;
  }

  private chunkInfo(
    file: string,
    day: string,
    name: string,
    m: RegExpExecArray,
    job: ActiveJob | undefined,
    now: number,
  ): ChunkInfo | null {
    const rel = `${day}/${name}`;
    if (job) {
      // Still being written: it ends now, and its length is estimated.
      const end = Math.max(job.startedAt + 1000, now);
      return {
        file: rel,
        stream: job.config.name,
        source: 'live',
        start: job.startedAt,
        end,
        mediaSeconds: (end - job.startedAt) / 1000 / this.fieldSpeed(job.config.name),
        capturing: true,
        estimated: true,
      };
    }
    const meta = this.readMeta(file);
    if (meta) {
      if (meta.mediaSeconds > 0 && meta.endedAt > meta.startedAt) {
        this.lastSpeed.set(meta.stream, (meta.endedAt - meta.startedAt) / 1000 / meta.mediaSeconds);
      }
      return {
        file: rel,
        stream: meta.stream,
        source: meta.source,
        start: meta.startedAt,
        end: meta.endedAt,
        mediaSeconds: meta.mediaSeconds,
        ...(meta.matchId ? { matchId: meta.matchId } : {}),
        ...(meta.proxy ? { proxy: `${day}/${meta.proxy}` } : {}),
        ...(meta.scrub
          ? {
              scrub: {
                file: `${day}/${meta.scrub.name}`,
                cols: meta.scrub.cols,
                count: meta.scrub.count,
                tileWidth: meta.scrub.tileWidth,
                tileHeight: meta.scrub.tileHeight,
                interval: meta.scrub.interval,
              },
            }
          : {}),
      };
    }
    // Closed but not finalized yet (it is in the queue): estimate.
    const logged = this.persisted.sessions.find(s => s.file === rel);
    let end = logged?.endedAt;
    if (end === undefined) {
      try {
        end = statSync(file).mtimeMs;
      } catch {
        return null;
      }
    }
    const start = logged?.startedAt ?? stampTime(day, m[2]);
    const stream = this.streamNameOf(m[1]);
    return {
      file: rel,
      stream,
      source: 'live',
      start,
      end,
      mediaSeconds: (end - start) / 1000 / this.fieldSpeed(stream),
      estimated: true,
    };
  }

  /** Field seconds per second of film: measured from the latest finalized
   *  chunk of the stream, else what the capture mode should give (the
   *  stitched field stream has a 2 s GOP, so keyframes-only is 60×). */
  private fieldSpeed(stream: string): number {
    const measured = this.lastSpeed.get(stream);
    if (measured && Number.isFinite(measured) && measured > 0) return measured;
    return this.config().activeMode === 'everySecond' ? PLAYBACK_FPS : 2 * PLAYBACK_FPS;
  }

  /** Archival frames in [from, to], optionally for one stream. The time
   *  comes from the name (the slot, or the second of a manual capture), not
   *  the file's mtime, which copying can change. */
  framesBetween(
    from: number,
    to: number,
    stream?: string,
  ): { at: number; file: string; thumb?: string; stream: string }[] {
    const out: { at: number; file: string; thumb?: string; stream: string }[] = [];
    const slug = stream === undefined ? undefined : slugify(stream);
    const firstDay = localDay(from);
    const lastDay = localDay(to);
    for (const day of this.days(this.framesRoot)) {
      if (day < firstDay || day > lastDay) continue;
      let names: string[];
      try {
        names = readdirSync(join(this.framesRoot, day)).sort();
      } catch {
        continue;
      }
      const thumbs = new Set(names.filter(n => n.endsWith('.thumb.jpg')));
      for (const name of names) {
        const m = /^(\d{4}|\d{6})-(.+)\.jpg$/.exec(name);
        if (!m || name.endsWith('.thumb.jpg')) continue;
        if (slug !== undefined && m[2] !== slug) continue;
        const at = stampTime(day, m[1]);
        if (at < from || at > to) continue;
        const thumb = `${m[1]}-${m[2]}.thumb.jpg`;
        out.push({
          at,
          file: `${day}/${name}`,
          ...(thumbs.has(thumb) ? { thumb: `${day}/${thumb}` } : {}),
          stream: this.streamNameOf(m[2]),
        });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** A stream's configured name from its slug (files are named by slug). */
  private streamNameOf(slug: string): string {
    return this.opts.getStreams().find(s => slugify(s.name) === slug)?.name ?? slug;
  }

  /**
   * Whether a chunk may be cached by a browser: only once it is finalized.
   * Before that it is either still growing or about to be remuxed in place,
   * and a cached copy mixed with range reads of the new file would decode
   * as garbage.
   */
  isChunkFinal(path: string): boolean {
    const full = this.filePath('active', path);
    if (!full || (this.jobs ?? []).some(j => j.file === full)) return false;
    const meta = this.readMeta(full);
    return meta !== null && (meta.faststart || meta.error !== undefined);
  }

  /** The stream the viewer shows first: the first enabled one. */
  primaryStream(): string | undefined {
    return this.streams()[0]?.name;
  }

  // ── rendering ──────────────────────────────────────────────────────

  /**
   * Build one downloadable film for a date range, from either source:
   *
   *  - `frames`: the archival stills, encoded at the chosen rate. This is the
   *    season film — a year of three-a-day at 12 fps is about 90 seconds.
   *  - `practice`: the chunks captured while robots were here, joined in
   *    order. They were already encoded at capture time, so this is a stream
   *    copy when their settings match, and a re-encode only when they do not
   *    (someone changed the width or crf partway through the range).
   *
   * One at a time: a season of 12 MP JPEGs is minutes of decoding, and two at
   * once would fight the recorders for CPU.
   */
  async renderFilm(opts: {
    source: TimelapseSource;
    from?: string;
    to?: string;
    fps: number;
    height: number;
    stream?: string;
  }): Promise<void> {
    if (this.render?.status === 'running') throw new Error('a film is already being built');
    const streamName = opts.stream ?? this.streams()[0]?.name;
    if (!streamName) throw new Error('no streams are configured');
    const slug = slugify(streamName);
    const parts = opts.source === 'frames' ? this.framesIn(slug, opts) : this.chunksIn(slug, opts);
    if (parts.length === 0) throw new Error('nothing in that range to build from');
    if (opts.source === 'frames' && parts.length < 2) throw new Error('only one frame in that range — nothing to play');

    const started = this.now();
    this.render = { status: 'running', source: opts.source, startedAt: started, frames: parts.length };
    this.emit();
    mkdirSync(this.rendersRoot, { recursive: true });
    const name = `${opts.source === 'frames' ? 'timelapse' : 'practice'}-${localDay(started)}-${hhmmss(started)}.mp4`;
    const out = join(this.rendersRoot, name);
    const list = join(this.rendersRoot, `.${name}.txt`);
    try {
      writeFileSync(list, parts.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n');
      if (opts.source === 'practice') {
        try {
          await this.concat(list, out, ['-c', 'copy']);
        } catch {
          // Mismatched chunks (settings changed mid-range): re-encode instead.
          await this.concat(list, out, [
            '-vf',
            `scale=-2:${opts.height}`,
            '-c:v',
            'libx264',
            '-preset',
            'medium',
            '-crf',
            '22',
            '-pix_fmt',
            'yuv420p',
          ]);
        }
      } else {
        await this.concat(list, out, [
          '-vf',
          `scale=-2:${opts.height},setpts=N/${opts.fps}/TB`,
          '-r',
          String(opts.fps),
          '-c:v',
          'libx264',
          '-preset',
          'medium',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
        ]);
      }
      const bytes = statSync(out).size;
      this.render = {
        status: 'done',
        source: opts.source,
        file: name,
        bytes,
        frames: parts.length,
        startedAt: started,
        finishedAt: this.now(),
      };
      console.log(`Timelapse film built: ${name} (${parts.length} parts, ${(bytes / 1e6).toFixed(0)} MB)`);
    } catch (err) {
      rmSync(out, { force: true });
      this.render = {
        status: 'failed',
        source: opts.source,
        frames: parts.length,
        startedAt: started,
        finishedAt: this.now(),
        error: errText(err),
      };
      console.error(`Timelapse film failed: ${errText(err)}`);
    } finally {
      rmSync(list, { force: true });
      this.refreshTotals();
      this.emit();
    }
  }

  private concat(list: string, out: string, encodeArgs: string[]): Promise<string> {
    return runCommand(
      this.opts.ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        list,
        ...encodeArgs,
        '-movflags',
        '+faststart',
        '-y',
        out,
      ],
      RENDER_TIMEOUT_MS,
    );
  }

  /** Archival frames for one stream in a day range, oldest first. Thumbnails
   *  are skipped — they end `.thumb.jpg`, not `-<slug>.jpg`. */
  private framesIn(slug: string, range: { from?: string; to?: string }): string[] {
    const out: string[] = [];
    for (const day of this.daysIn(this.framesRoot, range)) {
      const dir = join(this.framesRoot, day);
      for (const name of readdirSync(dir).sort()) {
        if (name.endsWith(`-${slug}.jpg`)) out.push(join(dir, name));
      }
    }
    return out;
  }

  /** Robots-present chunks for one stream in a day range, oldest first. */
  private chunksIn(slug: string, range: { from?: string; to?: string }): string[] {
    const out: string[] = [];
    for (const day of this.daysIn(this.activeRoot, range)) {
      const dir = join(this.activeRoot, day);
      for (const name of readdirSync(dir).sort()) {
        if (name.startsWith(`${slug}-`) && name.endsWith('.mp4')) out.push(join(dir, name));
      }
    }
    return out;
  }

  private daysIn(root: string, range: { from?: string; to?: string }): string[] {
    return this.days(root).filter(d => (!range.from || d >= range.from) && (!range.to || d <= range.to));
  }

  /** Films built so far, newest first. */
  listRenders(): TimelapseRenderFile[] {
    if (!existsSync(this.rendersRoot)) return [];
    const out: TimelapseRenderFile[] = [];
    for (const file of readdirSync(this.rendersRoot)) {
      if (!file.endsWith('.mp4')) continue;
      try {
        const st = statSync(join(this.rendersRoot, file));
        out.push({ file, bytes: st.size, at: st.mtimeMs });
      } catch {
        // deleted underneath us
      }
    }
    return out.sort((a, b) => b.at - a.at);
  }

  /** Delete one built film. Returns false if the name is not one of ours. */
  deleteRender(file: string): boolean {
    const full = this.filePath('render', file);
    if (!full) return false;
    rmSync(full, { force: true });
    console.log(`Timelapse film deleted by admin: ${file}`);
    if (this.render?.file === file) this.render = undefined;
    this.refreshTotals();
    this.emit();
    return true;
  }

  /**
   * Everything on disk for a range of days, read from the filesystem rather
   * than the log so it stays right across restarts and manual tidying.
   */
  listing(range: { from?: string; to?: string } = {}): TimelapseListing {
    const byDay = new Map<string, TimelapseDayListing>();
    const dayOf = (day: string): TimelapseDayListing => {
      let entry = byDay.get(day);
      if (!entry) {
        entry = { day, frames: [], practice: [] };
        byDay.set(day, entry);
      }
      return entry;
    };

    for (const day of this.daysIn(this.framesRoot, range)) {
      const dir = join(this.framesRoot, day);
      const names = readdirSync(dir).sort();
      const thumbs = new Set(names.filter(n => n.endsWith('.thumb.jpg')));
      for (const name of names) {
        if (!name.endsWith('.jpg') || name.endsWith('.thumb.jpg')) continue;
        const m = /^(\d{4,6})-(.+)\.jpg$/.exec(name);
        if (!m) continue;
        const thumbName = `${m[1]}-${m[2]}.thumb.jpg`;
        try {
          const st = statSync(join(dir, name));
          dayOf(day).frames.push({
            // A four-digit stamp is a scheduled slot; six means "capture now".
            slot: m[1].length === 4 ? `${m[1].slice(0, 2)}:${m[1].slice(2)}` : 'manual',
            at: st.mtimeMs,
            stream: m[2],
            file: `${day}/${name}`,
            thumb: thumbs.has(thumbName) ? `${day}/${thumbName}` : undefined,
            bytes: st.size,
          });
        } catch {
          // deleted underneath us
        }
      }
    }

    for (const day of this.daysIn(this.activeRoot, range)) {
      const dir = join(this.activeRoot, day);
      for (const name of readdirSync(dir).sort()) {
        if (!name.endsWith('.mp4')) continue;
        const m = /^(.+)-(\d{6})\.mp4$/.exec(name);
        try {
          const st = statSync(join(dir, name));
          dayOf(day).practice.push({
            file: `${day}/${name}`,
            stream: m?.[1] ?? name,
            at: st.mtimeMs,
            bytes: st.size,
          });
        } catch {
          // deleted underneath us
        }
      }
    }

    return {
      type: 'timelapseListing',
      days: [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day)),
      scannedAt: this.now(),
    };
  }

  // ── files on disk ──────────────────────────────────────────────────

  /** Absolute path of a stored file, or undefined if the name is not one of
   *  ours. Paths from clients never reach the filesystem unchecked. */
  filePath(kind: 'frame' | 'active' | 'scrub' | 'proxy' | 'render', path: string): string | undefined {
    if (kind === 'render') {
      if (!/^[A-Za-z0-9._-]{1,120}\.mp4$/.test(path) || path.includes('..')) return undefined;
      const full = join(this.rendersRoot, path);
      return existsSync(full) ? full : undefined;
    }
    const m = /^(\d{4}-\d{2}-\d{2})\/([A-Za-z0-9._-]{1,120})$/.exec(path);
    if (!m || path.includes('..')) return undefined;
    const [, day, name] = m;
    if (kind === 'frame' && !name.endsWith('.jpg')) return undefined;
    if (kind === 'active' && !name.endsWith('.mp4')) return undefined;
    if (kind === 'scrub' && !name.endsWith('.scrub.jpg')) return undefined;
    if (kind === 'proxy' && !name.endsWith('.scrub.m4v')) return undefined;
    const full = join(kind === 'frame' ? this.framesRoot : this.activeRoot, day, name);
    return existsSync(full) ? full : undefined;
  }

  /** Days that have archival frames, oldest first. */
  private days(root: string): string[] {
    if (!existsSync(root)) return [];
    return readdirSync(root)
      .filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n))
      .sort();
  }

  /** Delete what is past its retention. Frames and chunks have separate
   *  windows — the point of the feature is that the frames outlive
   *  everything else on the disk. */
  sweep(): void {
    const config = this.config();
    const now = this.now();
    let removed = 0;
    if (config.frameRetentionDays > 0) {
      const cutoff = localDay(now - config.frameRetentionDays * 24 * 60 * 60 * 1000);
      for (const day of this.days(this.framesRoot)) {
        if (day >= cutoff) continue;
        rmSync(join(this.framesRoot, day), { recursive: true, force: true });
        removed++;
      }
    }
    if (config.frameRetentionDays > 0 && this.opts.activity) {
      // Kept as long as anything it describes: tiny, and the frames outlive
      // the chunks unless frames are set to go sooner.
      const keepDays = Math.max(config.frameRetentionDays, config.activeRetentionDays);
      removed += this.opts.activity.sweep(localDay(now - keepDays * DAY_MS));
    }
    const activeCutoff = localDay(now - config.activeRetentionDays * 24 * 60 * 60 * 1000);
    for (const day of this.days(this.activeRoot)) {
      if (day >= activeCutoff) continue;
      // Never delete the day an encoder is still writing into.
      if ((this.jobs ?? []).some(j => j.day === day)) continue;
      rmSync(join(this.activeRoot, day), { recursive: true, force: true });
      removed++;
    }
    if (removed > 0) console.log(`Field timelapse: swept ${removed} day(s) past retention`);
    this.prunePersisted();
    this.refreshTotals();
    this.emit();
  }

  /** Drop log entries whose files are gone, so the admin list matches disk. */
  private prunePersisted(): void {
    const before = this.persisted.frames.length + this.persisted.sessions.length;
    this.persisted.frames = this.persisted.frames.filter(f => f.files.some(x => this.filePath('frame', x.file)));
    this.persisted.sessions = this.persisted.sessions.filter(s => this.filePath('active', s.file));
    if (before !== this.persisted.frames.length + this.persisted.sessions.length) this.persist();
  }

  private refreshTotals(): void {
    const scan = (root: string, nested: boolean): { count: number; bytes: number } => {
      let count = 0;
      let bytes = 0;
      const dirs = nested ? this.days(root).map(d => join(root, d)) : existsSync(root) ? [root] : [];
      for (const dir of dirs) {
        let names: string[];
        try {
          names = readdirSync(dir);
        } catch {
          continue;
        }
        for (const name of names) {
          try {
            const st = statSync(join(dir, name));
            if (!st.isFile() || name.startsWith('.')) continue;
            count++;
            bytes += st.size;
          } catch {
            // deleted underneath us
          }
        }
      }
      return { count, bytes };
    };
    const frames = scan(this.framesRoot, true);
    this.totals = {
      frameCount: frames.count,
      frameBytes: frames.bytes,
      sessionBytes: scan(this.activeRoot, true).bytes,
      renderBytes: scan(this.rendersRoot, false).bytes,
    };
  }

  // ── persistence ────────────────────────────────────────────────────

  private load(): void {
    mkdirSync(this.root, { recursive: true });
    loadStore(
      join(this.root, STATE_FILE),
      {
        what: 'timelapse list',
        lost: "The pictures and clips are still on the disk, but pFMS doesn't list the older ones any more.",
      },
      (parsed: PersistedState) => {
        if (Array.isArray(parsed.frames)) this.persisted.frames = parsed.frames;
        if (Array.isArray(parsed.sessions)) this.persisted.sessions = parsed.sessions;
      },
    );
  }

  private persist(): void {
    saveStore(join(this.root, STATE_FILE), 'timelapse list', JSON.stringify(this.persisted, null, 2));
  }

  private emit(): void {
    const state = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(state);
      } catch (err) {
        console.error('Error in FieldTimelapse listener:', err);
      }
    }
  }
}

// ── helpers ──────────────────────────────────────────────────────────

/**
 * `fetch`, but connecting to a fixed address instead of resolving the host —
 * the same thing `curl --resolve` does.
 *
 * Node's fetch gives no way to pin an address or prefer a family per call,
 * and `dns.setDefaultResultOrder` would change every lookup this process
 * makes. So this one goes through `node:https`, which takes a `lookup`. The
 * URL keeps its hostname, so SNI and certificate verification are unchanged
 * — this pins *where* to connect, never *what to trust*.
 */
export function pinnedFetch(
  url: string,
  init: RequestInit,
  address: string,
): Promise<{ ok: boolean; status: number; text: () => Promise<string> }> {
  const target = new URL(url);
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = send(
      target,
      {
        method: (init.method as string) ?? 'GET',
        headers: (init.headers as Record<string, string>) ?? {},
        // Hand net.connect the address we were given, whatever DNS says.
        lookup: (_hostname, _options, callback) =>
          callback(null, [{ address, family: address.includes(':') ? 6 : 4 }] as never, undefined as never),
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', c => chunks.push(c as Buffer));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            text: async () => Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (init.signal) init.signal.addEventListener('abort', () => req.destroy(new Error('aborted')));
    if (init.body) req.write(init.body as string);
    req.end();
  });
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const errText = (err: unknown) => (err as Error).message ?? String(err);

/** Local calendar day, `YYYY-MM-DD` — the same day a human at the shop means. */
export function localDay(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function hhmmss(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** Epoch ms of a file-name stamp (`HHMM` or `HHMMSS`) on a local day. */
export function stampTime(day: string, stamp: string): number {
  const [y, mo, d] = day.split('-').map(Number);
  const h = Number(stamp.slice(0, 2));
  const mi = Number(stamp.slice(2, 4));
  const sec = stamp.length >= 6 ? Number(stamp.slice(4, 6)) : 0;
  return new Date(y, mo - 1, d, h, mi, sec, 0).getTime();
}

/** Sidecar of a chunk: `<chunk minus .mp4>.json`. */
const metaPathOf = (chunk: string) => chunk.replace(/\.mp4$/, '.json');
/** Scrub sheet of a chunk: `<chunk minus .mp4>.scrub.jpg`. */
const scrubPathOf = (chunk: string) => chunk.replace(/\.mp4$/, '.scrub.jpg');
/** Scrub copy of a chunk: `<chunk minus .mp4>.scrub.m4v`. Not `.mp4`, so
 *  nothing that lists a day's chunks mistakes it for one. */
const proxyPathOf = (chunk: string) => chunk.replace(/\.mp4$/, '.scrub.m4v');

/** Epoch ms of "HH:MM" on the local day of `now`. Built from local calendar
 *  fields so it lands on the right wall-clock time across a DST change. */
export function slotTime(now: number, slot: string): number {
  const [h, m] = slot.split(':').map(Number);
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
}

/** Ask ffmpeg to finish the file it is writing, and wait for it to do so. */
function quit(proc: ChildProcess): Promise<void> {
  return new Promise<void>(resolve => {
    const kill = setTimeout(() => proc.kill('SIGKILL'), STOP_GRACE_MS);
    proc.once('exit', () => {
      clearTimeout(kill);
      resolve();
    });
    try {
      proc.stdin?.write('q');
      proc.stdin?.end();
    } catch {
      proc.kill('SIGTERM');
    }
  });
}

const bytesIn = (file: string) => statSync(file, { throwIfNoEntry: false })?.size ?? 0;
