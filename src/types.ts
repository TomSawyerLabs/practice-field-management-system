// Type-only import — game/types imports types back, but both are erased at runtime
import type { GameCatalogEntry, GameDefinition } from './game/types.js';
import { practiceDayOf } from './utils.js';

export interface StationDetails {
  ssid: string;
  hashedWpaKey: string;
  wpaKeySalt: string;
  isLinked: boolean;
  macAddress: MacAddress | '';
  dataAgeMs: number;
  signalDbm: number;
  noiseDbm: number;
  signalNoiseRatio: number;
  rxRateMbps: number;
  rxPackets: number;
  rxBytes: number;
  txRateMbps: number;
  txPackets: number;
  txBytes: number;
  bandwidthUsedMbps: number;
  connectionQuality: ConnectionQuality | '';
}

export type RadioChannel =
  | 5
  | 13
  | 21
  | 29
  | 37
  | 45
  | 53
  | 61
  | 69
  | 77
  | 85
  | 93
  | 101
  | 109
  | 117
  | 125
  | 133
  | 141
  | 149
  | 157
  | 165
  | 173
  | 181
  | 189
  | 197
  | 205
  | 213
  | 221
  | 229;
export type Alliance = 'red' | 'blue';

// ── Station identity (physical slot, decoupled from radio naming) ───
export type SlotNumber = 1 | 2 | 3 | 4 | 5 | 6;
export type StationName = `slot${SlotNumber}`;
export const StationNameList = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'] as const;
export const StationNameRegex = /^slot[1-6]$/;

// ── Radio-native naming (VH-113 firmware uses red1-blue3) ───────────
export type StationNumber = 1 | 2 | 3;
export type RadioStationName = `${Alliance}${StationNumber}`;
export const RadioStationNameList = ['red1', 'red2', 'red3', 'blue1', 'blue2', 'blue3'] as const;

/** Default mapping from internal slot names to radio station names. */
export const defaultSlotToRadio: Record<StationName, RadioStationName> = {
  slot1: 'red1',
  slot2: 'red2',
  slot3: 'red3',
  slot4: 'blue1',
  slot5: 'blue2',
  slot6: 'blue3',
};

/** Inverse mapping from radio station names to internal slot names. */
export const defaultRadioToSlot: Record<RadioStationName, StationName> = Object.fromEntries(
  Object.entries(defaultSlotToRadio).map(([slot, radio]) => [radio, slot]),
) as Record<RadioStationName, StationName>;
export type Status = 'BOOTING' | 'CONFIGURING' | 'ACTIVE' | 'ERROR';
export type VLAN = '10_20_30' | '40_50_60' | '70_80_90';
export type ConnectionQuality = 'excellent' | 'good' | 'caution' | 'warning';

export function isConnectionQuality(quality: unknown): quality is ConnectionQuality {
  if (typeof quality !== 'string') return false;
  return ['excellent', 'good', 'caution', 'warning'].includes(quality);
}

type HexDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
type HexByte = `${HexDigit}${HexDigit}`;
export type MacAddress = string; // `${HexByte}:${HexByte}:${HexByte}:${HexByte}:${HexByte}:${HexByte}`;
export function isMacAddress(mac: unknown): mac is MacAddress {
  if (typeof mac !== 'string') return false;
  return /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/.test(mac);
}

export function isVLAN(vlan: unknown): vlan is VLAN {
  if (typeof vlan !== 'string') return false;
  return ['10_20_30', '40_50_60', '70_80_90'].includes(vlan);
}

export function isStationDetails(details: unknown): details is StationDetails {
  if (!details) return false;
  if (typeof details !== 'object') return false;

  const {
    ssid,
    hashedWpaKey,
    wpaKeySalt,
    isLinked,
    macAddress,
    dataAgeMs,
    signalDbm,
    noiseDbm,
    signalNoiseRatio,
    rxRateMbps,
    rxPackets,
    rxBytes,
    txRateMbps,
    txPackets,
    txBytes,
    bandwidthUsedMbps,
    connectionQuality,
  } = details as StationDetails;

  if (typeof ssid !== 'string') return false;
  if (typeof hashedWpaKey !== 'string') return false;
  if (typeof wpaKeySalt !== 'string') return false;
  if (typeof isLinked !== 'boolean') return false;
  if (typeof dataAgeMs !== 'number') return false;
  if (typeof signalDbm !== 'number') return false;
  if (typeof noiseDbm !== 'number') return false;
  if (typeof signalNoiseRatio !== 'number') return false;
  if (typeof rxRateMbps !== 'number') return false;
  if (typeof rxPackets !== 'number') return false;
  if (typeof rxBytes !== 'number') return false;
  if (typeof txRateMbps !== 'number') return false;
  if (typeof txPackets !== 'number') return false;
  if (typeof txBytes !== 'number') return false;
  if (typeof bandwidthUsedMbps !== 'number') return false;

  if (!ssid) return false;
  if (!hashedWpaKey) return false;
  if (!wpaKeySalt) return false;

  if (macAddress !== '' && !isMacAddress(macAddress)) return false;

  if (connectionQuality !== '' && !isConnectionQuality(connectionQuality)) return false;

  return true;
}

/** Validate a raw radio response (station keys are radio-native red1-blue3). */
export function isValidRawRadioUpdate(update: unknown): update is RawRadioUpdate {
  if (typeof update !== 'object') return false;
  if (!update) return false;

  const { channel, channelBandwidth, redVlans, blueVlans, status, stationStatuses, syslogIpAddress, version } =
    update as RawRadioUpdate;

  if (!isStatus(status)) return false;

  if (status !== 'BOOTING') {
    if (!isRadioChannel(channel)) return false;
    if (!isChannelBandwidth(channelBandwidth)) return false;
    if (!isSyslogIpAddress(syslogIpAddress)) return false;
  }

  if (!isVLAN(redVlans)) return false;
  if (!isVLAN(blueVlans)) return false;
  if (!isRawStationStatuses(stationStatuses)) return false;
  if (!isVersion(version)) return false;

  return true;
}

/** Translate a validated raw radio update to our internal slot-keyed format. */
export function translateRadioUpdate(raw: RawRadioUpdate): RadioUpdate {
  const stationStatuses = {} as Record<StationName, StationDetails | null>;
  for (const radioName of RadioStationNameList) {
    const slotName = defaultRadioToSlot[radioName];
    stationStatuses[slotName] = raw.stationStatuses[radioName];
  }
  return { ...raw, stationStatuses };
}

/** pFMS's address on field control: the trunk's untagged network, or the
 *  field-control interface when one is set. Fixed by the Driver Station
 *  protocol, not ours to choose: a DS looks for its FMS at this address, so
 *  it can't be a setting. */
export const FIELD_CONTROL_ADDRESS = '10.0.100.5';

// ── Setup wizard probe ──────────────────────────────────────────────

/** Ordered setup stages — each one only makes sense once the prior one passes.
 *  The first five bring the field up; the rest walk through the features that
 *  sit on top of it. */
export const SetupStepOrder = [
  'host',
  'admin',
  'interfaces',
  'fieldControl',
  'radio',
  'teamVlans',
  'audio',
  'scoreboard',
  'deployment',
] as const;

export type SetupStepId = (typeof SetupStepOrder)[number];

/** Per-step wizard progress, so setup can be abandoned and resumed. */
export interface SetupStepProgress {
  status: 'pending' | 'done' | 'skipped';
  at?: number;
}

/** How the operator wants pFMS to keep running across reboots. */
export type DeploymentMode = 'systemd' | 'docker';

/** Settings the wizard persists. Each one overrides its env-var equivalent. */
export interface SetupSettings {
  /** Chosen way to run pFMS permanently — drives which walkthrough is shown. */
  deploymentMode?: DeploymentMode;
  vlanInterface?: string;
  /** Where field control lives when it isn't the trunk's native VLAN: a
   *  tagged sub-interface (`eno1.100`) or a separate NIC. */
  fieldControlInterface?: string;
  radioUrl?: string;
  /** Base URL of a WHEP server for the scoreboard's video view. */
  videoProxyTarget?: string;
  /** Operator confirmed casting works on a real TV. */
  castVerified?: boolean;
  /** Operator confirmed they heard the test sound on the field speaker. */
  audioVerified?: boolean;
  /** Video streams pFMS records for every match (see MatchRecorder). */
  recordingStreams?: RecordingStreamConfig[];
  /** Days to keep match recordings before the sweep deletes them. */
  recordingRetentionDays?: number;
  /** Days to keep teams' practice clips ("record while enabled"). Shorter
   *  than matches: there are far more of them and they are the team's to
   *  download, not the field's record. */
  practiceRetentionDays?: number;
  /** Free space, in GB, below which no new practice clips are recorded. */
  recordingMinFreeGb?: number;
  /** Answer a request in the Slack support channel with a live picture of
   *  the field. Off unless switched on. */
  slackSnapshots?: boolean;
  /** Whether robots NOT in a match can be enabled from their own Driver
   *  Station (pFMS sends a "not in match" release so the DS keeps local
   *  control). Absent/true = on; set false via the admin switch to hold
   *  not-in-match robots disabled. */
  outOfMatchControl?: boolean;
  /** Hold teams' Wi-Fi requests instead of applying them — same effect as a
   *  match existing. Staff apply them from the match or admin page. Absent /
   *  false = requests apply as they come (once robots are disabled). */
  holdRadioChanges?: boolean;
  /** Hold teams' Wi-Fi requests while a match is set up or just over (the
   *  `created` and `postMatch` phases). Absent / true = hold; false = they
   *  apply as they come in those phases. A running match always holds them.
   *  Flipped from the match page (`matchHoldWifi`) or the admin page. */
  holdRadioChangesForMatch?: boolean;
  /** Wireless interface pFMS may use to listen for robots' networks (2.4 GHz,
   *  and 5/6 GHz where the card has them) and check their passphrases (see
   *  robotWifiScan.ts). Absent / empty = the robot Wi-Fi scan is off. pFMS
   *  runs its own wpa_supplicant on it; it may be the 6 GHz watch's card. */
  robotWifiInterface?: string;
  /** Wireless interface pFMS may use to listen on 6 GHz for other access
   *  points using a team's network name — a team's own AP left on, which
   *  the robot may join instead of the field (see sixGhzWatch.ts). Needs a
   *  6 GHz-capable card; it may be the robot scan's. Absent / empty = off. */
  sixGhzWatchInterface?: string;
  /** Two-letter country for pFMS's Wi-Fi cards' regulatory domain (set on
   *  every card pFMS runs — 6 GHz needs it; the kernel keeps one for the
   *  whole host). Absent = `US`. */
  wifiCountry?: string;
  /** When a match ends, queue every robot on the field to leave unless it
   *  plays on (joins the next match, or its team presses Keep). Nothing
   *  leaves until staff apply. Absent / true = on. */
  releaseAfterMatch?: boolean;
  /** While a team is waiting for a slot on a full field, release the robot
   *  that has been off the field Wi-Fi longest once it has been off this many
   *  minutes; the waiting robot takes its slot. Host robots are never
   *  released this way. Absent = 5; 0 = never. */
  idleReleaseMinutes?: number;
  /** Teams hosting the field. Their robots stay configured through the daily
   *  reset, aren't queued to leave when a match ends, and sit last on staff's
   *  lists of who to release. All of that is off while the match queue is in
   *  use, which is what a scrimmage looks like. */
  hostTeams?: number[];
  /** Field policy on robot control systems. 'none' (default) says nothing to
   *  teams; 'preferSystemCore' warns roboRIO teams; the block modes fail the
   *  robot check for the disallowed control system. */
  controllerPolicy?: ControllerPolicy;
  /** Address this field is reachable at from anywhere, e.g.
   *  `https://pfms.example.org` — used to build the post-match QR link. */
  publicUrl?: string;
  /** Long-term timelapse of the field: a few archival frames a day, plus a
   *  fast timelapse while robots are here. Absent = off. */
  timelapse?: TimelapseConfig;
  /** Whether the single-file binary updates itself, and when (see
   *  src/updateManager.ts). Absent = off. A checkout ignores it. */
  autoUpdate?: AutoUpdatePolicy;
  /** Id of the game new matches run (src/game/). Absent = REBUILT. A match
   *  already set up keeps the game it was set up with. */
  game?: string;
  /** DHCP lease time of the guest/laptop network, in hours. A team's network
   *  lock lets a logged-in laptop's address through until this long has
   *  passed with no traffic from it, the longest the router holds the address
   *  for it. Absent = 24 (UniFi's default). */
  guestLeaseHours?: number;
  /** Robots are reachable only by laptops logged in as their team, for every
   *  team, and a team's first password comes from an admin (src/robotAccess.ts).
   *  Absent = a team chooses for itself. */
  teamLoginRequired?: boolean;
}

/** How the packaged binary handles new builds on its own.
 *  - `off` — only when an admin presses Update (checks only when asked)
 *  - `notify` — checks hourly and says so on the admin page; never installs
 *  - `window` — installs inside the daily window, once the field has been
 *    idle (no match set up or running) for `idleMinutes`
 *  - `idle` — installs whenever the field has been idle for `idleMinutes` */
export interface AutoUpdatePolicy {
  mode: 'off' | 'notify' | 'window' | 'idle';
  /** Local time, `HH:MM`. The window may cross midnight. */
  windowStart?: string;
  windowEnd?: string;
  idleMinutes?: number;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isAutoUpdatePolicy(v: unknown): v is AutoUpdatePolicy {
  const p = v as AutoUpdatePolicy;
  if (typeof p !== 'object' || !p) return false;
  if (!['off', 'notify', 'window', 'idle'].includes(p.mode)) return false;
  if (p.windowStart !== undefined && !(typeof p.windowStart === 'string' && HHMM.test(p.windowStart))) return false;
  if (p.windowEnd !== undefined && !(typeof p.windowEnd === 'string' && HHMM.test(p.windowEnd))) return false;
  if (
    p.idleMinutes !== undefined &&
    !(
      typeof p.idleMinutes === 'number' &&
      Number.isInteger(p.idleMinutes) &&
      p.idleMinutes >= 0 &&
      p.idleMinutes <= 24 * 60
    )
  )
    return false;
  return true;
}

/** One video source pFMS records during matches. Anything ffmpeg can read
 *  (RTSP from the field's stitchd/MediaMTX, an HLS or HTTP stream, …). */
export interface RecordingStreamConfig {
  /** Short label, also used in file names ("all-field", "Field cam"). */
  name: string;
  url: string;
  enabled: boolean;
}

export function isRecordingStreamConfig(v: unknown): v is RecordingStreamConfig {
  const c = v as RecordingStreamConfig;
  return (
    typeof c === 'object' &&
    c !== null &&
    typeof c.name === 'string' &&
    c.name.trim().length > 0 &&
    c.name.length <= 40 &&
    typeof c.url === 'string' &&
    isStreamSourceUrl(c.url) &&
    typeof c.enabled === 'boolean'
  );
}

// ── Long-term timelapse ─────────────────────────────────────────────

/**
 * An HTTP call pFMS makes either side of a scheduled timelapse frame, so the
 * field can be lit the same way in every archival frame.
 *
 * Deliberately generic rather than a Home Assistant integration: the pre
 * action drives the lights to a known level, the post action puts them back,
 * and pFMS does not need to know which of Home Assistant, Hue, Shelly or a
 * shop-specific endpoint is on the other end. `headers` is where a bearer
 * token goes, so header values are treated as secrets: they are replaced with
 * `SECRET_KEPT` on the way out to clients and restored on the way back in
 * (see `redactSetupSettings`). Without that they would ride along in the
 * `setupConfigState` every station page receives on connect.
 */
export interface TimelapseAction {
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  headers?: Record<string, string>;
  /** Request body, sent as `application/json` unless `headers` says otherwise. */
  body?: string;
}

export function isTimelapseAction(v: unknown): v is TimelapseAction {
  const a = v as TimelapseAction;
  if (typeof a !== 'object' || a === null) return false;
  if (a.method !== 'GET' && a.method !== 'POST' && a.method !== 'PUT') return false;
  if (typeof a.url !== 'string' || !/^https?:\/\/[^\s]+$/.test(a.url) || a.url.length > 500) return false;
  if (a.headers !== undefined) {
    if (typeof a.headers !== 'object' || a.headers === null || Array.isArray(a.headers)) return false;
    const entries = Object.entries(a.headers);
    if (entries.length > 10) return false;
    // A header name with a newline in it would let one setting inject others.
    if (!entries.every(([k, v]) => /^[A-Za-z0-9-]{1,64}$/.test(k) && typeof v === 'string' && !/[\r\n]/.test(v)))
      return false;
  }
  if (a.body !== undefined && (typeof a.body !== 'string' || a.body.length > 4000)) return false;
  return true;
}

/**
 * How the lights are driven around an archival frame.
 *
 * Two ways in, because they suit different people:
 *
 *  - `homeAssistant` is the managed one. Point pFMS at Home Assistant, give
 *    it a token, tick the lights you want on, and it builds the calls: it
 *    snapshots the current state, turns your entities on, and restores the
 *    snapshot afterwards. It expands light *groups* to their members for the
 *    snapshot, because a group's state is derived — restoring the group
 *    would turn on members that were deliberately off.
 *  - `http` is the escape hatch: your own list of calls, run in order. Hue,
 *    Shelly, a relay board, a shell script behind a webhook — anything that
 *    answers HTTP, with no support needed from pFMS.
 */
export type TimelapseLights =
  | { mode: 'none' }
  | { mode: 'http'; preActions?: TimelapseAction[]; postActions?: TimelapseAction[] }
  | {
      /**
       * Home Assistant owns the whole sequence; pFMS holds no credential.
       *
       * pFMS posts to `startWebhookId` with a nonce; the automation records
       * the light state, turns the lights on, waits for them to report on,
       * and calls pFMS back at `/api/timelapse/lights-ready` with that nonce.
       * pFMS shoots the moment the callback lands (or after
       * `readyTimeoutSeconds`, recording the lights as failed), then posts to
       * `doneWebhookId` so the automation restores what it recorded.
       *
       * The webhook ids are the only secret, and each is a capability for one
       * automation rather than a key to the whole house — so they are masked
       * on the way out to clients exactly like a token.
       */
      mode: 'haWebhook';
      baseUrl: string;
      /**
       * Connect to this address instead of resolving `baseUrl`'s host —
       * curl's `--resolve`. TLS is still verified against the hostname, so
       * an `https://` URL stays a real certificate check.
       *
       * Why it exists: Home Assistant decides a webhook is "local" from the
       * client address, and only private/loopback/link-local count. A LAN
       * that runs IPv6 hands out globally-scoped addresses, so a request
       * from the next rack over is judged remote and dropped — with a 200
       * and nothing but a line in HA's log. Pinning the connection to the
       * v4 address keeps the pretty https:// name and lands the request
       * from a private address.
       */
      connectAddress?: string;
      startWebhookId: string;
      doneWebhookId?: string;
      /** How long to wait for "the lights are on" before shooting anyway. */
      readyTimeoutSeconds: number;
      /** Where HA should call back. Not used by the server — it only fills in
       *  the ready-to-paste YAML in the admin panel. */
      callbackUrl?: string;
    }
  | {
      mode: 'homeAssistant';
      /** Base URL, e.g. `http://homeassistant.local:8123`. */
      baseUrl: string;
      /** Long-lived access token. Masked on the way out to clients, like any
       *  other secret in the settings. */
      token?: string;
      /** What to turn on. Groups are fine — they are expanded for the
       *  snapshot so per-fixture state survives the restore. */
      entityIds: string[];
    };

/** Scene pFMS creates to hold the pre-capture light state. */
export const TIMELAPSE_RESTORE_SCENE = 'pfms_timelapse_restore';

export function isTimelapseLights(v: unknown): v is TimelapseLights {
  const l = v as TimelapseLights;
  if (typeof l !== 'object' || l === null) return false;
  if (l.mode === 'none') return true;
  if (l.mode === 'http') {
    const ok = (a: unknown[] | undefined) =>
      a === undefined || (Array.isArray(a) && a.length <= 4 && a.every(isTimelapseAction));
    return ok(l.preActions) && ok(l.postActions);
  }
  if (l.mode === 'haWebhook') {
    const id = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(v);
    return (
      typeof l.baseUrl === 'string' &&
      /^https?:\/\/[^\s]+$/.test(l.baseUrl) &&
      l.baseUrl.length <= 300 &&
      id(l.startWebhookId) &&
      (l.doneWebhookId === undefined || id(l.doneWebhookId)) &&
      (l.connectAddress === undefined ||
        (typeof l.connectAddress === 'string' && /^[0-9a-fA-F.:]{3,45}$/.test(l.connectAddress))) &&
      typeof l.readyTimeoutSeconds === 'number' &&
      l.readyTimeoutSeconds >= 1 &&
      l.readyTimeoutSeconds <= 120 &&
      (l.callbackUrl === undefined ||
        (typeof l.callbackUrl === 'string' && /^https?:\/\/[^\s]+$/.test(l.callbackUrl) && l.callbackUrl.length <= 300))
    );
  }
  if (l.mode === 'homeAssistant') {
    return (
      typeof l.baseUrl === 'string' &&
      /^https?:\/\/[^\s]+$/.test(l.baseUrl) &&
      l.baseUrl.length <= 300 &&
      (l.token === undefined || (typeof l.token === 'string' && l.token.length <= 2000 && !/[\r\n]/.test(l.token))) &&
      Array.isArray(l.entityIds) &&
      l.entityIds.length <= 100 &&
      l.entityIds.every(e => typeof e === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(e))
    );
  }
  return false;
}

/** How the fast (robots-present) timelapse samples the stream. `keyframes`
 *  decodes only keyframes — a fifth of the CPU of `everySecond`, at whatever
 *  rate the source's GOP gives (0.5 fps on the stitched field stream). */
export type TimelapseActiveMode = 'keyframes' | 'everySecond';

export interface TimelapseConfig {
  enabled: boolean;
  /** Local clock times ("HH:MM") for the daily archival frames. */
  dailyTimes: string[];
  /** Also run the fast timelapse while robots are on the field. */
  captureWhileRobotsPresent: boolean;
  activeMode: TimelapseActiveMode;
  /** x264 quality for the fast timelapse: lower is better and bigger. */
  activeCrf: number;
  /** Width the fast timelapse is scaled to; height follows the aspect. */
  activeWidth: number;
  /** Days to keep the fast-timelapse chunks. */
  activeRetentionDays: number;
  /** Days to keep the daily archival frames; 0 keeps them forever. */
  frameRetentionDays: number;
  /** How the lights are driven around each archival frame. */
  lights: TimelapseLights;
  /** Seconds between turning the lights on and the shutter, for them to
   *  settle (and for a fluorescent to come up to colour). */
  settleSeconds: number;
}

/**
 * Stand-in for a stored secret in settings sent to clients.
 *
 * `setupConfigState` goes to every internal client on connect — station pages
 * included, and those are not authenticated. Anything secret in the settings
 * therefore has to be masked on the way out. A client that sends this value
 * back is saying "leave that one alone", which is what lets the admin page
 * edit the rest of an action without ever holding the token.
 */
export const SECRET_KEPT = '••• unchanged •••';

/** The settings with every secret masked, safe to send to clients. */
export function redactSetupSettings(settings: SetupSettings): SetupSettings {
  const lights = settings.timelapse?.lights;
  if (!lights || lights.mode === 'none') return settings;

  let masked: TimelapseLights;
  if (lights.mode === 'haWebhook') {
    masked = {
      ...lights,
      startWebhookId: SECRET_KEPT,
      doneWebhookId: lights.doneWebhookId === undefined ? undefined : SECRET_KEPT,
    };
  } else if (lights.mode === 'homeAssistant') {
    if (lights.token === undefined) return settings;
    masked = { ...lights, token: SECRET_KEPT };
  } else {
    const maskAction = (action: TimelapseAction): TimelapseAction => {
      if (!action.headers) return action;
      const headers: Record<string, string> = {};
      for (const name of Object.keys(action.headers)) headers[name] = SECRET_KEPT;
      return { ...action, headers };
    };
    const anySecret = [...(lights.preActions ?? []), ...(lights.postActions ?? [])].some(a => a.headers !== undefined);
    if (!anySecret) return settings;
    masked = {
      ...lights,
      preActions: lights.preActions?.map(maskAction),
      postActions: lights.postActions?.map(maskAction),
    };
  }
  return { ...settings, timelapse: { ...settings.timelapse!, lights: masked } };
}

/**
 * Put the real secrets back into a patch from a client, matching them up with
 * what is already stored. A masked value with nothing stored behind it is
 * dropped rather than saved as the mask — the alternative is sending
 * `••• unchanged •••` to Home Assistant as a bearer token.
 */
export function restoreSetupSecrets(patch: Partial<SetupSettings>, stored: SetupSettings): Partial<SetupSettings> {
  const lights = patch.timelapse?.lights;
  if (!lights || lights.mode === 'none') return patch;
  const old = stored.timelapse?.lights;

  let restored: TimelapseLights;
  if (lights.mode === 'haWebhook') {
    const previous = old?.mode === 'haWebhook' ? old : undefined;
    const keep = (incoming: string | undefined, stored: string | undefined) =>
      incoming === SECRET_KEPT ? stored : incoming;
    restored = {
      ...lights,
      startWebhookId: keep(lights.startWebhookId, previous?.startWebhookId) ?? '',
      doneWebhookId: keep(lights.doneWebhookId, previous?.doneWebhookId),
    };
  } else if (lights.mode === 'homeAssistant') {
    const oldToken = old?.mode === 'homeAssistant' ? old.token : undefined;
    restored = lights.token === SECRET_KEPT ? { ...lights, token: oldToken } : lights;
  } else {
    const unmask = (incoming: TimelapseAction, previous: TimelapseAction | undefined): TimelapseAction => {
      if (!incoming.headers) return incoming;
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== SECRET_KEPT) headers[name] = value;
        else if (previous?.headers?.[name] !== undefined) headers[name] = previous.headers[name];
      }
      return { ...incoming, headers: Object.keys(headers).length > 0 ? headers : undefined };
    };
    // Matched up by position: the admin page edits a list in place, so call n
    // of the patch is call n of what is stored.
    const oldHttp = old?.mode === 'http' ? old : undefined;
    restored = {
      ...lights,
      preActions: lights.preActions?.map((a, i) => unmask(a, oldHttp?.preActions?.[i])),
      postActions: lights.postActions?.map((a, i) => unmask(a, oldHttp?.postActions?.[i])),
    };
  }
  return { ...patch, timelapse: { ...patch.timelapse!, lights: restored } };
}

export const TIMELAPSE_DEFAULTS: TimelapseConfig = {
  enabled: false,
  dailyTimes: ['09:00', '13:00', '17:00'],
  captureWhileRobotsPresent: true,
  activeMode: 'keyframes',
  activeCrf: 30,
  activeWidth: 1920,
  activeRetentionDays: 60,
  frameRetentionDays: 0,
  lights: { mode: 'none' },
  settleSeconds: 5,
};

/** "HH:MM" on a 24-hour clock. */
export function isTimeOfDay(v: unknown): v is string {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function isTimelapseConfig(v: unknown): v is TimelapseConfig {
  const c = v as TimelapseConfig;
  return (
    typeof c === 'object' &&
    c !== null &&
    typeof c.enabled === 'boolean' &&
    Array.isArray(c.dailyTimes) &&
    c.dailyTimes.length <= 24 &&
    c.dailyTimes.every(isTimeOfDay) &&
    typeof c.captureWhileRobotsPresent === 'boolean' &&
    (c.activeMode === 'keyframes' || c.activeMode === 'everySecond') &&
    typeof c.activeCrf === 'number' &&
    Number.isInteger(c.activeCrf) &&
    c.activeCrf >= 14 &&
    c.activeCrf <= 40 &&
    typeof c.activeWidth === 'number' &&
    Number.isInteger(c.activeWidth) &&
    c.activeWidth >= 320 &&
    c.activeWidth <= 3840 &&
    typeof c.activeRetentionDays === 'number' &&
    Number.isInteger(c.activeRetentionDays) &&
    c.activeRetentionDays >= 1 &&
    c.activeRetentionDays <= 3650 &&
    typeof c.frameRetentionDays === 'number' &&
    Number.isInteger(c.frameRetentionDays) &&
    c.frameRetentionDays >= 0 &&
    c.frameRetentionDays <= 3650 &&
    isTimelapseLights(c.lights) &&
    typeof c.settleSeconds === 'number' &&
    c.settleSeconds >= 0 &&
    c.settleSeconds <= 120
  );
}

/**
 * URLs a match recording may be pulled from. Unlike `isPrivateHostUrl` this
 * accepts hostnames: the setting is admin-gated, and the only thing pFMS does
 * with it is open an outbound ffmpeg pull — nothing secret is sent to it.
 * Non-network schemes (file:, pipe:, concat:) are refused so a stream entry
 * can't be turned into a local file read.
 */
export function isStreamSourceUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (!['rtsp:', 'rtsps:', 'http:', 'https:', 'rtmp:', 'srt:', 'udp:'].includes(url.protocol)) return false;
  if (!url.hostname) return false;
  return value.length <= 512;
}

/** What this field wants teams to run. Advisory: it drives the robot check's
 *  verdict, it does not stop a robot from connecting. */
/** Which control system answered on a team's subnet. */
export type RobotController = 'roboRIO' | 'systemcore';

export type ControllerPolicy = 'none' | 'preferSystemCore' | 'blockRoboRIO' | 'blockSystemCore';

export interface SetupConfig {
  version: 1;
  steps: Partial<Record<SetupStepId, SetupStepProgress>>;
  settings: SetupSettings;
  /** Set once every step is done or skipped; cleared if a step re-opens. */
  completedAt?: number;
}

export type SetupCheckStatus = 'pass' | 'warn' | 'fail';

/** One observation about the host, with the command that would fix it. */
export interface SetupCheck {
  id: string;
  label: string;
  status: SetupCheckStatus;
  detail: string;
  /** Exact command or action that resolves a warn/fail, shown verbatim in the UI. */
  fix?: string;
}

export interface SetupStep {
  id: SetupStepId;
  label: string;
  blurb: string;
  status: SetupCheckStatus;
  checks: SetupCheck[];
}

/** Broadcast to clients watching the setup wizard. Purely observational. */
export interface SetupProbeState {
  type: 'setupProbeState';
  checkedAt: number;
  vlanInterface?: string;
  /** The field-control interface setting; unset means the trunk itself. */
  fieldControlInterface?: string;
  /** NICs that could carry the trunk, for the wizard's picker. */
  trunkCandidates?: string[];
  radioUrl: string;
  dryRun: boolean;
  steps: SetupStep[];
}

export function isSetupProbeState(msg: unknown): msg is SetupProbeState {
  return (msg as SetupProbeState)?.type === 'setupProbeState';
}

/** Client asks for an immediate re-probe, and registers as a live watcher so
 *  the server keeps re-probing while the setup page is open. */
export interface RequestSetupProbe {
  type: 'requestSetupProbe';
}

export function isRequestSetupProbe(msg: unknown): msg is RequestSetupProbe {
  return (msg as RequestSetupProbe)?.type === 'requestSetupProbe';
}

/** Setup wizard: install every missing host tool with apt. Carries no
 *  package list — the server works out what's missing (src/hostTools.ts). */
export interface InstallHostTools {
  type: 'installHostTools';
}

export function isInstallHostTools(msg: unknown): msg is InstallHostTools {
  return (msg as InstallHostTools)?.type === 'installHostTools';
}

/** Progress of a tool install, to the client that asked. */
export interface HostToolsInstallState {
  type: 'hostToolsInstallState';
  status: 'running' | 'done' | 'failed';
  /** The tail of apt's output. */
  log: string;
  error?: string;
}

export function isHostToolsInstallState(msg: unknown): msg is HostToolsInstallState {
  return (msg as HostToolsInstallState)?.type === 'hostToolsInstallState';
}

/** Setup wizard: install and enable the systemd service (src/systemdService.ts). */
export interface InstallSystemdService {
  type: 'installSystemdService';
}

export function isInstallSystemdService(msg: unknown): msg is InstallSystemdService {
  return (msg as InstallSystemdService)?.type === 'installSystemdService';
}

/** How the service install went, to the client that asked. */
export interface SystemdServiceInstallResult {
  type: 'systemdServiceInstallResult';
  ok: boolean;
  error?: string;
}

export function isSystemdServiceInstallResult(msg: unknown): msg is SystemdServiceInstallResult {
  return (msg as SystemdServiceInstallResult)?.type === 'systemdServiceInstallResult';
}

/** Current persisted wizard state, pushed on connect and after every change. */
export interface SetupConfigState {
  type: 'setupConfigState';
  config: SetupConfig;
  /** First step that is neither done nor skipped; null once setup is finished. */
  nextStep: SetupStepId | null;
}

export function isSetupConfigState(msg: unknown): msg is SetupConfigState {
  return (msg as SetupConfigState)?.type === 'setupConfigState';
}

/** Persist one or more wizard settings. These override their env equivalents. */
/** Settings to change. `null` clears a setting (back to its env/default):
 *  JSON has no `undefined`, so a cleared field would otherwise never arrive. */
export type SetupSettingsPatch = { [K in keyof SetupSettings]?: SetupSettings[K] | null };

export interface UpdateSetupSettings {
  type: 'updateSetupSettings';
  settings: SetupSettingsPatch;
}

/** A patch from the wire as the store takes it: `null` → `undefined` (clear). */
export function settingsPatchFromWire(patch: SetupSettingsPatch): Partial<SetupSettings> {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null ? undefined : v]));
}

/**
 * URLs the setup UI is allowed to point pFMS at.
 *
 * `radioUrl` becomes the address the radio manager POSTs station configs to —
 * and those payloads contain every team's plaintext WPA key. An attacker who
 * could set it to a host they control would be handed the field's
 * credentials, so the wizard only accepts private/loopback literals. Hostnames
 * are refused outright: DNS can point anywhere, and a field radio is always at
 * a fixed private address.
 *
 * Values supplied through the environment are NOT filtered by this — those
 * come from whoever runs the process, not from the network.
 */
export function isPrivateHostUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost') return true;

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = v4.slice(1).map(Number);
    if (v4.slice(1).some(part => Number(part) > 255)) return false;
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true; // link-local
    return false;
  }

  // IPv6 loopback, unique-local (fc00::/7), link-local (fe80::/10)
  if (host === '::1') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;

  return false;
}

/** Per-key validation. Unknown keys are rejected rather than merged blindly. */
const SETUP_SETTING_VALIDATORS: Record<keyof SetupSettings, (v: unknown) => boolean> = {
  vlanInterface: v => typeof v === 'string' && /^[a-zA-Z0-9._-]{1,32}$/.test(v),
  fieldControlInterface: v => typeof v === 'string' && /^[a-zA-Z0-9._-]{1,15}$/.test(v),
  radioUrl: v => typeof v === 'string' && isPrivateHostUrl(v),
  videoProxyTarget: v => typeof v === 'string' && isPrivateHostUrl(v),
  castVerified: v => typeof v === 'boolean',
  audioVerified: v => typeof v === 'boolean',
  deploymentMode: v => v === 'systemd' || v === 'docker',
  recordingStreams: v => Array.isArray(v) && v.length <= 8 && v.every(isRecordingStreamConfig),
  recordingRetentionDays: v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 365,
  practiceRetentionDays: v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 365,
  recordingMinFreeGb: v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10000,
  slackSnapshots: v => typeof v === 'boolean',
  outOfMatchControl: v => typeof v === 'boolean',
  holdRadioChanges: v => typeof v === 'boolean',
  holdRadioChangesForMatch: v => typeof v === 'boolean',
  robotWifiInterface: v => typeof v === 'string' && /^[a-zA-Z0-9._-]{0,15}$/.test(v),
  sixGhzWatchInterface: v => typeof v === 'string' && /^[a-zA-Z0-9._-]{0,15}$/.test(v),
  wifiCountry: v => typeof v === 'string' && /^[A-Z]{2}$/.test(v),
  releaseAfterMatch: v => typeof v === 'boolean',
  idleReleaseMinutes: v => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 240,
  hostTeams: v =>
    Array.isArray(v) && v.length <= 16 && v.every(t => typeof t === 'number' && Number.isInteger(t) && t > 0),
  controllerPolicy: v => v === 'none' || v === 'preferSystemCore' || v === 'blockRoboRIO' || v === 'blockSystemCore',
  publicUrl: v => typeof v === 'string' && /^https?:\/\/[^\s/]+$/.test(v),
  timelapse: isTimelapseConfig,
  autoUpdate: isAutoUpdatePolicy,
  // Any well-formed id: one whose file isn't loaded runs REBUILT and says so
  // on /admin, rather than refusing a setting that a missing file broke.
  game: v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(v),
  guestLeaseHours: v => typeof v === 'number' && v >= 0.5 && v <= 24 * 30,
  teamLoginRequired: v => typeof v === 'boolean',
};

/** The games the field can run, for /admin. Sent on connect and whenever a
 *  game file loads or the selection changes. */
export interface GameCatalogState {
  type: 'gameCatalog';
  games: GameCatalogEntry[];
  /** The `game` setting, even when that game isn't loadable. */
  selected?: string;
  /** Id of the game new matches run right now. */
  current: string;
  /** Where custom games and plugins are read from. */
  dir: string;
  /** Id of the game whose scoring elements are configured, or null when
   *  someone set them through the API. */
  elementsFrom: string | null;
}

export function isGameCatalogState(msg: unknown): msg is GameCatalogState {
  const m = msg as GameCatalogState;
  return m?.type === 'gameCatalog' && Array.isArray(m.games) && typeof m.current === 'string';
}

/** /admin: save a JSON game into the games directory. Never code. */
export interface GameUpload {
  type: 'gameUpload';
  json: string;
}

export function isGameUpload(msg: unknown): msg is GameUpload {
  const m = msg as GameUpload;
  return m?.type === 'gameUpload' && typeof m.json === 'string' && m.json.length <= 256 * 1024;
}

/** /admin: delete an uploaded JSON game file. */
export interface GameDelete {
  type: 'gameDelete';
  file: string;
}

export function isGameDelete(msg: unknown): msg is GameDelete {
  const m = msg as GameDelete;
  return m?.type === 'gameDelete' && typeof m.file === 'string';
}

/** /admin: re-read the games directory (after editing a file on disk). */
export interface GameReload {
  type: 'gameReload';
}

export function isGameReload(msg: unknown): msg is GameReload {
  return (msg as GameReload)?.type === 'gameReload';
}

/** How an upload, delete or reload went, to the client that asked. */
export interface GameActionResult {
  type: 'gameActionResult';
  action: 'upload' | 'delete' | 'reload';
  ok: boolean;
  errors?: string[];
}

export function isGameActionResult(msg: unknown): msg is GameActionResult {
  const m = msg as GameActionResult;
  return m?.type === 'gameActionResult' && typeof m.ok === 'boolean';
}

export function isUpdateSetupSettings(msg: unknown): msg is UpdateSetupSettings {
  const m = msg as UpdateSetupSettings;
  if (m?.type !== 'updateSetupSettings') return false;
  if (typeof m.settings !== 'object' || m.settings === null) return false;

  for (const [key, value] of Object.entries(m.settings)) {
    const validate = SETUP_SETTING_VALIDATORS[key as keyof SetupSettings];
    // Unknown key, or a value that fails its check — reject the whole message
    // rather than silently applying the parts that happen to be valid.
    if (!validate) return false;
    if (value !== undefined && value !== null && !validate(value)) return false;
  }

  return true;
}

// ── Problems (src/problems.ts) ──────────────────────────────────────

/** `critical`: the field can't do its job, or something will be lost.
 *  `warning`: one part doesn't work, and the rest of the field does. */
export type ProblemSeverity = 'critical' | 'warning';

/** Something pFMS can do, or a page that can, to fix a problem. */
export type ProblemAction =
  | { kind: 'installTools' }
  | { kind: 'installService' }
  | { kind: 'restart' }
  | { kind: 'open'; href: string; label: string };

/** Something wrong right now that a person can fix. */
export interface Problem {
  /** Stable while the problem lasts: what a page remembers as "seen". */
  id: string;
  severity: ProblemSeverity;
  /** One line that names no paths, addresses or interfaces: everyone on the
   *  field network may read it. */
  title: string;
  /** What is wrong and what it breaks. Only for who can fix it. */
  detail?: string;
  /** The rest of `detail` for admins: the error as it came, paths, addresses. */
  adminDetail?: string;
  /** What to do, in order. */
  steps?: string[];
  /** What happens without anyone doing anything: "pFMS tries again …". */
  note?: string;
  /** A shell command for the pFMS host, when that's the fix. */
  command?: string;
  actions?: ProblemAction[];
  /** Label of a button that has pFMS fix or settle it (`resolveProblem`). */
  resolve?: string;
  /** What a team should know about it. Shown on station pages. */
  teams?: string;
  /** Anyone at the field can fix it, so everyone on site gets all of it but
   *  `adminDetail`. */
  staff?: true;
  /** Epoch ms it started. */
  since: number;
}

/** What is wrong right now, for this client. Sent on connect and whenever it
 *  changes. An admin gets everything (and so does everyone on site while no
 *  passphrase is set); others get the `staff` ones, and the titles of those
 *  with something to tell teams. */
export interface ProblemsState {
  type: 'problemsState';
  problems: Problem[];
  /** How many more there are that only an admin gets to see. */
  others?: number;
  /** This client may fix them: the page opens the list by itself. */
  full: boolean;
  /** A match is set up, running or just over, or a robot may be enabled:
   *  nothing may cover the page. */
  hold: boolean;
}

export function isProblemsState(msg: unknown): msg is ProblemsState {
  const m = msg as ProblemsState;
  return m?.type === 'problemsState' && Array.isArray(m.problems);
}

/** Admin: press the button a problem offers (`Problem.resolve`). */
export interface ResolveProblem {
  type: 'resolveProblem';
  id: string;
}

export function isResolveProblem(msg: unknown): msg is ResolveProblem {
  const m = msg as ResolveProblem;
  return m?.type === 'resolveProblem' && typeof m.id === 'string' && m.id.length <= 200;
}

/** Mark a wizard step done, skipped, or re-opened. */
export interface MarkSetupStep {
  type: 'markSetupStep';
  step: SetupStepId;
  status: SetupStepProgress['status'];
}

export function isMarkSetupStep(msg: unknown): msg is MarkSetupStep {
  const m = msg as MarkSetupStep;
  return (
    m?.type === 'markSetupStep' &&
    (SetupStepOrder as readonly string[]).includes(m.step) &&
    ['pending', 'done', 'skipped'].includes(m.status)
  );
}

function isRadioChannel(channel: unknown): channel is RadioChannel {
  return [
    // TODO: DRY
    5, 13, 21, 29, 37, 45, 53, 61, 69, 77, 85, 93, 101, 109, 117, 125, 133, 141, 149, 157, 165, 173, 181, 189, 197, 205,
    213, 221, 229,
  ].includes(channel as number);
}

function isChannelBandwidth(bandwidth: unknown): bandwidth is `${number}MHz` {
  if (typeof bandwidth !== 'string') return false;
  return /^[1-9][0-9]*MHz$/.test(bandwidth);
}

function isStatus(status: unknown): status is Status {
  return ['BOOTING', 'CONFIGURING', 'ACTIVE', 'ERROR'].includes(status as string);
}

function arrayCompare<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Validate station statuses keyed by the radio's native names (red1-blue3). */
function isRawStationStatuses(
  stationStatuses: unknown,
): stationStatuses is Record<RadioStationName, StationDetails | null> {
  if (typeof stationStatuses !== 'object') return false;
  if (!stationStatuses) return false;

  if (!arrayCompare(Object.keys(stationStatuses).sort(), [...RadioStationNameList].sort())) return false;

  const statuses = stationStatuses as Record<string, StationDetails | null>;

  for (const stationId in statuses) {
    const station = statuses[stationId];
    if (station === null) continue;
    if (!isStationDetails(station)) {
      return false;
    }
  }

  return true;
}

function isSyslogIpAddress(syslogIpAddress: unknown): syslogIpAddress is string {
  if (typeof syslogIpAddress !== 'string') return false;
  return isIpAddress(syslogIpAddress);
}

function isIpAddress(ipAddress: string): ipAddress is string {
  if (typeof ipAddress !== 'string') return false;
  return /^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/.test(ipAddress);
}

function isVersion(version: unknown): version is string {
  if (typeof version !== 'string') return false;
  return true;
}

/** Radio update with station statuses keyed by our internal slot names (slot1-slot6). */
export interface RadioUpdate {
  channel: number;
  channelBandwidth: `${number}MHz`;
  redVlans: VLAN;
  blueVlans: VLAN;
  status: Status;
  stationStatuses: Record<StationName, StationDetails | null>;
  syslogIpAddress: string;
  version: string;
}

/** Raw radio response — station statuses keyed by the radio's native names (red1-blue3).
 *  Used for validation before translation to internal slot names. */
export interface RawRadioUpdate {
  channel: number;
  channelBandwidth: `${number}MHz`;
  redVlans: VLAN;
  blueVlans: VLAN;
  status: Status;
  stationStatuses: Record<RadioStationName, StationDetails | null>;
  syslogIpAddress: string;
  version: string;
}

export interface StatusEntry {
  timestamp: number;
  radioUpdate?: RadioUpdate;
}

export type SmallChannels =
  | 1
  | 9
  | 17
  | 25
  | 33
  | 41
  | 49
  | 57
  | 65
  | 73
  | 81
  | 89
  | 97
  | 105
  | 113
  | 121
  | 129
  | 137
  | 145
  | 153
  | 161
  | 169
  | 177
  | 185
  | 193
  | 201
  | 209
  | 217
  | 225
  | 233;

export type AllChannels = RadioChannel | SmallChannels;

export type ScanResults = LoadingScanResults | ReadyScanResults;

export interface LoadingScanResults {
  progressDots: number; // Number of dots received so far
}

export interface ReadyScanResults {
  channels: ChannelScanDetails[];
  additionalStatistics: AdditionalChannelStatistic[];
}

export type ChannelScanDetails = {
  channel: AllChannels; // Channel number
  channelFrequency: number; // Channel frequency in MHz
  bss: number; // Number of BSS
  minRssi: number; // Minimum RSSI
  maxRssi: number; // Maximum RSSI
  nf: number; // Noise Floor. Run-time average NF_dBr
  channelLoad: number; // Channel Load
  spectralLoad: number; // Spectral Load
  secondaryChannel: number; // Secondary Channel
  spatialReuseBss: number; // Spatial Reuse BSS
  spatialReuseLoad: number; // Spatial Reuse Load
  channelAvailability: number; // Channel Availability
  channelEfficiency: number; // Channel Efficiency
  nearBss: number; // Near BSS
  mediumBss: number; // Medium BSS
  farBss: number; // Far BSS
  effectiveBss: number; // Effective BSS
  grade: number; // Grade
  rank: number; // Rank
  unused: string[]; // "Unused" field
  radar: number; // Radar detection
};

export type AdditionalChannelStatistic = {
  index: number; // Index of the statistic
  channel: AllChannels; // Channel number
  nbss: number; // Number of BSS
  ssid: string; // SSID
  bssid: string; // BSSID
  rssi: number; // RSSI
  phyMode: number; // PHY Mode
};

export function isLoadingScanResults(results: ScanResults): results is LoadingScanResults {
  return 'progressDots' in results;
}

export function isReadyScanResults(results: ScanResults): results is ReadyScanResults {
  return !('progressDots' in results);
}

export function isStationUpdate(update: unknown): update is StationUpdate {
  if (typeof update !== 'object') return false;
  if (!update) return false;

  const { type, station, ssid, wpaKey } = update as StationUpdate;

  if (type !== 'station') return false;
  if (!StationNameRegex.test(station)) return false;
  if (typeof ssid !== 'string') return false;
  if (typeof wpaKey !== 'string') return false;

  return true;
}

/** Put a robot on a station (or, with an empty SSID, release it). The server
 *  decides whether that happens now, once robots are disabled, or once a match
 *  is over / staff apply it — see RadioManager.configure. */
export type StationUpdate = {
  type: 'station';
  station: StationName;
  ssid: string;
  wpaKey: string;
  internetAccess?: boolean;
};

/** Withdraw a request that is still waiting (held) for a station. */
export type CancelStationChange = {
  type: 'cancelStationChange';
  station: StationName;
};

export function isCancelStationChange(msg: unknown): msg is CancelStationChange {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CancelStationChange;
  return m.type === 'cancelStationChange' && typeof m.station === 'string' && StationNameRegex.test(m.station);
}

/** A team takes its robot out of the line for a full field (its enable that
 *  is waiting for a free station). Touches nothing else on the list. */
export type LeaveWifiLine = {
  type: 'leaveWifiLine';
  ssid: string;
};

export function isLeaveWifiLine(msg: unknown): msg is LeaveWifiLine {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as LeaveWifiLine;
  return m.type === 'leaveWifiLine' && typeof m.ssid === 'string' && m.ssid.length > 0 && m.ssid.length <= 64;
}

export type InternetToggle = {
  type: 'internetToggle';
  station: StationName;
  enabled: boolean;
};

export function isInternetToggle(msg: unknown): msg is InternetToggle {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;

  const { type, station, enabled } = msg as InternetToggle;

  if (type !== 'internetToggle') return false;
  if (!StationNameRegex.test(station)) return false;
  if (typeof enabled !== 'boolean') return false;

  return true;
}

// ── Admin / Match Engine Types ──────────────────────────────────────

export type Mode = 'teleOp' | 'test' | 'auto';

/** A robot's mode as its status reports it. `util` is the 2027 DS's third
 *  mode (SystemCore), where NI has `test`. */
export type RobotMode = Mode | 'util';

export type MatchPhase =
  | 'idle'
  | 'created'
  | 'countdown'
  | 'auto'
  | 'autoPause'
  | 'paused'
  | 'teleop'
  | 'endgame'
  | 'postMatch';

export type AutoWinnerMode = 'red' | 'blue' | 'scores' | 'pause';

/** What kind of thing the field is running.
 *  - `official` — a REBUILT match on official timing. The only format whose
 *    durations are fixed and non-negotiable.
 *  - `challenge` — a field event ("speed challenge", obstacle course): robots
 *    are enabled for a host-chosen window with no auto, no shifts and no
 *    endgame. Laps and penalties are tallied by hand. */
export type MatchFormat = 'official' | 'challenge';

/** How a challenge run is timed.
 *  - `window` — the clock counts down from the configured duration and the
 *    buzzer ends it. "How many laps in X seconds."
 *  - `stopwatch` — the clock counts up and staff press Finish; the duration
 *    is a cap, and running it out is a DNF.
 *  - `relay` — a stopwatch run where each alliance's robots go one at a
 *    time, in match-slot order, and the clock stops when the last one is
 *    home. How the baton passes is `relayHandoff`. */
export type ChallengeTiming = 'window' | 'stopwatch' | 'relay';

/** Who moves a relay on to its next robot.
 *  - `manual` — nobody: every robot is enabled at once and the drivers
 *    police their own hand-offs. A plain timer, ended by Finish.
 *  - `staff` — a line ref presses Next when the runner crosses the line; the
 *    FMS disables the runner and enables the next robot.
 *  - `ds` — the running robot's own Driver Station disables itself and the
 *    FMS takes that as the hand-off. Legacy NI DS only: the 2027 DS never
 *    reports "enabled", so its disable is never seen as a transition. The
 *    line-ref button stays as a backup. */
export type RelayHandoff = 'manual' | 'staff' | 'ds';

/** A relay counts up like a stopwatch; only `window` counts down. */
export function isCountUpTiming(timing: ChallengeTiming | undefined): boolean {
  return timing === 'stopwatch' || timing === 'relay';
}

/** True when the FMS, not the drivers, decides which relay robot runs. */
export function isFmsHandoff(
  config: Pick<MatchConfig, 'challengeTiming' | 'relayHandoff'> | null | undefined,
): boolean {
  return config?.challengeTiming === 'relay' && (config.relayHandoff ?? 'staff') !== 'manual';
}

/** Bounds on a challenge window. Long enough to be a real run, short enough
 *  that a forgotten stopwatch run doesn't hold the field all afternoon. */
export const CHALLENGE_MIN_DURATION = 10;
export const CHALLENGE_MAX_DURATION = 300;
export const CHALLENGE_DEFAULT_DURATION = 60;

/** What one penalty costs when nobody has said otherwise: a lap in window
 *  timing, five seconds on the clock in stopwatch timing. Both are settable
 *  per run — see `challengePenaltyLaps` / `challengePenaltySeconds`. */
export const CHALLENGE_PENALTY_LAPS = 1;
export const CHALLENGE_PENALTY_SECONDS = 5;

/** Bounds on the penalty cost. Zero is deliberately allowed: staff may want to
 *  count fouls without them changing the result. */
export const CHALLENGE_MAX_PENALTY_LAPS = 10;
export const CHALLENGE_MAX_PENALTY_SECONDS = 60;

/** The cost of one penalty, in each timing's own unit. */
export type ChallengePenalties = {
  penaltyLaps: number;
  penaltySeconds: number;
};

/** Resolve the penalty costs in force, from a config or a recorded run.
 *  Anything absent or nonsensical falls back to the default, so a record
 *  written before these were settable still scores the way it did then. */
export function challengePenalties(source: Partial<ChallengePenalties> | undefined): ChallengePenalties {
  const clamp = (value: number | undefined, fallback: number, max: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value!))) : fallback;
  return {
    penaltyLaps: clamp(source?.penaltyLaps, CHALLENGE_PENALTY_LAPS, CHALLENGE_MAX_PENALTY_LAPS),
    penaltySeconds: clamp(source?.penaltySeconds, CHALLENGE_PENALTY_SECONDS, CHALLENGE_MAX_PENALTY_SECONDS),
  };
}

export type MatchConfig = {
  autoDuration: number;
  teleopDuration: number;
  endgameDuration: number;
  pauseDuration: number;
  skipAuto?: boolean;
  autoWinner?: AutoWinnerMode;
  /** Absent means `official` — every match that predates the challenge format. */
  format?: MatchFormat;
  /** Only meaningful when `format` is `challenge`. Absent means `window`. */
  challengeTiming?: ChallengeTiming;
  /** Only meaningful when `challengeTiming` is `relay`. Absent means `staff`. */
  relayHandoff?: RelayHandoff;
  /** What one penalty costs a window run, in laps. Absent means the default. */
  challengePenaltyLaps?: number;
  /** What one penalty costs a stopwatch run, in seconds. Absent means the default. */
  challengePenaltySeconds?: number;
  /** The game this match runs, snapshotted when it was set up so a game
   *  switched on /admin mid-match can't change the rules under it. The
   *  server fills it in; whatever a client sends is ignored. Absent on
   *  matches from before game layers, which were all REBUILT (`gameOf`). */
  game?: GameDefinition;
};

/** True for anything that isn't a regulation match. Centralised so the
 *  display code never has to spell out the default-is-official rule. */
export function isChallengeConfig(config: Pick<MatchConfig, 'format'> | undefined): boolean {
  return config?.format === 'challenge';
}

/** One alliance's challenge run, as tallied by field staff. */
export type ChallengeTally = {
  laps: number;
  penalties: number;
  /** Seconds into the run when staff pressed Finish (stopwatch and relay
   *  timing). Absent means still running, or — once the run is over — a DNF. */
  finishedAt?: number;
  /** Relay only: seconds into the run at each completed leg, in running
   *  order. Leg i was run by match slot `${alliance}${i + 1}`. The last
   *  split of a finished relay equals `finishedAt`. */
  splits?: number[];
};

/** What an alliance's run is worth, for ranking and display. Window runs
 *  score in laps (higher is better); stopwatch runs score in seconds (lower
 *  is better), and an unfinished one has no time at all. */
export function challengeScore(
  tally: ChallengeTally | undefined,
  timing: ChallengeTiming | undefined,
  /** The costs in force for this run — its own recorded ones for a finished
   *  run, the live config for one still going. */
  costs?: Partial<ChallengePenalties>,
): { laps: number; seconds: number | null } {
  const { penaltyLaps, penaltySeconds } = challengePenalties(costs);
  const laps = (tally?.laps ?? 0) - (tally?.penalties ?? 0) * penaltyLaps;
  if (!isCountUpTiming(timing)) return { laps, seconds: null };
  if (tally?.finishedAt === undefined) return { laps, seconds: null };
  return { laps, seconds: tally.finishedAt + (tally.penalties ?? 0) * penaltySeconds };
}

/** A position within a match: alliance + slot number. Semantically distinct from StationName
 *  (which identifies a physical radio slot). A physical station "slot6" could be mapped to
 *  match slot "red1" if the team joined the red alliance. */
export type MatchSlot = `${Alliance}${StationNumber}`;

export type DisabledBy = 'ds' | 'self' | 'admin' | 'relay' | 'estop';

/** Who e-stopped one robot: its Driver Station's own E-Stop, the team's page
 *  (station page or match window), or field staff (`/match` or `/admin`). */
export type EStopSource = 'ds' | 'team' | 'staff';

export type StationControlState = {
  /** The robot on this station. Unjoined: the team on the radio's active
   *  config. Joined: the team that pressed Join (held Wi-Fi changes count),
   *  kept while joined and frozen for the match. */
  teamNumber: number | null;
  /** The same robot's Wi-Fi name (SSID, e.g. "1967-Elsa"), resolved with
   *  `teamNumber`. Tells apart two robots of one team. */
  robot?: string | null;
  enabled: boolean;
  /** E-stopped: this robot's own e-stop, or the field E-Stop (see
   *  `MatchState.fieldEStop`). Either way the field cuts its Driver Station's
   *  control of the robot until staff clear it. */
  eStop: boolean;
  /** Who latched this robot's own e-stop. Absent when it has none — a station
   *  that is e-stopped only by the field E-Stop has no `eStopBy`. */
  eStopBy?: EStopSource;
  /** A-Stop: robot stopped for the remainder of the autonomous period, auto-released at teleop */
  aStop: boolean;
  mode: Mode;
  joined: boolean;
  ready: boolean;
  /** Which alliance this station joined for the match (null = not joined) */
  alliance: Alliance | null;
  /** Assigned match slot during an active match (null when idle) */
  matchSlot: MatchSlot | null;
  /** True when the DS is attached to the FMS (UDP status heartbeats flowing
   *  within the last 5 s). Ready is gated on this — a DS that isn't
   *  heartbeating won't obey match control, so letting it ready up would
   *  start a match against a dead link — and a ready station that loses it
   *  during setup is un-readied. Staff can override per station. */
  dsAttached?: boolean;
  /** Who latched the current disable, when it wasn't ordinary phase control:
   *  the team's DS (Enter key), the team's own station console, field
   *  staff, the relay moving on to the next robot, or the robot coming out
   *  of an e-stop mid-match. Teams may re-enable themselves after a 'ds',
   *  'self' or 'estop' disable (stationSelfUndisable); an 'admin' disable
   *  only clears from the admin console, and a 'relay' disable never clears —
   *  that robot's leg is over. Phase changes (the horn, teleop, a resume)
   *  never lift an 'estop' disable: someone has to press Enable. Null when
   *  enabled or when disabled by phase control. */
  disabledBy: DisabledBy | null;
  /** Set when the field's control-system policy forbids this robot: why it
   *  cannot be enabled. The field holds it disabled in and out of matches. */
  blockedReason?: string;
  /** Set while this station is NOT joined and the field is holding its robot
   *  disabled out of a match for a reason other than a policy block — today
   *  that is staff setting "Freeplay outside matches" to Held. The DS shows
   *  "Admin disabled" in its game data. Joining a match clears it: in a match
   *  the robot enables normally. */
  heldReason?: string;
  /** Out of a match, someone pressed Stop on the team's page: the field cuts
   *  the Driver Station's control traffic to the robot (it disables within
   *  ~100 ms; the DS drops to disabled when it loses the robot) until the
   *  team lets it drive again. Joining a match clears it. */
  teamStopped?: boolean;
  /** E-stopped out of a match, and its Driver Station hasn't been seen to stop
   *  yet. Its control traffic is cut until it does, and the e-stop can't be
   *  cleared. */
  stopWaiting?: boolean;
  /** E-stopped, and well after the stop this robot, or its Driver Station, still
   *  says it's enabled: it may still be running. Only a robot reporting to the
   *  field can set this, so its absence doesn't mean the robot stopped. */
  enabledThroughStop?: boolean;
  /** Epoch ms when this team took this station — when its SSID became the
   *  station's active radio config. Unlike the DS/radio heartbeats this is a
   *  connect *time*, so it survives a robot dropping and coming back, which
   *  makes it the stable sort key for "who has been on the field longest".
   *  Undefined for an empty slot, or for a config restored from a file
   *  written before pFMS tracked this. */
  connectedAt?: number;
  /** Epoch ms the field last enabled this station (match start, resume, or an
   *  admin/self re-enable). Stays set after the robot is disabled again, so
   *  it reads as "last drove at". Undefined if never enabled. */
  lastEnabledAt?: number;
};

/** How a match ended. `stopped` is a match staff cancelled (Cancel Match);
 *  `estop` one the field E-Stop ended; `abandoned` one every team left. */
export type MatchEndReason = 'normal' | 'stopped' | 'estop' | 'abandoned';

/** Non-team field staff who ready up digitally alongside the driver stations
 *  before a match starts. A fixed, easily-edited set — add a role here and it
 *  flows through the engine, the /staff pages, and the host ready panel. */
export type StaffRole = 'headRef' | 'scorekeeper' | 'safety';
export const StaffRoleList: StaffRole[] = ['headRef', 'scorekeeper', 'safety'];
export function isStaffRole(v: unknown): v is StaffRole {
  return typeof v === 'string' && (StaffRoleList as string[]).includes(v);
}
/** Human labels for staff roles (shown in the host panel and staff pages). */
export const StaffRoleLabels: Record<StaffRole, string> = {
  headRef: 'Head Referee',
  scorekeeper: 'Scorekeeper',
  safety: 'Safety Monitor',
};

export type StaffRoleState = {
  /** This role has readied up for the current match. */
  ready: boolean;
  /** The match starter has marked this role not required for this match. */
  ignored: boolean;
  /** Someone is currently on this role's page (recent heartbeat). */
  connected: boolean;
};

export type DSConnectionInfo = {
  ip: string;
  /** Server timestamp (Date.now()) of the last packet received from this DS */
  lastSeen: number;
  /** Driver Station generation: legacy NI DS (roboRIO) or the 2027 FIRST
   *  Driver Station (SystemCore), learned from its FMS handshake. */
  protocol?: 'legacy' | 'ds2027';
  /** UDP port match control packets are sent to (1121 for the legacy DS; the
   *  2027 DS names its own, changing on every reconnect) */
  udpPort?: number;
};

/** Broadcast state for active drive sessions (DS → station DNAT mappings). */
export interface DriveSessionState {
  type: 'driveSessionState';
  /** Active drive sessions: station → accepted DS IP and last activity. */
  sessions: Partial<
    Record<
      StationName,
      {
        dsIp: string;
        /** Epoch ms of the last FMS message from this DS. */
        lastActivity: number;
        /** Seconds until this session is considered stale and cleared. */
        timeoutRemaining: number;
      }
    >
  >;
  /** Blocked (duplicate) DS IPs per station. */
  blockedDs: Partial<Record<StationName, string[]>>;
  /** DS IPs per station that may not drive its robot: only its team's
   *  logged-in laptops reach it, and these aren't. */
  notLoggedInDs: Partial<Record<StationName, string[]>>;
}

export function isDriveSessionState(msg: unknown): msg is DriveSessionState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as DriveSessionState).type === 'driveSessionState';
}

export type MatchState = {
  type: 'matchState';
  phase: MatchPhase;
  /** Unique id for this match, assigned when the match starts (countdown).
   *  Links external systems (video recording, score review) to the match. */
  matchId?: string;
  /** Share token for this match's public summary/video page (see
   *  publicMatchApi). Minted with matchId; the scoreboard shows it as a QR
   *  code after the match. */
  shareToken?: string;
  /** Sequential match counter (since server start) for display purposes. */
  matchNumber?: number;
  /** Current sub-period of the game (`config.game`): REBUILT's are
   *  auto/transition/shift1-4/endgame. Frozen at its pre-pause value while
   *  paused. Read by the ball counter — don't rename. */
  subPeriod?: string | null;
  /** Whose goal is currently INACTIVE by the game's rules (null = both
   *  active). Frozen at its pre-pause value while paused. */
  inactiveGoalAlliance?: Alliance | null;
  remainingTime: number;
  totalMatchTime: number;
  config: MatchConfig;
  stationStates: Partial<Record<StationName, StationControlState>>;
  /** Map of station → DS connection info for stations with a connected Driver Station */
  connectedStations: Partial<Record<StationName, DSConnectionInfo>>;
  endReason?: MatchEndReason;
  /** Present while the field E-Stop is latched: every robot on the field is
   *  stopped — in a match or not — until staff clear it. Separate from any
   *  match: ending, clearing or creating a match leaves it latched, and no
   *  match can start while it is. `since` is epoch ms on the server clock. */
  fieldEStop?: { since: number };
  /** Maps physical station names to their assigned alliance match slots during a match */
  portToSlot?: Partial<Record<StationName, MatchSlot>>;
  /** Which alliance won the auto period (set after auto ends, null before or if not determined) */
  autoWinnerAlliance?: Alliance | null;
  /** True when in autoPause waiting for manual auto-winner selection ('pause' mode) */
  awaitingAutoWinner?: boolean;
  /** When phase is 'paused', the phase the match was in before pausing (A-Stop is only meaningful for a pause taken during auto) */
  pausedFrom?: MatchPhase;
  /** Epoch ms when a pending resume re-enables robots, while a paused match is
   *  counting down. Undefined when paused and holding. Robots stay disabled
   *  for the whole countdown; pausing again cancels it. */
  resumeAt?: number;
  /** Present for a few seconds after a start countdown is cancelled, while
   *  starting again is refused. `until` is epoch ms on the server clock;
   *  `cancelledBy` is the station whose team backed out, or null when the
   *  match page cancelled it (start button let go, or Abort Countdown). */
  restartCooldown?: { until: number; cancelledBy: StationName | null };
  /** Epoch ms (server clock) when this set-up match cancels itself because
   *  no team has joined it. Present only in `created` with nobody joined. */
  setupExpiresAt?: number;
  /** True once the host has opened the ready check. Until then, no station or
   *  staff role may ready up. Reset whenever the roster changes. */
  readyRequested: boolean;
  /** Per-role readiness for non-team field staff. */
  staffStates: Record<StaffRole, StaffRoleState>;
  /** Live lap/penalty tally, present only while the field is set up for or
   *  running a challenge. Both alliances are always present, even when only
   *  one is on the field — the host page decides what to show. */
  challenge?: Record<Alliance, ChallengeTally>;
  /** Seconds since the robots went live for this run, pauses excluded, or
   *  undefined before the horn. Stamped at the countdown→run transition
   *  rather than derived from `totalMatchTime − 3`, which carried a tick of
   *  jitter. The source of truth for challenge finish times and splits. */
  runElapsed?: number;
};

export function isMatchState(msg: unknown): msg is MatchState {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as MatchState).type === 'matchState';
}

// ── Station-driven match messages ────────────────────────────────────

/** Join a station to a specific alliance (decoupled from physical port). */
export type StationJoinAlliance = { type: 'stationJoinAlliance'; station: StationName; alliance: Alliance };
export function isStationJoinAlliance(msg: unknown): msg is StationJoinAlliance {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationJoinAlliance;
  return (
    m.type === 'stationJoinAlliance' &&
    StationNameRegex.test(m.station) &&
    (m.alliance === 'red' || m.alliance === 'blue')
  );
}

export type StationLeave = { type: 'stationLeave'; station: StationName };
export function isStationLeave(msg: unknown): msg is StationLeave {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationLeave;
  return m.type === 'stationLeave' && StationNameRegex.test(m.station);
}

export type StationReady = { type: 'stationReady'; station: StationName; ready: boolean };
export function isStationReady(msg: unknown): msg is StationReady {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationReady;
  return m.type === 'stationReady' && StationNameRegex.test(m.station) && typeof m.ready === 'boolean';
}

export type StationStartMatch = { type: 'stationStartMatch' };
export function isStationStartMatch(msg: unknown): msg is StationStartMatch {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StationStartMatch).type === 'stationStartMatch';
}

export type StationPauseMatch = { type: 'stationPauseMatch' };
export function isStationPauseMatch(msg: unknown): msg is StationPauseMatch {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StationPauseMatch).type === 'stationPauseMatch';
}

export type StationResumeMatch = { type: 'stationResumeMatch' };
export function isStationResumeMatch(msg: unknown): msg is StationResumeMatch {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StationResumeMatch).type === 'stationResumeMatch';
}

export type UpdateMatchConfig = { type: 'updateMatchConfig'; config: MatchConfig };
export function isUpdateMatchConfig(msg: unknown): msg is UpdateMatchConfig {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as UpdateMatchConfig;
  if (m.type !== 'updateMatchConfig') return false;
  if (!m.config || typeof m.config !== 'object') return false;
  if (typeof m.config.autoDuration !== 'number') return false;
  if (typeof m.config.teleopDuration !== 'number') return false;
  if (typeof m.config.endgameDuration !== 'number') return false;
  if (typeof m.config.pauseDuration !== 'number') return false;
  if (m.config.skipAuto !== undefined && typeof m.config.skipAuto !== 'boolean') return false;
  if (m.config.autoWinner !== undefined && !['red', 'blue', 'scores', 'pause'].includes(m.config.autoWinner))
    return false;
  if (m.config.format !== undefined && !['official', 'challenge'].includes(m.config.format)) return false;
  if (m.config.challengeTiming !== undefined && !['window', 'stopwatch', 'relay'].includes(m.config.challengeTiming))
    return false;
  if (m.config.relayHandoff !== undefined && !['manual', 'staff', 'ds'].includes(m.config.relayHandoff)) return false;
  if (m.config.challengePenaltyLaps !== undefined && !Number.isFinite(m.config.challengePenaltyLaps)) return false;
  if (m.config.challengePenaltySeconds !== undefined && !Number.isFinite(m.config.challengePenaltySeconds))
    return false;
  return true;
}

// ── Admin match messages ─────────────────────────────────────────────

/** Cancel Match: end a running or paused match early. Only the robots in
 *  the match are disabled; free-driving robots are untouched. */
export type AdminStopMatch = { type: 'adminStopMatch' };

export function isAdminStopMatch(msg: unknown): msg is AdminStopMatch {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AdminStopMatch).type === 'adminStopMatch';
}

/** Field reset: empty every station on the radio and drop any waiting
 *  Wi-Fi requests. Admin-gated; refused during an active match. */
export type AdminClearAllStations = { type: 'adminClearAllStations' };

export function isAdminClearAllStations(msg: unknown): msg is AdminClearAllStations {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AdminClearAllStations).type === 'adminClearAllStations';
}

/** Field reset: restart the backend the way `systemctl reload` does
 *  (network rules kept). Admin-gated; refused during an active match. */
export type AdminRestart = { type: 'adminRestart' };

export function isAdminRestart(msg: unknown): msg is AdminRestart {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AdminRestart).type === 'adminRestart';
}

// ── Software update (admin) ─────────────────────────────────────────

/** Where this pFMS's updates come from, its newest available build, and
 *  what the updater is doing. Sent to every page on connect and on change;
 *  the admin page shows it (src/updateManager.ts). */
export interface SelfUpdateStatus {
  type: 'selfUpdate';
  /** `binary`: updates itself. `checkout`: a git checkout, updated with
   *  update.sh. `unsupported`: a binary for a platform with no builds. */
  install: 'binary' | 'checkout' | 'unsupported';
  current: { version: string; builtAt?: string };
  /** Restarts come back on their own (systemd), or the binary hands over to
   *  its successor itself. */
  supervised: boolean;
  latest: { tag: string; version: string; publishedAt: string; notes: string; url: string } | null;
  /** This build failed here before; automatic updates skip it. */
  latestSkipped: boolean;
  checkedAt?: string;
  checkError?: string;
  activity:
    | { stage: 'idle' }
    | { stage: 'checking' | 'verifying' | 'testing' | 'installing' | 'restarting' }
    | { stage: 'downloading'; received: number; total: number };
  /** Why the last install attempt stopped (signature, checksum, …). */
  lastError?: { at: string; message: string };
  lastUpdate?: { from: string; to: string; at: string };
  reverted?: { from: string; to: string; at: string; reason: string };
  /** When an automatic update would next be considered, if one is due. */
  autoNote?: string;
}

export function isSelfUpdateStatus(msg: unknown): msg is SelfUpdateStatus {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SelfUpdateStatus).type === 'selfUpdate';
}

/** Admin: look for a new build now. */
export type SelfUpdateCheck = { type: 'selfUpdateCheck' };
export function isSelfUpdateCheck(msg: unknown): msg is SelfUpdateCheck {
  return typeof msg === 'object' && !!msg && (msg as SelfUpdateCheck).type === 'selfUpdateCheck';
}

/** Admin: install the newest build and restart into it. Refused while the
 *  field is in use. */
export type SelfUpdateApply = { type: 'selfUpdateApply' };
export function isSelfUpdateApply(msg: unknown): msg is SelfUpdateApply {
  return typeof msg === 'object' && !!msg && (msg as SelfUpdateApply).type === 'selfUpdateApply';
}

/** Field E-Stop: latch a stop on every robot on the field, in a match or
 *  not, until staff clear it (adminClearFieldEStop). Ends a running match. */
export type AdminGlobalEStop = { type: 'adminGlobalEStop' };

export function isAdminGlobalEStop(msg: unknown): msg is AdminGlobalEStop {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AdminGlobalEStop).type === 'adminGlobalEStop';
}

/** Release the field E-Stop latch. Robots e-stopped on their own stay
 *  stopped; those are cleared per station (adminClearEStop). */
export type AdminClearFieldEStop = { type: 'adminClearFieldEStop' };

export function isAdminClearFieldEStop(msg: unknown): msg is AdminClearFieldEStop {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AdminClearFieldEStop).type === 'adminClearFieldEStop';
}

export type AdminStationEStop = { type: 'adminStationEStop'; station: StationName };

export function isAdminStationEStop(msg: unknown): msg is AdminStationEStop {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  const m = msg as AdminStationEStop;
  if (m.type !== 'adminStationEStop') return false;
  if (!StationNameRegex.test(m.station)) return false;
  return true;
}

export type AdminStationDisable = { type: 'adminStationDisable'; station: StationName };

export function isAdminStationDisable(msg: unknown): msg is AdminStationDisable {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  const m = msg as AdminStationDisable;
  if (m.type !== 'adminStationDisable') return false;
  if (!StationNameRegex.test(m.station)) return false;
  return true;
}

/** Re-enable a station a team stopped mid-match (DS/console disable, or after
 *  an e-stop was cleared). Admin form of stationSelfUndisable — also overrides
 *  an admin disable. */
export type AdminStationEnable = { type: 'adminStationEnable'; station: StationName };

export function isAdminStationEnable(msg: unknown): msg is AdminStationEnable {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  const m = msg as AdminStationEnable;
  if (m.type !== 'adminStationEnable') return false;
  if (!StationNameRegex.test(m.station)) return false;
  return true;
}

/** Clear one station's own e-stop, or with no station every e-stop on the
 *  field — the field E-Stop latch included. */
export type AdminClearEStop = { type: 'adminClearEStop'; station?: StationName };

export function isAdminClearEStop(msg: unknown): msg is AdminClearEStop {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  const m = msg as AdminClearEStop;
  if (m.type !== 'adminClearEStop') return false;
  if (m.station !== undefined && !StationNameRegex.test(m.station)) return false;
  return true;
}

// ── Match Controller messages (from /match page) ────────────────────

export type MatchCreate = { type: 'matchCreate' };
export function isMatchCreate(msg: unknown): msg is MatchCreate {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MatchCreate).type === 'matchCreate';
}

export type MatchCancel = { type: 'matchCancel' };
export function isMatchCancel(msg: unknown): msg is MatchCancel {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MatchCancel).type === 'matchCancel';
}

/** The match page's switch: hold teams' Wi-Fi requests while a match is set
 *  up or just over (setting `holdRadioChangesForMatch`). */
export type MatchHoldWifi = { type: 'matchHoldWifi'; hold: boolean };
export function isMatchHoldWifi(msg: unknown): msg is MatchHoldWifi {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchHoldWifi;
  return m.type === 'matchHoldWifi' && typeof m.hold === 'boolean';
}

export type MatchAbortCountdown = { type: 'matchAbortCountdown' };
export function isMatchAbortCountdown(msg: unknown): msg is MatchAbortCountdown {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MatchAbortCountdown).type === 'matchAbortCountdown';
}

export type MatchSwapStation = { type: 'matchSwapStation'; station: StationName };
export function isMatchSwapStation(msg: unknown): msg is MatchSwapStation {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchSwapStation;
  return m.type === 'matchSwapStation' && StationNameRegex.test(m.station);
}

export type MatchKickStation = { type: 'matchKickStation'; station: StationName };
export function isMatchKickStation(msg: unknown): msg is MatchKickStation {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchKickStation;
  return m.type === 'matchKickStation' && StationNameRegex.test(m.station);
}

/** Match control page: mark a station ready even though the field is not
 *  hearing from its Driver Station. Escape hatch for a wrong dsAttached. */
export type MatchForceStationReady = { type: 'matchForceStationReady'; station: StationName };
export function isMatchForceStationReady(msg: unknown): msg is MatchForceStationReady {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchForceStationReady;
  return m.type === 'matchForceStationReady' && StationNameRegex.test(m.station);
}

export type MatchSetAutoWinner = { type: 'matchSetAutoWinner'; winner: Alliance };
export function isMatchSetAutoWinner(msg: unknown): msg is MatchSetAutoWinner {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchSetAutoWinner;
  return m.type === 'matchSetAutoWinner' && (m.winner === 'red' || m.winner === 'blue');
}

/** Staff adjust an alliance's challenge tally: laps completed, penalties
 *  taken. Deltas, not totals — two people may be tapping at once, and a
 *  delta can't clobber the other's count. */
export type MatchChallengeAdjust = {
  type: 'matchChallengeAdjust';
  alliance: Alliance;
  laps?: number;
  penalties?: number;
};
export function isMatchChallengeAdjust(msg: unknown): msg is MatchChallengeAdjust {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchChallengeAdjust;
  if (m.type !== 'matchChallengeAdjust') return false;
  if (m.alliance !== 'red' && m.alliance !== 'blue') return false;
  if (m.laps !== undefined && !Number.isFinite(m.laps)) return false;
  if (m.penalties !== undefined && !Number.isFinite(m.penalties)) return false;
  return true;
}

/** Staff stop the clock for one alliance in a stopwatch challenge. */
export type MatchChallengeFinish = { type: 'matchChallengeFinish'; alliance: Alliance };
export function isMatchChallengeFinish(msg: unknown): msg is MatchChallengeFinish {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchChallengeFinish;
  return m.type === 'matchChallengeFinish' && (m.alliance === 'red' || m.alliance === 'blue');
}

/** A line ref marks one alliance's running robot home: the FMS disables it
 *  and enables the next robot, or stops the clock if it was the last. */
export type MatchRelayAdvance = { type: 'matchRelayAdvance'; alliance: Alliance };
export function isMatchRelayAdvance(msg: unknown): msg is MatchRelayAdvance {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchRelayAdvance;
  return m.type === 'matchRelayAdvance' && (m.alliance === 'red' || m.alliance === 'blue');
}

/** Host opens or retracts the ready check (from the /match page). */
export type MatchRequestReady = { type: 'matchRequestReady'; requested: boolean };
export function isMatchRequestReady(msg: unknown): msg is MatchRequestReady {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchRequestReady;
  return m.type === 'matchRequestReady' && typeof m.requested === 'boolean';
}

/** Host marks a staff role required / not required for this match. */
export type MatchStaffIgnore = { type: 'matchStaffIgnore'; role: StaffRole; ignored: boolean };
export function isMatchStaffIgnore(msg: unknown): msg is MatchStaffIgnore {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchStaffIgnore;
  return m.type === 'matchStaffIgnore' && isStaffRole(m.role) && typeof m.ignored === 'boolean';
}

// ── Staff-driven match messages (from /staff pages) ──────────────────

/** A staff role readies / un-readies. */
export type StaffReady = { type: 'staffReady'; role: StaffRole; ready: boolean };
export function isStaffReady(msg: unknown): msg is StaffReady {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StaffReady;
  return m.type === 'staffReady' && isStaffRole(m.role) && typeof m.ready === 'boolean';
}

/** Presence heartbeat from an open staff page (drives the role's connected flag). */
export type StaffHeartbeat = { type: 'staffHeartbeat'; role: StaffRole };
export function isStaffHeartbeat(msg: unknown): msg is StaffHeartbeat {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StaffHeartbeat;
  return m.type === 'staffHeartbeat' && isStaffRole(m.role);
}

// ── Station self-service during match ────────────────────────────────

export type StationSelfDisable = { type: 'stationSelfDisable'; station: StationName };
export function isStationSelfDisable(msg: unknown): msg is StationSelfDisable {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationSelfDisable;
  return m.type === 'stationSelfDisable' && StationNameRegex.test(m.station);
}

export type StationSelfEStop = { type: 'stationSelfEStop'; station: StationName };
export function isStationSelfEStop(msg: unknown): msg is StationSelfEStop {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationSelfEStop;
  return m.type === 'stationSelfEStop' && StationNameRegex.test(m.station);
}

export type StationSelfAStop = { type: 'stationSelfAStop'; station: StationName };
export function isStationSelfAStop(msg: unknown): msg is StationSelfAStop {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationSelfAStop;
  return m.type === 'stationSelfAStop' && StationNameRegex.test(m.station);
}

/** Out of a match: stop this robot from the team's page (`stop: true`), or
 *  let it drive again. In a match the console's Disable/E-Stop apply. */
export type StationTeamStop = { type: 'stationTeamStop'; station: StationName; stop: boolean };
export function isStationTeamStop(msg: unknown): msg is StationTeamStop {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationTeamStop;
  return m.type === 'stationTeamStop' && StationNameRegex.test(m.station) && typeof m.stop === 'boolean';
}

/** A team page clears a set-up match nobody has joined, so the Wi-Fi
 *  request it was holding goes through (as when the match's own 10-minute
 *  clock runs out). The server refuses if anyone has joined. `team` is for
 *  the log line. */
export type StationClearEmptyMatch = { type: 'stationClearEmptyMatch'; team?: number };
export function isStationClearEmptyMatch(msg: unknown): msg is StationClearEmptyMatch {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationClearEmptyMatch;
  return m.type === 'stationClearEmptyMatch' && (m.team === undefined || Number.isInteger(m.team));
}

/** Team-side recovery from an accidental mid-match disable (DS Enter key or
 *  the console Disable button). Refused while e-stopped, a-stopped, admin-
 *  disabled, or outside the auto/teleop/endgame phases. */
export type StationSelfUndisable = { type: 'stationSelfUndisable'; station: StationName };
export function isStationSelfUndisable(msg: unknown): msg is StationSelfUndisable {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationSelfUndisable;
  return m.type === 'stationSelfUndisable' && StationNameRegex.test(m.station);
}

/** Cancel a pre-armed A-Stop (only honored during match setup). */
export type StationClearAStop = { type: 'stationClearAStop'; station: StationName };
export function isStationClearAStop(msg: unknown): msg is StationClearAStop {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationClearAStop;
  return m.type === 'stationClearAStop' && StationNameRegex.test(m.station);
}

export type MatchClear = { type: 'matchClear' };
export function isMatchClear(msg: unknown): msg is MatchClear {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MatchClear).type === 'matchClear';
}

// ── Robot Telemetry ─────────────────────────────────────────────────

export interface TelemetryUpdate {
  type: 'telemetry';
  station: StationName;
  timestamp: number;
  /** Robot battery voltage in volts. Omitted when the robot isn't connected to
   *  its Driver Station (the DS reports a 0xFFFF sentinel, which would otherwise
   *  decode to ~256V) — consumers render a "no reading" placeholder instead. */
  batteryVoltage?: number;
  /** Lowest batteryVoltage observed since this station's previous broadcast.
   *  Telemetry is throttled per-station (latest wins), so brief voltage sags
   *  between broadcasts would otherwise be invisible — this carries the
   *  coalescing window's envelope so battery charts can still show them.
   *  Omitted when it equals batteryVoltage. */
  batteryVoltageMin?: number;
  /** Highest batteryVoltage observed since the previous broadcast. Omitted
   *  when it equals batteryVoltage. */
  batteryVoltageMax?: number;
  /** Mean of every batteryVoltage reading since the previous broadcast.
   *  Omitted when this one reading is all there was. */
  batteryVoltageAvg?: number;
  /** Trip time the Driver Station reports (ms). Only while the DS is under
   *  FMS control — it reports to the field only then. */
  rttMs?: number;
  lostPackets?: number;
  /** Round trip field → robot → field for the DS's control packets, timed by
   *  pFMS from the packets crossing it (ms, median over ~2 s). The robot's
   *  Wi-Fi leg only, not the laptop's; works out of a match too. */
  robotLinkRttMs?: number;
  /** Percent of the DS's control packets the robot did not answer within 1 s,
   *  over ~5 s. */
  robotLinkLossPct?: number;
  canUtil?: number;
  dsCpuPercent?: number;
  brownout?: boolean;
  dsStatus?: {
    eStop: boolean;
    aStop: boolean;
    robotComms: boolean;
    radioPing: boolean;
    rioPing: boolean;
    enabled: boolean;
    mode: RobotMode;
  };
}

export function isTelemetryUpdate(msg: unknown): msg is TelemetryUpdate {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as TelemetryUpdate).type === 'telemetry';
}

// ── Robot Dropouts ──────────────────────────────────────────────────

/** A short stretch (0.5–10 s) when the robot and its Driver Station stopped
 *  hearing each other (src/robotDropouts.ts). */
export interface RobotDropout {
  /** 'robot': the DS kept sending and the robot answered nothing.
   *  'laptop': the DS itself sent nothing. */
  kind: 'robot' | 'laptop';
  /** 'brownout' when a reply just before or after had the brownout bit or a
   *  battery below 7 V. Only ever set for 'robot' dropouts. */
  cause: 'brownout' | 'unknown';
  startedAt: number;
  endedAt: number;
  durationMs: number;
  /** Control packets the robot left unanswered ('robot' only). */
  unanswered?: number;
  /** Lowest battery reading in the replies around the dropout. */
  minBatteryVoltage?: number;
}

export interface StationDropouts {
  team: number;
  /** When this visit's history starts. */
  since: number;
  /** Oldest first. */
  dropouts: RobotDropout[];
  /** Brownout episodes this visit, dropout or not. */
  brownouts: { count: number; minVoltage?: number; lastAt?: number };
}

/** Per-station dropout and brownout history for the current visit. Only
 *  stations with something to report are present. */
export interface RobotDropoutsState {
  type: 'robotDropouts';
  stations: Partial<Record<StationName, StationDropouts>>;
}

export function isRobotDropoutsState(msg: unknown): msg is RobotDropoutsState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RobotDropoutsState).type === 'robotDropouts';
}

// ── Robot E-Stops ───────────────────────────────────────────────────

/** Who e-stopped a robot, as far as the field could see. */
export type RobotEStopOrigin =
  /** A laptop whose packet with the e-stop bit reached this robot. */
  | {
      kind: 'ds';
      laptop: string;
      hostname?: string;
      /** The station whose robot this laptop drives, if any. */
      drives?: StationName;
      drivesRobot?: string;
      /** It drives this very robot, rather than another of the team's. */
      drivesThis: boolean;
    }
  /** The bit crossed the field, but the sender's address wasn't known. */
  | { kind: 'ds-unknown' }
  /** No e-stop bit crossed the field: a DS reached the robot another way. */
  | { kind: 'unseen' }
  /** The robot was already e-stopped when pFMS first heard it. */
  | { kind: 'already' };

/** A robot e-stopped in the roboRIO itself. Only a reboot clears that. */
export interface RobotEStop {
  team: number;
  since: number;
  origin: RobotEStopOrigin;
}

export interface RobotEStopsState {
  type: 'robotEStops';
  stations: Partial<Record<StationName, RobotEStop>>;
}

export function isRobotEStopsState(msg: unknown): msg is RobotEStopsState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RobotEStopsState).type === 'robotEStops';
}

// ── Station Setup Checks ────────────────────────────────────────────

/** Verdict for one setup check. `waiting`: not asked for yet (Ready before
 *  the ready check opens). `unknown`: pFMS can't see it right now. */
export type SetupCheckLevel = 'ok' | 'partial' | 'bad' | 'waiting' | 'unknown';

/** The checks a robot has to turn green before a match, roughly in the order
 *  a team gets through them. Having a column at all means the robot's Wi-Fi
 *  is configured on a field station. */
export const StationSetupCheckList = ['ds', 'radio', 'robotComms', 'joysticks', 'battery', 'ready'] as const;
export type StationSetupCheck = (typeof StationSetupCheckList)[number];

export interface StationSetupChecks {
  station: StationName;
  team: number;
  /** Alliance the station joined (null = not in a match) */
  alliance: Alliance | null;
  /** The DS is talking to the FMS: ok = status heartbeats (FMS mode),
   *  partial = connected but not sending status, bad = not seen. */
  ds: SetupCheckLevel;
  /** The robot radio is linked to the field radio. */
  radio: SetupCheckLevel;
  /** The DS has robot comms. */
  robotComms: SetupCheckLevel;
  /** The DS has at least one joystick. */
  joysticks: SetupCheckLevel;
  /** Joysticks the DS is sending, when seen. */
  joystickCount?: number;
  /** Battery charge: ok, partial (getting low) or bad — see
   *  SETUP_CHECK_BATTERY_VOLTS. */
  battery: SetupCheckLevel;
  batteryVoltage?: number;
  /** The team has pressed Ready. */
  ready: SetupCheckLevel;
}

/** Battery bands for the setup check: green at or above `ok`, yellow down to
 *  `low`, red below it. `hysteresis` is the dead band around each line: to
 *  change level a reading has to cross the line by half of it, so a battery
 *  resting right on a line doesn't flap between colours. */
export const SETUP_CHECK_BATTERY_VOLTS = { ok: 12.2, low: 11.8, hysteresis: 0.1 } as const;

/** Setup checks for every station with a robot configured. Derived verdicts
 *  only — safe for the public scoreboard socket. */
export interface StationChecksState {
  type: 'stationChecks';
  stations: Partial<Record<StationName, StationSetupChecks>>;
}

export function isStationChecksState(msg: unknown): msg is StationChecksState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StationChecksState).type === 'stationChecks';
}

// ── Network Stats ───────────────────────────────────────────────────

export interface StationNetworkStats {
  rxPackets: number; // packets from robot VLAN (FORWARD in)
  rxBytes: number;
  txPackets: number; // packets to robot VLAN (FORWARD out)
  txBytes: number;
}

export interface NetworkStats {
  type: 'networkStats';
  stations: Partial<Record<StationName, StationNetworkStats>>;
  /** Kernel neighbor (ARP) table occupancy — a full table silently drops
   *  packets to any host without an entry (2026-09-13 scrimmage). */
  neighborTable?: NeighborTableStats;
}

export interface NeighborTableStats {
  /** IPv4 entries currently in the table (all states). */
  entries: number;
  /** Hard ceiling (`net.ipv4.neigh.default.gc_thresh3`); new entries fail above it. */
  limit: number;
  /** Entries per interface, largest first. The device scanner accounts for
   *  ~250 per configured team slot; a slot far above that has a chatty network. */
  byInterface: Record<string, number>;
  /** Times the kernel reported "neighbor table overflow" since pFMS started. */
  overflows: number;
}

export function isNetworkStats(msg: unknown): msg is NetworkStats {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as NetworkStats).type === 'networkStats';
}

// ── Subnet Scan ─────────────────────────────────────────────────────

export interface DiscoveredHost {
  ip: string;
  alive: boolean;
  firstSeen: number;
  lastSeen: number;
  /** Start of the current consecutive-alive streak (reset when host goes down) */
  onlineSince: number;
  /** How this host was discovered: 'fping' (team subnet scan) or 'conntrack' (guest network flow) */
  source?: 'fping' | 'conntrack';
  /** What it offered when last asked (team-subnet devices only). */
  services?: HostService[];
}

/** Something on a team-subnet device a person can open from the Network page. */
export type HostService =
  /** A web page on `port`, named for what serves it ("Limelight", "roboRIO"). */
  | { kind: 'web'; port: number; label: string }
  /** A robot-code (CameraServer) MJPEG stream. */
  | { kind: 'camera'; port: number }
  | { kind: 'ssh' };

export interface StationSubnetScan {
  team: number;
  subnet: string;
  hosts: DiscoveredHost[];
  lastScanTime: number;
}

export interface SubnetScanResults {
  type: 'subnetScan';
  stations: Partial<Record<StationName, StationSubnetScan>>;
}

export function isSubnetScanResults(msg: unknown): msg is SubnetScanResults {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as SubnetScanResults).type === 'subnetScan';
}

// ── Guest Host Names ────────────────────────────────────────────────

/** Resolved display names for guest-network hosts (DS laptops etc.), keyed by IP. */
export interface HostnamesState {
  type: 'hostnames';
  hostnames: Record<string, string>;
}

export function isHostnamesState(msg: unknown): msg is HostnamesState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as HostnamesState).type === 'hostnames';
}

// ── Driver Station guard ─────────────────────────────────────────────

/** The Driver Station a client appears to be. An address match is certain; a
 *  hostname match is a hint the client can dismiss (src/wsAccess.ts). */
export interface DsClientMatch {
  station: StationName;
  by: 'ip' | 'hostname';
}

/** Sent to one client: whether the server takes it for a Driver Station. */
export interface DsClientState {
  type: 'dsClientState';
  station: StationName | null;
  by?: DsClientMatch['by'];
}

export function isDsClientState(msg: unknown): msg is DsClientState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as DsClientState).type === 'dsClientState';
}

/** "This isn't a Driver Station": clears a hostname match, for this socket. */
export interface DsClientDismiss {
  type: 'dsClientDismiss';
}

export function isDsClientDismiss(msg: unknown): msg is DsClientDismiss {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as DsClientDismiss).type === 'dsClientDismiss';
}

// ── App Log Messages ────────────────────────────────────────────────

export type LogLevel = 'info' | 'warn' | 'error';

export interface AppLogMessage {
  type: 'appLog';
  timestamp: number;
  level: LogLevel;
  message: string;
}

export function isAppLogMessage(msg: unknown): msg is AppLogMessage {
  if (typeof msg !== 'object') return false;
  if (!msg) return false;
  return (msg as AppLogMessage).type === 'appLog';
}

// ── Route Preferences / Drive ───────────────────────────────────────

/** Sent from client to server to set or clear a routing preference */
export type RoutePreferenceMsg = {
  type: 'routePreference';
  /** Which station to route to, or null to clear the preference */
  station: StationName | null;
};

export function isRoutePreferenceMsg(msg: unknown): msg is RoutePreferenceMsg {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RoutePreferenceMsg;
  if (m.type !== 'routePreference') return false;
  if (m.station !== null && !StationNameRegex.test(m.station)) return false;
  return true;
}

/**
 * Sent from client to server to start or stop driving a station's robot.
 * Unlike routePreference (which only sets the forward ip rule), this sets up
 * both the forward path (ip rule) AND the reverse path (DNAT) so the DS can
 * communicate bidirectionally with the robot.
 */
export type DriveAction = {
  type: 'drive';
  /** Which station to drive, or null to stop driving */
  station: StationName | null;
};

export function isDriveAction(msg: unknown): msg is DriveAction {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DriveAction;
  if (m.type !== 'drive') return false;
  if (m.station !== null && !StationNameRegex.test(m.station)) return false;
  return true;
}

/** Sent from server to client with their routing preference state */
export type RoutePreferenceState = {
  type: 'routePreferenceState';
  /** The IP address of the connected client */
  yourIp: string;
  /** The currently active routing preference, or null if none */
  preference: StationName | null;
  /**
   * Teams that are assigned to more than one station simultaneously.
   * Keys are team numbers (as strings), values are the stations they appear on.
   * Only teams with 2+ stations are included.
   */
  conflictingTeams: Record<string, StationName[]>;
  /** Stations whose robots this device can't reach: only their teams'
   *  logged-in laptops can, and it isn't one. */
  shutOut: StationName[];
};

export function isRoutePreferenceState(msg: unknown): msg is RoutePreferenceState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RoutePreferenceState).type === 'routePreferenceState';
}

// ── Pending Commit Types ────────────────────────────────────────────

/** Why Wi-Fi changes are waiting rather than applied: a match is running,
 *  or one is set up or just over and the match hold is on, an admin
 *  switched the hold on, or
 *  other changes are already waiting for staff to apply and a new one
 *  joins that batch instead of reconfiguring the radio on its own. 'full'
 *  is the one wait that clears by itself: an enable with no free station,
 *  in line until a robot leaves (see idleReleaseMinutes). */
export type RadioHoldReason = 'match' | 'admin' | 'pending' | 'full';

/** Who asked for a robot to leave: its team, the end of a match (every
 *  robot on the field is queued to leave unless it plays on), or pFMS making
 *  room for a waiting team after the robot was off the Wi-Fi too long. */
export type PendingReleaseReason = 'team' | 'postMatch' | 'idle';

/** A change waiting to reach the radio, server side (carries the key). Not
 *  keyed by station: a robot is named by its SSID, and an enable's station
 *  is only a preference until the list is applied. */
export type PendingChange =
  | { id: string; kind: 'enable'; ssid: string; wpaKey: string; internetAccess?: boolean; station: StationName }
  | { id: string; kind: 'release'; ssid: string; reason: PendingReleaseReason };

export function isPendingChange(v: unknown): v is PendingChange {
  if (typeof v !== 'object' || !v) return false;
  const c = v as PendingChange;
  if (typeof c.id !== 'string' || typeof c.ssid !== 'string' || !c.ssid) return false;
  if (c.kind === 'enable') {
    return typeof c.wpaKey === 'string' && (StationNameList as readonly string[]).includes(c.station);
  }
  if (c.kind === 'release') return c.reason === 'team' || c.reason === 'postMatch' || c.reason === 'idle';
  return false;
}

/** A waiting change as clients see it — never the key. `station` is where
 *  an enable will land (null: the field is full, it keeps waiting) or where
 *  the robot a release names is right now. */
export type PendingChangeView =
  | {
      id: string;
      kind: 'enable';
      ssid: string;
      station: StationName | null;
      internetAccess?: boolean;
      secured: boolean;
    }
  | { id: string; kind: 'release'; ssid: string; station: StationName | null; reason: PendingReleaseReason };

/** What a Wi-Fi request came to. `waiting` and `applied` show through the
 *  broadcast state; `kept` (a release waiting for the robot was withdrawn)
 *  and `noop` are the quiet outcomes the asking client is told about. */
export type ConfigureResult = { result: 'applied' | 'waiting' | 'kept' | 'noop'; reason?: RadioHoldReason };

/** Sent from server to client when pending commit state changes */
export type PendingCommitState = {
  type: 'pendingCommitState';
  /** Anything at all is waiting to reach the radio (held or deferred). */
  pending: boolean;
  /** The waiting changes, in the order they were asked for. Absent when
   *  nothing waits. */
  changes?: PendingChangeView[];
  /** `changes` summarised per station against the active config: what each
   *  affected station will hold once staff apply. null = it empties. Absent
   *  when nothing waits. Carries no WPA key. */
  stagedChanges?: Record<string, StagedStationChange | null>;
  /** Why the waiting changes are waiting. Absent when nothing waits. */
  hold?: RadioHoldReason;
  /** True when applied changes are waiting for every robot to be disabled
   *  (or a running match to end) before the radio is reconfigured. */
  deferred?: boolean;
  /** What that deferred reconfigure will change: stations whose applied
   *  config the radio does not have yet. null = the station will be cleared. */
  deferredChanges?: Record<string, StagedStationChange | null>;
  /** Robots pFMS took off the field in the last hour to make room for a
   *  waiting team, newest first, so the released team's page can say why.
   *  Absent when there are none. */
  idleReleases?: IdleRelease[];
};

/** A robot pFMS released because it was off the Wi-Fi while a team waited. */
export type IdleRelease = {
  ssid: string;
  /** Epoch ms of the release. */
  at: number;
  /** How long it had been off the field Wi-Fi, ms. */
  offlineMs: number;
  /** The robot that was waiting for the slot. */
  forSsid: string;
};

export type StagedStationChange = {
  ssid: string;
  internetAccess?: boolean;
  /** A WPA key is staged with it (the key itself never leaves the server). */
  secured: boolean;
};

export function isPendingCommitState(msg: unknown): msg is PendingCommitState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as PendingCommitState).type === 'pendingCommitState';
}

/** Staff withdraw one waiting Wi-Fi change from the pending panel. */
export type CancelPendingChange = { type: 'cancelPendingChange'; id: string };

export function isCancelPendingChange(msg: unknown): msg is CancelPendingChange {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CancelPendingChange;
  return m.type === 'cancelPendingChange' && typeof m.id === 'string';
}

// ── Last Linked Types ───────────────────────────────────────────────

/** Sent from server to client with per-station last-linked timestamps. */
export type LastLinkedState = {
  type: 'lastLinkedState';
  /** Map of station → server timestamp (Date.now()) when a robot was last linked. */
  timestamps: Partial<Record<StationName, number>>;
};

export function isLastLinkedState(msg: unknown): msg is LastLinkedState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as LastLinkedState).type === 'lastLinkedState';
}

/** Staff "Apply now": apply every held change regardless of the hold. The
 *  radio still waits for enabled robots to be disabled. */
export type ApplyConfigMsg = {
  type: 'applyConfig';
};

export function isApplyConfig(msg: unknown): msg is ApplyConfigMsg {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ApplyConfigMsg).type === 'applyConfig';
}

// ── Server-Side Saved Team Configs ──────────────────────────────────

/** A saved team WiFi configuration stored server-side (includes plaintext key). */
export interface SavedTeamConfig {
  ssid: string;
  wpaKey: string;
  /** SHA-256(ssid + wpaKey) — salted with team+robot name so clients can verify without the real key */
  wpaKeyHash: string;
  internetAccess?: boolean;
  createdAt: number;
  lastUsedAt: number;
  /** Put on the field by itself when the robot scan hears it and its
   *  passphrase checks out. Absent = on; the team can turn it off per robot. */
  autoConnect?: boolean;
}

/** Client-facing saved team config — wpaKey stripped so passphrases stay server-side. */
export type SavedTeamClientConfig = Omit<SavedTeamConfig, 'wpaKey'>;

/** Broadcast from server to clients with saved team configs (keys stripped). */
export interface SavedTeamsState {
  type: 'savedTeamsState';
  teams: SavedTeamClientConfig[];
}

export function isSavedTeamsState(msg: unknown): msg is SavedTeamsState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SavedTeamsState).type === 'savedTeamsState';
}

/** Client request to remove a saved team config. */
export type RemoveSavedTeam = { type: 'removeSavedTeam'; ssid: string };
export function isRemoveSavedTeam(msg: unknown): msg is RemoveSavedTeam {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RemoveSavedTeam;
  return m.type === 'removeSavedTeam' && typeof m.ssid === 'string';
}

/** Client request to save a team config without assigning it to a station. */
export type SaveSavedTeam = { type: 'saveSavedTeam'; ssid: string; wpaKey: string };
export function isSaveSavedTeam(msg: unknown): msg is SaveSavedTeam {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SaveSavedTeam;
  return m.type === 'saveSavedTeam' && typeof m.ssid === 'string' && typeof m.wpaKey === 'string';
}

/** Client request to enable a previously-saved robot by SSID (server looks up the key). */
export type EnableSavedRobot = {
  type: 'enableSavedRobot';
  ssid: string;
  station: StationName;
};
export function isEnableSavedRobot(msg: unknown): msg is EnableSavedRobot {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as EnableSavedRobot;
  return (
    m.type === 'enableSavedRobot' &&
    typeof m.ssid === 'string' &&
    typeof m.station === 'string' &&
    StationNameRegex.test(m.station)
  );
}

/** Client request: a saved robot connects by itself when heard, or not. */
export type SetRobotAutoConnect = { type: 'setRobotAutoConnect'; ssid: string; autoConnect: boolean };
export function isSetRobotAutoConnect(msg: unknown): msg is SetRobotAutoConnect {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SetRobotAutoConnect;
  return m.type === 'setRobotAutoConnect' && typeof m.ssid === 'string' && typeof m.autoConnect === 'boolean';
}

// ── Robot Wi-Fi Scan ────────────────────────────────────────────────

/** Whether a passphrase — the field's for a stalled connection, or the
 *  saved one for a robot heard before it is enabled — opened the robot's
 *  2.4 GHz network.
 *  `wrongKey` is only about the 2.4 GHz network: a team that gave it a
 *  different passphrase from the field's 6 GHz one sees this even though the
 *  field would connect. */
export interface RobotWifiKeyCheck {
  result: 'checking' | 'ok' | 'wrongKey' | 'unreachable' | 'open';
  at: number;
  /** The SSID whose passphrase was tried: what the field is set up to join,
   *  or the saved robot's. */
  fieldSsid: string;
  /** The saved passphrase didn't open the robot; this one, found among the
   *  team's other passphrases, did — and pFMS saved it. */
  recovered?: boolean;
  /** `unreachable`: when it is tried again (server epoch ms) */
  retryAt?: number;
}

/** A robot radio's 2.4 GHz network, heard by pFMS. */
export interface RobotWifiBroadcast {
  /** As broadcast, e.g. `FRC-1234-Comp`. */
  ssid: string;
  team: number;
  /** The name without `FRC-` — what the team saves and the field joins on
   *  6 GHz, e.g. `1234-Comp`. */
  robotSsid: string;
  /** dBm, strongest access point carrying the name. */
  signal: number;
  frequency: number;
  lastSeen: number;
  /** Against the team's saved robots. `caseOnly` means it differs from a
   *  saved robot only in capitalization — the field will never connect. */
  match: { kind: 'exact' | 'caseOnly'; savedSsid: string } | { kind: 'unknown' };
  /** The saved robot's passphrase, tried on this network once it is heard
   *  (and again whenever the saved passphrase changes). */
  keyCheck?: RobotWifiKeyCheck;
  /** The saved passphrase didn't open it (or it isn't saved under this
   *  name), so the team's other passphrases are being tried; `exhausted`
   *  once none of them worked. */
  keySearch?: 'searching' | 'exhausted';
}

/** A team trying to connect whose robot has not joined the field for a
 *  while, with the team's robot network on the air. The field's passphrase
 *  is tried against that network — automatically when the names match, on
 *  the team's "Test connection" otherwise. */
export interface RobotWifiStall {
  station: StationName;
  team: number;
  /** The SSID the field is set up to join (the station's active config) */
  fieldSsid: string;
  /** Epoch ms (server clock) it has been trying since */
  since: number;
  /** The team's robot network heard. `otherName`: same team, but not the
   *  name the field is set up for, capitals aside. */
  broadcast: { ssid: string; robotSsid: string; signal: number; match: 'exact' | 'caseOnly' | 'otherName' };
  /** The field's passphrase, tried against that network */
  keyCheck?: RobotWifiKeyCheck;
}

/** Server → clients: what the robot Wi-Fi scan hears. */
export interface RobotWifiScanState {
  type: 'robotWifiScan';
  status: 'off' | 'starting' | 'running' | 'error';
  iface?: string;
  error?: string;
  /** Something keeps it from hearing robots although the card runs (no
   *  2.4 GHz radio) */
  problem?: string;
  lastScanAt?: number;
  /** Wireless interfaces on the host, for the admin picker. */
  interfaces: string[];
  broadcasts: RobotWifiBroadcast[];
  /** Connections that are taking too long, with the robot on the air */
  stalls: RobotWifiStall[];
  /** Saved robots a team asked to enable with a passphrase not checked yet:
   *  the field switches to one once the check on the robot passes. */
  awaiting?: string[];
  /** Robots that connected by themselves, gathered for one field Wi-Fi
   *  reconfiguration: it starts at `at` (server epoch ms) — later while
   *  `waitingFor` robots are still being checked, so they join the same one. */
  upcoming?: { at: number; robots: string[]; waitingFor: string[] };
  /** What the scan and auto-connect did lately, newest first, for the CSA
   *  page (src/robotWifiActivity.ts). */
  activity?: RobotWifiActivity[];
}

/** One thing the robot Wi-Fi scan or auto-connect did: a robot heard, a
 *  passphrase checked or found, a robot put on the field, a retry. */
export interface RobotWifiActivity {
  /** Server epoch ms */
  at: number;
  /** The robot it is about: the name broadcast minus `FRC-`, or a saved name */
  robot: string;
  text: string;
  /** `good`: it worked; `bad`: it didn't, and may need a person */
  tone: 'info' | 'good' | 'bad';
}

export function isRobotWifiScanState(msg: unknown): msg is RobotWifiScanState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RobotWifiScanState).type === 'robotWifiScan';
}

/** Client → server: "Test connection" — try the field's passphrase for a
 *  stalled station against its robot's network (rate-limited). */
export interface RobotWifiTest {
  type: 'robotWifiTest';
  station: StationName;
}

export function isRobotWifiTest(msg: unknown): msg is RobotWifiTest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RobotWifiTest;
  return m.type === 'robotWifiTest' && typeof m.station === 'string' && StationNameRegex.test(m.station);
}

// ── 6 GHz watch ─────────────────────────────────────────────────────

/** An access point heard on 6 GHz.
 *  - `field`: the field AP, serving this name for a station (presumed: the
 *    one on the field's channel).
 *  - `competing`: another AP with a name the field is serving — the robot
 *    may join it instead of the field.
 *  - `teamAp`: an AP with a team's saved robot name while the field isn't
 *    serving it — most likely the team's own, left on.
 *  - `other`: anything else (admin page only). */
export interface SixGhzNetwork {
  /** Empty for a hidden network */
  ssid: string;
  bssid: string;
  frequency: number;
  signal: number;
  lastSeen: number;
  kind: 'field' | 'competing' | 'teamAp' | 'other';
}

/** A team's network name on the air from an AP that isn't the field. */
export interface SixGhzClash {
  ssid: string;
  team: number;
  /** `competing`: the field is serving this name too (on `station`), so the
   *  robot may join either. `teamAp`: the field isn't serving it (yet). */
  kind: 'competing' | 'teamAp';
  station?: StationName;
  /** The access points that aren't the field, strongest first */
  others: { bssid: string; frequency: number; signal: number }[];
}

/** Server → clients: what the 6 GHz watch hears. */
export interface SixGhzWatchState {
  type: 'sixGhzWatch';
  status: 'off' | 'starting' | 'running' | 'error';
  iface?: string;
  error?: string;
  /** Something keeps it from hearing 6 GHz although it runs (no channels) */
  problem?: string;
  country?: string;
  /** 6 GHz channels the card may scan */
  channels: number;
  lastScanAt?: number;
  /** The field AP's channel and width, as it reports them */
  field?: { channel: number; bandwidthMHz: number };
  /** Everything heard on 6 GHz: clashes first, then the field, then others */
  networks: SixGhzNetwork[];
  clashes: SixGhzClash[];
}

export function isSixGhzWatchState(msg: unknown): msg is SixGhzWatchState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SixGhzWatchState).type === 'sixGhzWatch';
}

// ── Wireless cards (admin) ──────────────────────────────────────────

/** How a network is secured, as far as joining it goes. */
export type WifiSecurity = 'WPA-PSK' | 'SAE' | 'open';

/** A Wi-Fi band, in GHz. */
export type WifiBand = '2.4' | '5' | '6';

/** A wireless card on the pFMS host, and what it is doing. */
export interface WifiCardInfo {
  iface: string;
  mac?: string;
  /** Kernel driver, e.g. iwlwifi */
  driver?: string;
  /** Kernel operstate: up, down, dormant, … */
  operstate?: string;
  /** Addresses on the card other than link-local ones */
  addresses: string[];
  /** pfms: pFMS runs it for the jobs in `jobs`. test: pFMS is running a
   *  test join on it. host: something else on the host uses it. blocked:
   *  rfkill. free: nothing does. */
  use: 'pfms' | 'test' | 'host' | 'blocked' | 'free';
  /** What pFMS runs on it — one card can do both */
  jobs: WifiCardJobName[];
  /** The bands it has, once pFMS has run it (unknown before) */
  bands?: WifiBand[];
  /** One line on what the card is doing, or why it can't be used */
  detail: string;
  /** Staff can have pFMS test-join a network on it */
  canTestJoin: boolean;
  /** It may be picked for the robot Wi-Fi scan */
  canRobotScan: boolean;
  /** It may be picked for the 6 GHz watch */
  canSixGhzWatch: boolean;
}

/** What pFMS can run on a wireless card. */
export type WifiCardJobName = 'robotScan' | 'sixGhzWatch';

/** One staff test join: pFMS joined a network briefly on a card to see
 *  whether it could — association only, no address — and left. */
export interface WifiTestJoinResult {
  id: number;
  iface: string;
  ssid: string;
  /** Epoch ms the test started */
  at: number;
  durationMs?: number;
  /** From asking to join to the answer — it leaves the moment it has one */
  joinMs?: number;
  outcome: 'running' | 'connected' | 'wrongKey' | 'notFound' | 'needsPassphrase' | 'failed' | 'timeout';
  /** wpa_supplicant's reason, or why it could not be tried */
  detail?: string;
  /** The access point: the one it joined, else the strongest heard */
  bssid?: string;
  frequency?: number;
  signal?: number;
  security?: WifiSecurity;
}

/** Wireless cards on the pFMS host and recent test joins (admin). */
export interface WifiCardsState {
  type: 'wifiCards';
  cards: WifiCardInfo[];
  /** Newest first */
  tests: WifiTestJoinResult[];
}

export function isWifiCardsState(msg: unknown): msg is WifiCardsState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as WifiCardsState).type === 'wifiCards';
}

/** Admin → server: test-join a network on a card. The passphrase is used
 *  once and never stored, logged or sent back. */
export interface WifiTestJoin {
  type: 'wifiTestJoin';
  iface: string;
  ssid: string;
  passphrase?: string;
}

export function isWifiTestJoin(msg: unknown): msg is WifiTestJoin {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as WifiTestJoin;
  return (
    m.type === 'wifiTestJoin' &&
    typeof m.iface === 'string' &&
    /^[a-zA-Z0-9._-]{1,15}$/.test(m.iface) &&
    typeof m.ssid === 'string' &&
    m.ssid.length <= 32 &&
    (m.passphrase === undefined || (typeof m.passphrase === 'string' && m.passphrase.length <= 63))
  );
}

// ── mDNS Reflector Activity ─────────────────────────────────────────

export interface MdnsResolvedName {
  name: string;
  /** Resolved IPv4 address from A record, if seen */
  resolvedIp?: string;
  /** Source IP of the query that triggered this lookup */
  requester?: string;
  /** Service types discovered for this hostname (e.g. ['_ni-rt._tcp', '_ni._tcp']) */
  services?: string[];
}

export interface StationMdnsActivity {
  team: number;
  queriesForwarded: number;
  responsesForwarded: number;
  recentNames: MdnsResolvedName[];
}

export interface MdnsActivity {
  type: 'mdnsActivity';
  stations: Partial<Record<StationName, StationMdnsActivity>>;
}

export function isMdnsActivity(msg: unknown): msg is MdnsActivity {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MdnsActivity).type === 'mdnsActivity';
}

/** One question of a lookup: the name, the record type ("A", "PTR"…) and
 *  whether the laptop asked for a unicast answer (the QU bit). */
export interface MdnsQuestion {
  name: string;
  type: string;
  qu: boolean;
}

/** Why the reflector didn't forward a laptop's lookup. */
export type MdnsDropReason = 'not placed' | 'no team on station' | 'station socket not open';

/** What became of a `.local` lookup (src/mdnsLookupLog.ts). `t` is epoch ms;
 *  `repeatsBefore` counts identical events folded into this one's predecessor. */
export type MdnsLookupEvent = { t: number; repeatsBefore?: number } & (
  | {
      kind: 'forwarded';
      requester: string;
      port: number;
      station: StationName;
      team: number;
      questions: MdnsQuestion[];
    }
  | { kind: 'dropped'; requester: string; port: number; reason: MdnsDropReason; questions: MdnsQuestion[] }
  | {
      kind: 'answered';
      station: StationName;
      team: number;
      /** The robot-side device that answered. */
      from: string;
      records: MdnsResolvedName[];
      /** The laptops it went back to, as "ip:port". */
      to: string[];
    }
  | { kind: 'unanswered'; requester: string; port: number; station: StationName; name: string }
  | { kind: 'send failed'; to: string; error: string }
);

// ── Team Checks ─────────────────────────────────────────────────────

export type CheckStatus = 'pending' | 'pass' | 'fail' | 'warn' | 'error';

export type CheckResult = {
  name: string;
  status: CheckStatus;
  expected?: string;
  actual?: string;
  message?: string;
  /** URL to documentation for fixing the issue when the check fails */
  helpUrl?: string;
};

export interface TeamCheckResults {
  type: 'teamCheckResults';
  station: StationName;
  team: number;
  timestamp: number;
  checks: CheckResult[];
  /** Which control system answered, so the field can enforce its policy. */
  controller?: RobotController | null;
}

export function isTeamCheckResults(msg: unknown): msg is TeamCheckResults {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TeamCheckResults).type === 'teamCheckResults';
}

// ── Server Info ─────────────────────────────────────────────────────

export interface ServerInfo {
  type: 'serverInfo';
  startTime: number;
  version: string;
  /** Public address of this field (PUBLIC_URL / setup `publicUrl`), for share links. */
  publicUrl?: string;
  /** Server's Date.now() when the message was sent — lets clients seed their
   *  server↔client clock-offset estimate immediately on connect. */
  now?: number;
}

export function isServerInfo(msg: unknown): msg is ServerInfo {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ServerInfo).type === 'serverInfo';
}

export type RunTeamChecks = { type: 'runTeamChecks'; station: StationName };

export function isRunTeamChecks(msg: unknown): msg is RunTeamChecks {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RunTeamChecks;
  return m.type === 'runTeamChecks' && StationNameRegex.test(m.station);
}

// ── Robot Test (CSA Tool) ───────────────────────────────────────────

export type RobotTestPhase =
  | 'disabled'
  | 'link_down'
  | 'link_up'
  | 'dhcp_requesting'
  | 'ready'
  | 'checking'
  | 'complete';

export interface RobotTestState {
  type: 'robotTestState';
  phase: RobotTestPhase;
  interfaceName: string;
  /** True if the interface is a VLAN (link state not meaningful, no dedicated hardware to show) */
  isVlan?: boolean;
  linkUp: boolean;
  macAddress?: string;
  teamNumber?: number;
  leasedIp?: string;
  routerIp?: string;
  checks: CheckResult[];
  lastUpdate: number;
  /** Timestamp (epoch ms) when the last radio reconfiguration or firmware update completed.
   *  Set after configure/update finishes; cleared once the robot checks pass. */
  reconfiguredAt?: number;
  /** Maximum time (ms) to wait for the network to stabilize after reconfiguration. */
  reconfigureTimeoutMs?: number;
  /** What kind of reconfiguration triggered the settling period. */
  reconfigureType?: 'radio' | 'firmware';
}

export function isRobotTestState(msg: unknown): msg is RobotTestState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RobotTestState).type === 'robotTestState';
}

// ── Firmware Update ─────────────────────────────────────────────────

export type FirmwareUpdateStep =
  | 'verifying'
  | 'downloading'
  | 'uploading'
  | 'flashing'
  | 'waiting_reboot'
  | 'reconfiguring'
  | 'verifying_config'
  | 'complete'
  | 'error';

export interface FirmwareUpdateProgress {
  type: 'firmwareUpdateProgress';
  step: FirmwareUpdateStep;
  message: string;
  /** 0-100 overall progress estimate */
  progress: number;
  /** Milliseconds since the update started */
  elapsedMs: number;
  error?: string;
}

export function isFirmwareUpdateProgress(msg: unknown): msg is FirmwareUpdateProgress {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as FirmwareUpdateProgress).type === 'firmwareUpdateProgress';
}

export interface FirmwareUpdateRequest {
  type: 'firmwareUpdateRequest';
  /** WPA passphrase for 6GHz band. Optional if auto-detected from station config. */
  wpaKey?: string;
  /** WPA passphrase for 2.4GHz band. Defaults to the 6GHz key if omitted. */
  wpaKey24?: string;
  /** If true, flash firmware only — do not reconfigure the radio afterward (leaves it in factory default state). */
  skipReconfigure?: boolean;
}

export function isFirmwareUpdateRequest(msg: unknown): msg is FirmwareUpdateRequest {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as FirmwareUpdateRequest).type === 'firmwareUpdateRequest';
}

// ── Radio Configure (Team Robot Radio mode) ─────────────────────────

/** Request to configure a radio in TEAM_ROBOT_RADIO mode from the test interface. */
export interface RadioConfigureRequest {
  type: 'radioConfigureRequest';
  teamNumber: number;
  /** WPA passphrase for the 6 GHz band. */
  wpaKey6: string;
  /** WPA passphrase for the 2.4 GHz band. Defaults to wpaKey6 if omitted. */
  wpaKey24?: string;
  /** SSID suffix appended after the team number (e.g. "1234_Suffix"). */
  ssidSuffix?: string;
}

export function isRadioConfigureRequest(msg: unknown): msg is RadioConfigureRequest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RadioConfigureRequest;
  return m.type === 'radioConfigureRequest' && typeof m.teamNumber === 'number' && typeof m.wpaKey6 === 'string';
}

export type RadioConfigureStep = 'sending' | 'waiting_reboot' | 'complete' | 'error';

export interface RadioConfigureProgress {
  type: 'radioConfigureProgress';
  step: RadioConfigureStep;
  message: string;
  /** 0-100 overall progress estimate */
  progress: number;
  /** Milliseconds since the configure started */
  elapsedMs: number;
  error?: string;
}

export function isRadioConfigureProgress(msg: unknown): msg is RadioConfigureProgress {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RadioConfigureProgress).type === 'radioConfigureProgress';
}

// ── Scoring System ──────────────────────────────────────────────────

/** Configuration for a single scoring element (e.g. "speaker", "amp", "foul") */
export interface ScoringElementConfig {
  /** Unique element identifier (e.g. "speaker", "amp", "coral_l1") */
  id: string;
  /** Human-readable display name */
  name: string;
  /** Points awarded per count */
  pointValue: number;
  /** If true, points are awarded to the OPPOSING alliance (for fouls/penalties) */
  awardToOpponent?: boolean;
  /** Match phases during which this element scores. Omit or empty = always active. */
  activePhases?: MatchPhase[];
  /** Events for the same element+alliance within this window (ms) are merged. Default: 0 (no dedup) */
  deduplicationWindowMs?: number;
  /** True if this element was auto-registered from an incoming event (not explicitly configured) */
  autoRegistered?: boolean;
}

/** A score event submitted by an external device via the HTTP API */
export interface ScoreEvent {
  /** Identifier of the reporting device/sensor */
  source: string;
  /** Which alliance triggered the scoring action */
  alliance: Alliance;
  /** Scoring element identifier (must match a configured element) */
  element: string;
  /** Number of scores. Default 1. Negative values for corrections. */
  count?: number;
  /**
   * How long before this request was sent the score actually happened, in
   * milliseconds. The preferred way to report timing: it needs no clock
   * agreement between device and server, and a device that queues or retries
   * just recomputes it at each send. The server attributes the score to the
   * match phase, sub-period and goal-active state at `receiveTime - ageMs`.
   */
  ageMs?: number;
  /**
   * Device-side time the score happened (ms since epoch). Used only when
   * `ageMs` is absent, and only if it is plausible against the server clock
   * (not in the future, not absurdly old); otherwise the receive time is used.
   */
  timestamp?: number;
}

export function isScoreEvent(msg: unknown): msg is ScoreEvent {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as ScoreEvent;
  if (typeof m.source !== 'string' || !m.source) return false;
  if (m.alliance !== 'red' && m.alliance !== 'blue') return false;
  if (typeof m.element !== 'string' || !m.element) return false;
  if (m.count !== undefined && typeof m.count !== 'number') return false;
  if (m.ageMs !== undefined && typeof m.ageMs !== 'number') return false;
  if (m.timestamp !== undefined && typeof m.timestamp !== 'number') return false;
  return true;
}

/** How a score event's occurrence time was established. */
export type ScoreTiming = 'age' | 'timestamp' | 'receive';

/** Internal record of a processed score event */
export interface ProcessedScoreEvent {
  id: string;
  source: string;
  alliance: Alliance;
  element: string;
  count: number;
  pointValue: number;
  /** Alliance that actually receives the points (differs from alliance if awardToOpponent) */
  awardedTo: Alliance;
  /** Server receive time (ms since epoch) */
  timestamp: number;
  /** Best estimate of when the score actually happened (server clock, ms since epoch).
   *  Drives phase/sub-period/goal-active attribution, dedup, and the free-play window. */
  occurredAt: number;
  /** timestamp − occurredAt: how late the report was */
  lagMs: number;
  /** Where occurredAt came from */
  timing: ScoreTiming;
  /** Device-reported time (ms since epoch), if provided */
  deviceTimestamp?: number;
  matchPhase?: MatchPhase;
  /** Sub-period within the match (auto, transition, shift1-4, endgame) */
  matchSubPeriod?: string;
  /** True if this event was deduplicated (not counted) */
  deduplicated: boolean;
  /** True if the element is restricted to other match phases than the one the ball scored in (not counted) */
  phaseRestricted?: boolean;
  /** True if the alliance's goal was off (shift or pause, past the grace) when the ball scored */
  goalInactive?: boolean;
  /** True if the ball scored before the match started (idle/created/countdown) — not part of the match at all */
  outsideMatch?: boolean;
}

/** Per-event outcome returned from POST /api/score so devices can see how each report was attributed. */
export interface ScoreEventReceipt {
  status: 'accepted' | 'deduplicated' | 'rejected';
  /** Server-side event id (accepted/deduplicated only) */
  id?: string;
  occurredAt?: number;
  lagMs?: number;
  timing?: ScoreTiming;
  matchPhase?: MatchPhase;
  matchSubPeriod?: string;
  /** Whether the event contributes to the score shown */
  counted?: boolean;
  /** Why it didn't count / was rejected */
  reason?: string;
}

export interface ScoreSubmitResult {
  accepted: number;
  rejected: number;
  deduplicated: number;
  errors: string[];
  /** One entry per submitted event, in order */
  events: ScoreEventReceipt[];
}

/** Per-element score breakdown */
export interface ElementScore {
  count: number;
  points: number;
  lastEventTime: number;
}

/** Score totals for one alliance */
export interface AllianceScore {
  total: number;
  elements: Record<string, ElementScore>;
}

/** Status of a scoring source device */
export interface ScoringSourceStatus {
  lastSeen: number;
  eventCount: number;
  lastElement?: string;
  lastAlliance?: Alliance;
  /** How late the most recent event from this source was reported (ms) */
  lastLagMs?: number;
  /** How the most recent event's timing was established */
  lastTiming?: ScoreTiming;
}

export type ScoringMode = 'freePlay' | 'match';

/** A completed scoring batch — a run of scores that timed out or was superseded */
export interface ScoreBatch {
  total: number;
  elements: Record<string, ElementScore>;
  startedAt: number;
  endedAt: number;
}

/** The full score state broadcast to clients via WebSocket */
export interface ScoreState {
  type: 'scoreState';
  mode: ScoringMode;
  /** Sliding window size in seconds (freePlay mode) */
  windowSeconds: number;
  /** Max elements that can be auto-registered from incoming events */
  autoRegisterLimit: number;
  /** Grace period (seconds) for attributing events to the previous match phase after a transition */
  phaseGraceSeconds: number;
  /** Seconds of inactivity before a free play batch is considered done (per alliance) */
  batchTimeoutSeconds: number;
  /** Active batch scores (free play) or cumulative match scores */
  red: AllianceScore;
  blue: AllianceScore;
  /** Whether each alliance's current batch is still active (false = timed out, desaturate) */
  redBatchActive?: boolean;
  blueBatchActive?: boolean;
  /** Previous completed batches per alliance (free play only, newest first, up to 5) */
  recentBatches?: { red: ScoreBatch[]; blue: ScoreBatch[] };
  /** Sliding window scores as secondary display (free play only) */
  slidingWindow?: { red: AllianceScore; blue: AllianceScore };
  /** Current match phase (match mode only) */
  matchPhase?: MatchPhase;
  /** Per-phase breakdown (match mode only) */
  phaseBreakdown?: Record<string, { red: AllianceScore; blue: AllianceScore }>;
  /** Per-sub-period breakdown: auto, transition, shift1-4, endgame (match mode only) */
  periodBreakdown?: Record<string, { red: number; blue: number }>;
  /** Which alliances are in match mode (omitted or empty = all follow the top-level mode) */
  matchAlliances?: Alliance[];
  /** Scores from events where the alliance's goal was inactive (match mode only, for display) */
  inactiveScores?: { red: AllianceScore; blue: AllianceScore };
  /** Status of all known scoring sources */
  sources: Record<string, ScoringSourceStatus>;
  /** Configured scoring elements */
  elements: Record<string, ScoringElementConfig>;
}

export function isScoreState(msg: unknown): msg is ScoreState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ScoreState).type === 'scoreState';
}

// ── API Key Management ──────────────────────────────────────────────

export type ApiKeyStatus = 'active' | 'revoked';

/** A registered API key for the scoring API. */
export interface ApiKeyEntry {
  /** Short display identifier (first 8 hex chars of the key). */
  id: string;
  /** The full API key (64-char hex string). */
  key: string;
  /** Human-readable label (e.g. "Speaker Sensor", "Ref Tablet"). */
  label: string;
  /** Current status. */
  status: ApiKeyStatus;
  /** When the key was created. */
  createdAt: number;
  /** When the key was last used to authenticate a request. */
  lastUsedAt?: number;
  /** Total number of authenticated requests made with this key. */
  requestCount: number;
  /** The most recent source IP that used this key. */
  lastSourceIp?: string;
  /** The User-Agent header from the most recent request. */
  lastUserAgent?: string;
  /** If this key was created by approving a pending device, the source IP of that device. */
  discoveredFromIp?: string;
}

/** Summary of a key for the admin UI (full key value is never broadcast). */
export interface ApiKeySummary {
  id: string;
  /** Masked key for display: first 8 chars + "..." */
  keyPreview: string;
  label: string;
  status: ApiKeyStatus;
  createdAt: number;
  lastUsedAt?: number;
  requestCount: number;
  lastSourceIp?: string;
  lastUserAgent?: string;
}

/** A pending (unapproved) device that attempted to use the scoring API without a valid key. */
export interface PendingDevice {
  /** Unique identifier for this pending entry. */
  id: string;
  /** Source IP of the request. */
  sourceIp: string;
  /** User-Agent header, if present. */
  userAgent?: string;
  /** The key that was presented (masked), if any. */
  presentedKey?: string;
  /** Timestamp of the first rejected request from this device. */
  firstSeen: number;
  /** Timestamp of the most recent rejected request. */
  lastSeen: number;
  /** Number of rejected requests from this device. */
  requestCount: number;
  /** The URL path that was last requested (e.g. "/api/score"). */
  lastPath?: string;
}

/** Broadcast state for the API key management system. */
export interface ApiKeyState {
  type: 'apiKeyState';
  /** All registered keys (full key value is never included). */
  keys: ApiKeySummary[];
  /** Devices waiting for approval. */
  pendingDevices: PendingDevice[];
  /** Whether the scoring API currently requires authentication. */
  authRequired: boolean;
}

export function isApiKeyState(msg: unknown): msg is ApiKeyState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ApiKeyState).type === 'apiKeyState';
}

/** Server → requesting client only: newly created key with the full key value (shown once). */
export interface ApiKeyCreated {
  type: 'apiKeyCreated';
  /** The full API key — copy this now, it will not be shown again. */
  key: string;
  id: string;
  label: string;
}

export function isApiKeyCreated(msg: unknown): msg is ApiKeyCreated {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ApiKeyCreated).type === 'apiKeyCreated';
}

// ── API Key Admin Commands (WebSocket client → server) ──────────────

/** Create a new API key. */
export interface CreateApiKey {
  type: 'createApiKey';
  label: string;
}

export function isCreateApiKey(msg: unknown): msg is CreateApiKey {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CreateApiKey;
  return m.type === 'createApiKey' && typeof m.label === 'string' && m.label.length > 0;
}

/** Revoke an active API key. */
export interface RevokeApiKey {
  type: 'revokeApiKey';
  id: string;
}

export function isRevokeApiKey(msg: unknown): msg is RevokeApiKey {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RevokeApiKey;
  return m.type === 'revokeApiKey' && typeof m.id === 'string';
}

/** Reactivate a revoked API key. */
export interface ReactivateApiKey {
  type: 'reactivateApiKey';
  id: string;
}

export function isReactivateApiKey(msg: unknown): msg is ReactivateApiKey {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as ReactivateApiKey;
  return m.type === 'reactivateApiKey' && typeof m.id === 'string';
}

/** Permanently delete an API key. */
export interface DeleteApiKey {
  type: 'deleteApiKey';
  id: string;
}

export function isDeleteApiKey(msg: unknown): msg is DeleteApiKey {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DeleteApiKey;
  return m.type === 'deleteApiKey' && typeof m.id === 'string';
}

/** Approve a pending device (generates a key for it). */
export interface ApprovePendingDevice {
  type: 'approvePendingDevice';
  id: string;
  label: string;
}

export function isApprovePendingDevice(msg: unknown): msg is ApprovePendingDevice {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as ApprovePendingDevice;
  return m.type === 'approvePendingDevice' && typeof m.id === 'string' && typeof m.label === 'string';
}

/** Dismiss/reject a pending device. */
export interface DismissPendingDevice {
  type: 'dismissPendingDevice';
  id: string;
}

export function isDismissPendingDevice(msg: unknown): msg is DismissPendingDevice {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DismissPendingDevice;
  return m.type === 'dismissPendingDevice' && typeof m.id === 'string';
}

/** Reset scores via WebSocket (replaces the HTTP fetch from admin UI). */
export interface ScoreReset {
  type: 'scoreReset';
}

export function isScoreReset(msg: unknown): msg is ScoreReset {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ScoreReset).type === 'scoreReset';
}

export interface StopCast {
  type: 'stopCast';
  /** If set, stop only this specific receiver. If omitted, stop all. */
  receiverId?: string;
}

export function isStopCast(msg: unknown): msg is StopCast {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StopCast).type === 'stopCast';
}

/** What a scoreboard TV shows: the match scoreboard, the speed challenge
 *  leaderboard full screen, or the match queue (on the field network only).
 *  Chosen per display, like swap and mute. */
export type ScoreboardView = 'scoreboard' | 'leaderboard' | 'queue';

export const SCOREBOARD_VIEWS: readonly ScoreboardView[] = ['scoreboard', 'leaderboard', 'queue'];

export function isScoreboardView(value: unknown): value is ScoreboardView {
  return SCOREBOARD_VIEWS.includes(value as ScoreboardView);
}

/** Sent by a cast receiver (TV) to register itself with the backend. */
export interface CastReceiverRegister {
  type: 'castReceiverRegister';
  /** Human-readable name for the display (e.g. "Warehouse TV") */
  name: string;
  swapped: boolean;
  /** True if this display's match audio is muted (optional for old clients). */
  muted?: boolean;
  /** True if this display shows the robot setup checks (optional for old clients). */
  checks?: boolean;
  /** What this display shows (optional for old clients: the scoreboard). */
  view?: ScoreboardView;
  /** True if this is the browser of kiosk mode, on a display plugged into the
   *  pFMS computer. Believed only from that computer. */
  wired?: boolean;
}

export function isCastReceiverRegister(msg: unknown): msg is CastReceiverRegister {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as CastReceiverRegister).type === 'castReceiverRegister';
}

/** Sent by admin to swap a specific receiver's display orientation. */
export interface CastReceiverSwap {
  type: 'castReceiverSwap';
  receiverId: string;
  swapped: boolean;
}

export function isCastReceiverSwap(msg: unknown): msg is CastReceiverSwap {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as CastReceiverSwap).type === 'castReceiverSwap';
}

/** Sent by the match page to play the "get ready" attention sound on the
 *  field speaker and every un-muted display. Re-broadcast to all clients. */
export interface PlayGetReady {
  type: 'playGetReady';
}

export function isPlayGetReady(msg: unknown): msg is PlayGetReady {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as PlayGetReady).type === 'playGetReady';
}

/** Sent by admin to mute/unmute match audio on a specific receiver. */
export interface CastReceiverMute {
  type: 'castReceiverMute';
  receiverId: string;
  muted: boolean;
}

export function isCastReceiverMute(msg: unknown): msg is CastReceiverMute {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as CastReceiverMute).type === 'castReceiverMute';
}

/** Sent by admin to show/hide the robot setup checks on a specific receiver. */
export interface CastReceiverChecks {
  type: 'castReceiverChecks';
  receiverId: string;
  checks: boolean;
}

export function isCastReceiverChecks(msg: unknown): msg is CastReceiverChecks {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as CastReceiverChecks).type === 'castReceiverChecks';
}

/** Sent by admin to switch a specific receiver between the scoreboard and
 *  the leaderboard. */
export interface CastReceiverView {
  type: 'castReceiverView';
  receiverId: string;
  view: ScoreboardView;
}

export function isCastReceiverView(msg: unknown): msg is CastReceiverView {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CastReceiverView;
  return m.type === 'castReceiverView' && isScoreboardView(m.view);
}

/** A TV showing the scoreboard, and how it's set. */
export interface CastReceiver {
  id: string;
  name: string;
  swapped: boolean;
  muted: boolean;
  checks: boolean;
  view: ScoreboardView;
  /** Plugged into the pFMS computer (kiosk mode), not a Cast device. */
  wired?: boolean;
}

/** Broadcast to all clients: current state of all cast receivers. */
export interface CastReceiverList {
  type: 'castReceiverList';
  receivers: CastReceiver[];
}

export function isCastReceiverList(msg: unknown): msg is CastReceiverList {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as CastReceiverList).type === 'castReceiverList';
}

// ── Kiosk mode: a display plugged into the pFMS computer ─────────────

export type KioskBrowserId = 'chromium' | 'chrome';

/** A browser the kiosk can use. */
export interface KioskBrowser {
  id: KioskBrowserId;
  label: string;
  /** What pFMS would install to use it, the browser included. */
  packages: string[];
  /** How many more packages those bring along. Null when unknown. */
  more: number | null;
}

/** Whether, and with what, this computer can run the kiosk. */
export interface KioskOptions {
  /** Why it can't be turned on here, and what to do about it. */
  blocked: { why: string; steps?: string[]; command?: string } | null;
  /** The best choice first. */
  browsers: KioskBrowser[];
  /** This computer runs a desktop, which the kiosk would cover. */
  desktop: boolean;
}

/**
 * - `no-display`: nothing is plugged in, or the TV is off.
 * - `starting`: on its way, or back in a moment.
 * - `hidden`: running, but the display shows another console.
 * - `stuck`: a display is plugged in and the scoreboard isn't on it.
 */
export type KioskStatus = 'off' | 'no-display' | 'starting' | 'showing' | 'hidden' | 'stuck';

/** Kiosk mode, to the admin and setup pages that asked (`kioskWatch`). */
export interface KioskState {
  type: 'kioskState';
  on: boolean;
  status: KioskStatus;
  /** Sockets on this computer with a display plugged in: "HDMI-A-1". */
  displays: string[];
  /** What the list of displays calls it. */
  name: string;
  /** The account the browser runs as. */
  user: string;
  /** Null until pFMS has looked. */
  options: KioskOptions | null;
  /** Turning it on or off, while that runs and after it failed. */
  job: { kind: 'on' | 'off'; status: 'running' | 'failed'; log: string; error?: string } | null;
  /** Removes the packages pFMS installed for it, for a person to run. */
  cleanup: string | null;
}

export function isKioskState(msg: unknown): msg is KioskState {
  return (msg as KioskState)?.type === 'kioskState';
}

/** Look at what this computer can do, and get `kioskState` from now on. */
export interface KioskWatch {
  type: 'kioskWatch';
}

export function isKioskWatch(msg: unknown): msg is KioskWatch {
  return (msg as KioskWatch)?.type === 'kioskWatch';
}

/** Carries no package list: the server works out what's missing. */
export interface KioskTurnOn {
  type: 'kioskTurnOn';
  user: string;
  browser: KioskBrowserId;
}

export function isKioskTurnOn(msg: unknown): msg is KioskTurnOn {
  const m = msg as KioskTurnOn;
  return m?.type === 'kioskTurnOn' && typeof m.user === 'string' && typeof m.browser === 'string';
}

export interface KioskTurnOff {
  type: 'kioskTurnOff';
}

export function isKioskTurnOff(msg: unknown): msg is KioskTurnOff {
  return (msg as KioskTurnOff)?.type === 'kioskTurnOff';
}

/** Start the kiosk's browser over. */
export interface KioskRestart {
  type: 'kioskRestart';
}

export function isKioskRestart(msg: unknown): msg is KioskRestart {
  return (msg as KioskRestart)?.type === 'kioskRestart';
}

export interface KioskRename {
  type: 'kioskRename';
  name: string;
}

export function isKioskRename(msg: unknown): msg is KioskRename {
  const m = msg as KioskRename;
  return m?.type === 'kioskRename' && typeof m.name === 'string';
}

// ── Physical Port Bridging ──────────────────────────────────────────

/** Configuration for a physical Ethernet port available for bridging. */
export interface PortConfig {
  vlanId: number;
  name: string; // Display name, e.g., "Port A"
}

/** Sent from server to client: current port bridge state. */
export interface PortBridgeState {
  type: 'portBridgeState';
  /** Available physical ports (from server config). Empty = port bridging disabled. */
  ports: PortConfig[];
  /** Active bridges: portVlanId → stationName */
  activeBridges: Record<number, StationName>;
}

export function isPortBridgeState(msg: unknown): msg is PortBridgeState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as PortBridgeState).type === 'portBridgeState';
}

/** Sent from client to server: request to bridge or unbind a port. */
export interface PortBridgeRequest {
  type: 'portBridge';
  station: StationName;
  /** VLAN ID of the port to bridge, or null to unbind all ports from this station. */
  portVlanId: number | null;
}

export function isPortBridgeRequest(msg: unknown): msg is PortBridgeRequest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as PortBridgeRequest;
  if (m.type !== 'portBridge') return false;
  if (!StationNameRegex.test(m.station)) return false;
  if (m.portVlanId !== null && typeof m.portVlanId !== 'number') return false;
  return true;
}

// ── Support System Types ────────────────────────────────────────────

/** Issue report submitted by a user from the /support page. */
export interface SupportIssue {
  id: string;
  createdAt: number;
  /** What the user was trying to do. */
  tryingToDo: string;
  /** What buttons/actions they took. */
  stepsPerformed: string;
  /** What they expected to happen. */
  expected: string;
  /** What actually happened. */
  actual: string;
  /** Auto-captured browser/station metadata. */
  metadata: SupportMetadata;
  /** Optional screenshot (base64 PNG data URL). */
  screenshotDataUrl?: string;
  /** Recent app logs captured at time of report. */
  recentLogs: string[];
  /** If a chat was started from this issue, the chat session ID. */
  chatSessionId?: string;
  /** Slack thread timestamp (if forwarded to Slack). */
  slackThreadTs?: string;
  /** Current status. */
  status: 'open' | 'in-chat' | 'closed';
}

export interface SupportMetadata {
  /** Browser user agent string. */
  userAgent: string;
  /** Current page URL. */
  pageUrl: string;
  /** Client IP (filled in by server). */
  clientIp?: string;
  /** Screen resolution. */
  screenSize?: string;
  /** Current timestamp. */
  timestamp: number;
}

/** Chat message in a support chat session. */
export interface SupportChatMessage {
  id: string;
  sessionId: string;
  /** Who sent this message: 'user' (web UI) or 'admin' (Slack). */
  sender: 'user' | 'admin';
  /** Display name of the sender. */
  senderName: string;
  /** Message text content. */
  text: string;
  /** Optional screenshot attachment (base64 PNG data URL). */
  screenshotDataUrl?: string;
  timestamp: number;
}

/** A support chat session, bridged to a single Slack thread. */
export interface SupportChatSession {
  id: string;
  createdAt: number;
  /** The issue this chat was started from (if any). */
  issueId?: string;
  /** Slack thread timestamp for this chat session. */
  slackThreadTs?: string;
  /** Display name of the user who started this session. */
  senderName?: string;
  /** Messages in this session. */
  messages: SupportChatMessage[];
  /** Whether this session is still active. */
  active: boolean;
}

/** Broadcast state for the support system. */
export interface SupportState {
  type: 'supportState';
  issues: SupportIssue[];
  /** Active chat sessions for this client (filtered server-side). */
  activeSessions: SupportChatSession[];
}

export function isSupportState(msg: unknown): msg is SupportState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SupportState).type === 'supportState';
}

/** Incoming chat message from Slack (server → client). */
export interface SupportChatIncoming {
  type: 'supportChatMessage';
  message: SupportChatMessage;
}

export function isSupportChatIncoming(msg: unknown): msg is SupportChatIncoming {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SupportChatIncoming).type === 'supportChatMessage';
}

/** Client → Server: submit an issue report. */
export interface SubmitSupportIssue {
  type: 'submitSupportIssue';
  tryingToDo: string;
  stepsPerformed: string;
  expected: string;
  actual: string;
  metadata: SupportMetadata;
  screenshotDataUrl?: string;
  recentLogs: string[];
}

export function isSubmitSupportIssue(msg: unknown): msg is SubmitSupportIssue {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SubmitSupportIssue;
  if (m.type !== 'submitSupportIssue') return false;
  if (typeof m.tryingToDo !== 'string') return false;
  if (typeof m.actual !== 'string') return false;
  return true;
}

/** Client → Server: start a chat session (optionally from an issue). */
export interface StartSupportChat {
  type: 'startSupportChat';
  issueId?: string;
  senderName?: string;
}

export function isStartSupportChat(msg: unknown): msg is StartSupportChat {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StartSupportChat).type === 'startSupportChat';
}

/** Client → Server: send a chat message. */
export interface SendSupportChatMessage {
  type: 'sendSupportChatMessage';
  sessionId: string;
  text: string;
  screenshotDataUrl?: string;
  senderName?: string;
}

export function isSendSupportChatMessage(msg: unknown): msg is SendSupportChatMessage {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SendSupportChatMessage;
  if (m.type !== 'sendSupportChatMessage') return false;
  if (typeof m.sessionId !== 'string') return false;
  if (typeof m.text !== 'string') return false;
  return true;
}

/** Client → Server: end a chat session. */
export interface EndSupportChat {
  type: 'endSupportChat';
  sessionId: string;
}

export function isEndSupportChat(msg: unknown): msg is EndSupportChat {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as EndSupportChat;
  if (m.type !== 'endSupportChat') return false;
  if (typeof m.sessionId !== 'string') return false;
  return true;
}

/** Client → Server: create an issue from a chat session. */
export interface CreateIssueFromChat {
  type: 'createIssueFromChat';
  sessionId: string;
  tryingToDo: string;
  actual: string;
}

export function isCreateIssueFromChat(msg: unknown): msg is CreateIssueFromChat {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CreateIssueFromChat;
  if (m.type !== 'createIssueFromChat') return false;
  if (typeof m.sessionId !== 'string') return false;
  return true;
}

// ── Admin Auth Types ────────────────────────────────────────────────

/** Client → Server: log in to admin with passphrase. */
export interface AdminLogin {
  type: 'adminLogin';
  passphrase: string;
}

export function isAdminLogin(msg: unknown): msg is AdminLogin {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as AdminLogin;
  if (m.type !== 'adminLogin') return false;
  if (typeof m.passphrase !== 'string') return false;
  return true;
}

/** Client → Server: check if an existing token is still valid. */
export interface AdminCheckAuth {
  type: 'adminCheckAuth';
  token: string;
}

export function isAdminCheckAuth(msg: unknown): msg is AdminCheckAuth {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as AdminCheckAuth;
  if (m.type !== 'adminCheckAuth') return false;
  if (typeof m.token !== 'string') return false;
  return true;
}

/** Client → Server: set the admin passphrase (first-time setup only). */
export interface AdminSetPassphrase {
  type: 'adminSetPassphrase';
  passphrase: string;
}

export function isAdminSetPassphrase(msg: unknown): msg is AdminSetPassphrase {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as AdminSetPassphrase;
  if (m.type !== 'adminSetPassphrase') return false;
  if (typeof m.passphrase !== 'string') return false;
  return true;
}

/** Server → Client: admin auth result. */
export interface AdminAuthResult {
  type: 'adminAuthResult';
  authenticated: boolean;
  /** Admin session token to store in localStorage (only on successful login). */
  token?: string;
  /** Whether a passphrase has been configured. */
  passphraseConfigured: boolean;
  /** The passphrase file is damaged, so nobody can log in for now. */
  locked?: boolean;
  /** External access token — fetch /admin/auth/<token> to set the cookie. */
  externalAccessToken?: string;
  /** Too many tries from outside the field: how long to wait. */
  retryAfterMs?: number;
}

export function isAdminAuthResult(msg: unknown): msg is AdminAuthResult {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as AdminAuthResult).type === 'adminAuthResult';
}

// ── Operator Auth Types ─────────────────────────────────────────────

/** A remembered device that may run the field. */
export interface OperatorDevice {
  id: string;
  name: string;
  /** Whether it typed the operator code or scanned a pairing QR code. */
  via: 'code' | 'pairing';
  /** The device that paired this one. */
  pairedBy?: string;
  createdAt: number;
  lastSeenAt: number;
}

/** Client → Server: unlock this device with the operator code. */
export interface OperatorLogin {
  type: 'operatorLogin';
  code: string;
  name?: string;
}

export function isOperatorLogin(msg: unknown): msg is OperatorLogin {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorLogin;
  if (m.type !== 'operatorLogin') return false;
  if (typeof m.code !== 'string') return false;
  if (m.name !== undefined && typeof m.name !== 'string') return false;
  return true;
}

/** Client → Server: present a remembered device's token on a new socket. */
export interface OperatorCheckAuth {
  type: 'operatorCheckAuth';
  token: string;
}

export function isOperatorCheckAuth(msg: unknown): msg is OperatorCheckAuth {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorCheckAuth;
  if (m.type !== 'operatorCheckAuth') return false;
  if (typeof m.token !== 'string') return false;
  return true;
}

/** Client → Server: this device logs itself out. */
export interface OperatorLogout {
  type: 'operatorLogout';
}

export function isOperatorLogout(msg: unknown): msg is OperatorLogout {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as OperatorLogout).type === 'operatorLogout';
}

/** Client → Server: make a one-time pairing secret for a new device. */
export interface OperatorPairStart {
  type: 'operatorPairStart';
  name?: string;
}

export function isOperatorPairStart(msg: unknown): msg is OperatorPairStart {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorPairStart;
  if (m.type !== 'operatorPairStart') return false;
  if (m.name !== undefined && typeof m.name !== 'string') return false;
  return true;
}

/** Client → Server: a new device spends a pairing secret from a QR code. */
export interface OperatorPairRedeem {
  type: 'operatorPairRedeem';
  secret: string;
  name?: string;
}

export function isOperatorPairRedeem(msg: unknown): msg is OperatorPairRedeem {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorPairRedeem;
  if (m.type !== 'operatorPairRedeem') return false;
  if (typeof m.secret !== 'string') return false;
  if (m.name !== undefined && typeof m.name !== 'string') return false;
  return true;
}

/** Client → Server: set or change the operator code, or remove it with null. */
export interface OperatorSetCode {
  type: 'operatorSetCode';
  code: string | null;
}

export function isOperatorSetCode(msg: unknown): msg is OperatorSetCode {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorSetCode;
  if (m.type !== 'operatorSetCode') return false;
  if (m.code !== null && typeof m.code !== 'string') return false;
  return true;
}

/** Client → Server: sign out one device, or every device with no id. */
export interface OperatorRevokeDevice {
  type: 'operatorRevokeDevice';
  id?: string;
}

export function isOperatorRevokeDevice(msg: unknown): msg is OperatorRevokeDevice {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as OperatorRevokeDevice;
  if (m.type !== 'operatorRevokeDevice') return false;
  if (m.id !== undefined && typeof m.id !== 'string') return false;
  return true;
}

/** Server → Client: where this socket stands. */
export interface OperatorAuthResult {
  type: 'operatorAuthResult';
  /** Whether operator actions need a login on this field. */
  required: boolean;
  authenticated: boolean;
  /** This device, when logged in. */
  device?: { id: string; name: string };
  /** Token to remember (only on a new login or pairing). */
  token?: string;
  /** The stored token is no good any more: forget it. */
  tokenRejected?: boolean;
  /** Why the last login or pairing failed. */
  error?: string;
}

export function isOperatorAuthResult(msg: unknown): msg is OperatorAuthResult {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as OperatorAuthResult).type === 'operatorAuthResult';
}

/** Server → Client: a pairing secret, to the device that asked. */
export interface OperatorPairing {
  type: 'operatorPairing';
  secret: string;
  expiresAt: number;
}

export function isOperatorPairing(msg: unknown): msg is OperatorPairing {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as OperatorPairing).type === 'operatorPairing';
}

/** Server → Client: for /admin. Sent only to admin connections. */
export interface OperatorDevicesState {
  type: 'operatorDevicesState';
  hasCode: boolean;
  devices: OperatorDevice[];
}

export function isOperatorDevicesState(msg: unknown): msg is OperatorDevicesState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as OperatorDevicesState).type === 'operatorDevicesState';
}

// ── Slack Config Types ──────────────────────────────────────────────

/** Client → Server: save Slack configuration. */
export interface SaveSlackConfig {
  type: 'saveSlackConfig';
  botToken: string;
  appToken: string;
  channelId: string;
}

export function isSaveSlackConfig(msg: unknown): msg is SaveSlackConfig {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SaveSlackConfig;
  if (m.type !== 'saveSlackConfig') return false;
  if (typeof m.botToken !== 'string') return false;
  if (typeof m.appToken !== 'string') return false;
  if (typeof m.channelId !== 'string') return false;
  return true;
}

/** Client → Server: test the current Slack connection. */
export interface TestSlackConnection {
  type: 'testSlackConnection';
}

export function isTestSlackConnection(msg: unknown): msg is TestSlackConnection {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TestSlackConnection).type === 'testSlackConnection';
}

/** Server → Client: Slack configuration state. */
export interface SlackConfigState {
  type: 'slackConfigState';
  configured: boolean;
  connected: boolean;
  channelName?: string;
  error?: string;
}

export function isSlackConfigState(msg: unknown): msg is SlackConfigState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as SlackConfigState).type === 'slackConfigState';
}

// ── External Access Tokens ──────────────────────────────────────────

/** Summary of an external access token (no raw token or hash). */
export interface ExternalAccessTokenSummary {
  id: string;
  label: string;
  createdAt: number;
  lastUsedAt?: number;
}

/** Broadcast state for external access token management. */
export interface ExternalAccessState {
  type: 'externalAccessState';
  tokens: ExternalAccessTokenSummary[];
}

export function isExternalAccessState(msg: unknown): msg is ExternalAccessState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ExternalAccessState).type === 'externalAccessState';
}

/** Server → requesting client only: newly created token with the raw value (shown once). */
export interface ExternalAccessTokenCreated {
  type: 'externalAccessTokenCreated';
  /** The raw token — share this in the auth URL. Will not be shown again. */
  token: string;
  id: string;
  label: string;
}

export function isExternalAccessTokenCreated(msg: unknown): msg is ExternalAccessTokenCreated {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ExternalAccessTokenCreated).type === 'externalAccessTokenCreated';
}

// ── External Access Admin Commands (WebSocket client → server) ──────

/** Create a new external access token. */
export interface CreateExternalAccessToken {
  type: 'createExternalAccessToken';
  label: string;
}

export function isCreateExternalAccessToken(msg: unknown): msg is CreateExternalAccessToken {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CreateExternalAccessToken;
  return m.type === 'createExternalAccessToken' && typeof m.label === 'string' && m.label.length > 0;
}

/** Revoke (delete) an external access token. */
export interface RevokeExternalAccessToken {
  type: 'revokeExternalAccessToken';
  id: string;
}

export function isRevokeExternalAccessToken(msg: unknown): msg is RevokeExternalAccessToken {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RevokeExternalAccessToken;
  return m.type === 'revokeExternalAccessToken' && typeof m.id === 'string';
}

// ── Station Test Port Mode ─────────────────────────────────────────

export interface WpaKeyCheckResult {
  band: '6GHz' | '2.4GHz';
  status: 'pass' | 'mismatch' | 'unknown';
  message: string;
}

/** Per-station test port mode state, wrapping the underlying RobotTestState. */
export interface StationTestState {
  type: 'stationTestState';
  station: StationName;
  /** The underlying robot test state (without the top-level type discriminator). */
  testState: Omit<RobotTestState, 'type'>;
  /** VLAN ID of the port being used. */
  portVlanId: number;
  /** Human-readable port name (e.g. "Port A"). */
  portName: string;
  /** Per-band WPA key check results — populated once radio checks complete. */
  wpaKeyChecks?: WpaKeyCheckResult[];
  /** Latest step of this session's radio configure or firmware update. Kept
   *  here, not sent as its own message, so it never reaches the /test page's
   *  global progress handlers and a client connecting mid-update still gets it. */
  progress?: FirmwareUpdateProgress | RadioConfigureProgress;
  /** Seconds remaining before test mode auto-exits due to inactivity. */
  timeoutRemaining: number;
  /** Epoch ms when test mode was started. */
  startedAt: number;
}

export function isStationTestState(msg: unknown): msg is StationTestState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as StationTestState).type === 'stationTestState';
}

/** Client → server: request to start test port mode for a station. */
export interface StationTestModeRequest {
  type: 'stationTestModeRequest';
  station: StationName;
  portVlanId: number;
}

export function isStationTestModeRequest(msg: unknown): msg is StationTestModeRequest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationTestModeRequest;
  return (
    m.type === 'stationTestModeRequest' &&
    typeof m.station === 'string' &&
    StationNameList.includes(m.station) &&
    typeof m.portVlanId === 'number'
  );
}

/** Client → server: request to stop test port mode for a station. */
export interface StationTestModeStop {
  type: 'stationTestModeStop';
  station: StationName;
}

export function isStationTestModeStop(msg: unknown): msg is StationTestModeStop {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationTestModeStop;
  return m.type === 'stationTestModeStop' && typeof m.station === 'string' && StationNameList.includes(m.station);
}

/** Client → server: configure a robot radio via station test port mode. */
export interface StationRadioConfigureRequest {
  type: 'stationRadioConfigureRequest';
  station: StationName;
  teamNumber: number;
  /** WPA passphrase for the 6 GHz band. */
  wpaKey6: string;
  /** WPA passphrase for the 2.4 GHz band. Defaults to wpaKey6 if omitted. */
  wpaKey24?: string;
  /** SSID suffix appended after the team number. */
  ssidSuffix?: string;
}

export function isStationRadioConfigureRequest(msg: unknown): msg is StationRadioConfigureRequest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationRadioConfigureRequest;
  return (
    m.type === 'stationRadioConfigureRequest' &&
    typeof m.station === 'string' &&
    StationNameList.includes(m.station) &&
    typeof m.teamNumber === 'number' &&
    typeof m.wpaKey6 === 'string'
  );
}

/** Client → server: firmware update via station test port mode. */
export interface StationFirmwareUpdateRequest {
  type: 'stationFirmwareUpdateRequest';
  station: StationName;
  wpaKey?: string;
  wpaKey24?: string;
  skipReconfigure?: boolean;
}

export function isStationFirmwareUpdateRequest(msg: unknown): msg is StationFirmwareUpdateRequest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as StationFirmwareUpdateRequest;
  return (
    m.type === 'stationFirmwareUpdateRequest' && typeof m.station === 'string' && StationNameList.includes(m.station)
  );
}

// ── Audio Device Management ────────────────────────────────────────

/** Info about an available ALSA audio device. */
export interface AudioDeviceInfo {
  /** Card index (e.g. 1) */
  cardIndex: number;
  /** Short name in brackets from /proc/asound/cards (e.g. "Audio") */
  shortName: string;
  /** Driver name (e.g. "USB-Audio") */
  driver: string;
  /** Long descriptive name (e.g. "AB13X USB Audio") */
  name: string;
  /** ALSA device string for playback (e.g. "plughw:1,0") */
  alsaDevice: string;
}

/** Server → Client: audio device state broadcast. */
export interface AudioDeviceState {
  type: 'audioDeviceState';
  /** All currently available audio devices */
  available: AudioDeviceInfo[];
  /** The device name the user has locked to (null = disabled) */
  selectedDeviceName: string | null;
  /** Resolved ALSA device string if the selected device is currently connected */
  resolvedDevice: string | null;
  /** Current status */
  status: 'active' | 'disconnected' | 'disabled';
}

export function isAudioDeviceState(msg: unknown): msg is AudioDeviceState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as AudioDeviceState).type === 'audioDeviceState';
}

/** Client → Server: select an audio device by name (null to disable). */
export interface SaveAudioDeviceConfig {
  type: 'saveAudioDeviceConfig';
  deviceName: string | null;
}

export function isSaveAudioDeviceConfig(msg: unknown): msg is SaveAudioDeviceConfig {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SaveAudioDeviceConfig;
  return m.type === 'saveAudioDeviceConfig' && (m.deviceName === null || typeof m.deviceName === 'string');
}

/** Client → Server: play a test sound. */
export interface TestAudioDevice {
  type: 'testAudioDevice';
}

export function isTestAudioDevice(msg: unknown): msg is TestAudioDevice {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TestAudioDevice).type === 'testAudioDevice';
}

/** Client → Server: refresh the list of available audio devices. */
export interface RefreshAudioDevices {
  type: 'refreshAudioDevices';
}

export function isRefreshAudioDevices(msg: unknown): msg is RefreshAudioDevices {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RefreshAudioDevices).type === 'refreshAudioDevices';
}

// ── Match History ──────────────────────────────────────────────────

export interface MatchHistoryTeam {
  station: StationName;
  teamNumber: number;
  /** The robot's SSID ("1967-Elsa"), so two robots of one team can be told
   *  apart. Absent on entries recorded before 2026-10-12. */
  robot?: string;
  alliance: Alliance;
  matchSlot: MatchSlot | null;
}

/** Final score for one alliance as determined by a human reviewing the match video. */
export interface MatchReviewResult {
  /** Total balls scored, as counted by the reviewer. */
  score: number;
  /** Portion of the score from the autonomous period (if the reviewer split it out). */
  autoScore?: number;
  /** Display name of the human reviewer. */
  reviewer: string;
  /** When the review was submitted (ms since epoch). */
  reviewedAt: number;
}

export interface MatchHistoryEntry {
  matchNumber: number;
  /** Unique id linking this match to external recordings/reviews. Absent on pre-upgrade entries. */
  matchId?: string;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  endReason: MatchEndReason;
  autoWinner: Alliance | null;
  /** The game the match ran. Absent on challenge runs and on matches from
   *  before game layers (those were REBUILT). */
  game?: MatchHistoryGame;
  teams: MatchHistoryTeam[];
  redScore: number;
  blueScore: number;
  /** Human-reviewed final scores per alliance (from video review). Live scores above are never overwritten. */
  review?: Partial<Record<Alliance, MatchReviewResult>>;
  /** URL of the external video-review page for this match, registered when a recording is available. */
  reviewUrl?: string;
  /** Video files pFMS itself recorded for this match (one per configured stream). */
  recordings?: MatchRecording[];
  /** Capability token for the public summary page (`/matches/<token>`)
   *  and `/api/public/match/<token>/…`. Backfilled for older entries. */
  shareToken?: string;
  /** Final per-period points per alliance (auto/teleop/endgame or shift
   *  periods), snapshotted from the scoring engine at match end. */
  periodBreakdown?: Record<string, { red: number; blue: number }>;
  /** Running total score sampled through the match, for the summary chart.
   *  `t` is seconds since the match started. */
  scoreTimeline?: ScoreSample[];
  /** Present only for a speed challenge: how the run was timed and what each
   *  alliance managed. Drives the leaderboard, which is a view over history
   *  rather than a store of its own. */
  challenge?: {
    timing: ChallengeTiming;
    /** The penalty costs in force when this run happened. Recorded rather
     *  than looked up, so changing them mid-event doesn't silently re-score
     *  the morning's runs. Absent on runs from before they were settable. */
    penaltyLaps?: number;
    penaltySeconds?: number;
    tally: Partial<Record<Alliance, ChallengeTally>>;
  };
}

/** Which game a recorded match ran: enough to label it, not the rules. */
export interface MatchHistoryGame {
  id: string;
  name: string;
  season?: number;
}

export interface ScoreSample {
  t: number;
  red: number;
  blue: number;
}

/** What `/api/public/match/<token>` returns — everything the post-match
 *  summary page shows, with token-scoped URLs for video and avatars. */
export interface PublicMatchSummary {
  matchNumber: number;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  endReason: MatchEndReason;
  autoWinner: Alliance | null;
  game?: MatchHistoryGame;
  /** `label`: a linked spare robot's name that day ("5940 B"). */
  teams: (MatchHistoryTeam & { avatarUrl: string; label?: string })[];
  redScore: number;
  blueScore: number;
  review?: Partial<Record<Alliance, MatchReviewResult>>;
  reviewUrl?: string;
  periodBreakdown?: Record<string, { red: number; blue: number }>;
  scoreTimeline?: ScoreSample[];
  recordings: {
    name: string;
    file: string;
    bytes: number;
    durationSeconds?: number;
    status: 'ok' | 'partial';
    url: string;
    downloadUrl: string;
  }[];
}

/** One recorded video file for a match, produced by MatchRecorder. */
export interface MatchRecording {
  /** Stream name from RecordingStreamConfig at the time of recording. */
  name: string;
  /** File name inside the match's recording directory (`<slug>.mp4`). */
  file: string;
  bytes: number;
  /** Media duration as reported by ffprobe, when it could be read. */
  durationSeconds?: number;
  startedAt: number;
  endedAt: number;
  /** ok = clean capture; partial = the source dropped at least once mid-match
   *  (parts were joined); failed = nothing usable was captured. */
  status: 'ok' | 'partial' | 'failed';
  error?: string;
}

/** `ok`; `low` — under the configured floor, practice clips are paused;
 *  `critical` — nearly full, match recording is refused as well. */
export type RecordingSpace = 'ok' | 'low' | 'critical';

/** Live status of the match recorder, broadcast to internal clients. */
export interface MatchRecordingState {
  type: 'matchRecordingState';
  /** Recorder available at all (ffmpeg found on this host). */
  available: boolean;
  /** Why the recorder is unavailable, when it is. */
  unavailableReason?: string;
  /** Match currently being recorded, if any. */
  activeMatchId?: string;
  streams: MatchRecordingStreamStatus[];
  /** Days match videos are kept. */
  retentionDays: number;
  /** Days teams' practice clips are kept. */
  practiceRetentionDays: number;
  /** Free space on the recordings volume, when readable. */
  diskFreeBytes?: number;
  /** Free space below which practice clips stop being recorded. */
  minFreeBytes: number;
  /** How short of space the volume is: `low` pauses practice clips,
   *  `critical` refuses match recording too. */
  space: RecordingSpace;
  /** Total size of everything under the recordings directory. */
  usedBytes?: number;
  /** Size of the volume the recordings are on, when readable. */
  diskTotalBytes?: number;
  directory: string;
}

/** Where the recordings volume's space goes, by kind. Scanned on demand. */
export interface RecordingStorage {
  /** Size of the whole volume, and what is left on it, when readable. */
  diskTotalBytes?: number;
  diskFreeBytes?: number;
  /** Match videos (directories with a match manifest). */
  matchBytes: number;
  matchCount: number;
  /** Teams' practice clips, and the rolling buffer they are cut from. */
  clipBytes: number;
  clipCount: number;
  /** The field timelapse: practice films, scrub copies, archival frames. */
  timelapseBytes: number;
  /** Timelapse files written in the last 7 days, for the fill rate. */
  timelapseRecentBytes: number;
  /** Anything else under the recordings directory. */
  otherBytes: number;
}

export interface MatchRecordingStreamStatus {
  name: string;
  url: string;
  enabled: boolean;
  status: 'idle' | 'recording' | 'finalizing' | 'error';
  /** Bytes written so far for the active match (recording) or last match. */
  bytes?: number;
  /** Last error from ffmpeg for this stream (cleared on the next clean start). */
  error?: string;
  /** How many times the source dropped and was reconnected in the active match. */
  reconnects?: number;
}

export function isMatchRecordingState(msg: unknown): msg is MatchRecordingState {
  if (!msg || typeof msg !== 'object') return false;
  return (msg as MatchRecordingState).type === 'matchRecordingState';
}

/** Admin asks the server to ffprobe a candidate stream URL before saving it. */
export interface TestRecordingStream {
  type: 'testRecordingStream';
  url: string;
}

export function isTestRecordingStream(msg: unknown): msg is TestRecordingStream {
  const m = msg as TestRecordingStream;
  return m?.type === 'testRecordingStream' && typeof m.url === 'string' && isStreamSourceUrl(m.url);
}

export interface RecordingStreamTestResult {
  type: 'recordingStreamTestResult';
  url: string;
  ok: boolean;
  /** Video codec / size / frame rate when the probe succeeded. */
  codec?: string;
  width?: number;
  height?: number;
  fps?: number;
  /** ffprobe's complaint when it failed. */
  error?: string;
  /** How long the probe took — a slow first frame hints at a slow match start. */
  ms: number;
}

export function isRecordingStreamTestResult(msg: unknown): msg is RecordingStreamTestResult {
  if (!msg || typeof msg !== 'object') return false;
  return (msg as RecordingStreamTestResult).type === 'recordingStreamTestResult';
}

export interface MatchHistoryState {
  type: 'matchHistoryState';
  matches: MatchHistoryEntry[];
}

export function isMatchHistoryState(msg: unknown): msg is MatchHistoryState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as MatchHistoryState).type === 'matchHistoryState';
}

/** One row of the speed challenge leaderboard: a team-set's best attempt. */
export interface ChallengeAttempt {
  /** Team numbers that ran together, ascending. */
  teams: number[];
  /** Identity of the team-set, for grouping attempts. */
  key: string;
  laps: number;
  /** Finishing time with penalties, or null for a window run or a DNF. */
  seconds: number | null;
  /** When the best attempt ended. */
  at: number;
  /** How many times this team-set has run. */
  attempts: number;
}

/** Ranked rows per timing style; a style nobody has run is absent. */
export type ChallengeLeaderboardTables = Partial<Record<ChallengeTiming, ChallengeAttempt[]>>;

/** The speed challenge leaderboard, computed from match history. Public:
 *  the read-only /ws/scores socket gets this instead of the full history,
 *  which it must not see. */
export interface ChallengeLeaderboardState {
  type: 'challengeLeaderboard';
  /** Ranked over `scope`'s runs only. */
  tables: ChallengeLeaderboardTables;
  /** Which runs it ranks. Defaults to today, so a past event's results
   *  don't carry into the next one. */
  scope: LeaderboardScope;
  /** Whether history holds any challenge run at all — so match control can
   *  offer "All time" on a day with nothing yet. */
  anyRuns: boolean;
  /** Whether the scoreboard TVs show it between runs. Opt-in for the day of
   *  a speed challenge: history keeps old events' runs, so without this the
   *  TV would show a stale leaderboard on every ordinary practice day. */
  onTv: boolean;
}

export function isChallengeLeaderboardState(msg: unknown): msg is ChallengeLeaderboardState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ChallengeLeaderboardState).type === 'challengeLeaderboard';
}

/** The runs a leaderboard ranks: those since the field's local midnight, or
 *  every one in history. */
export type LeaderboardScope = 'today' | 'all';

/** Sent by match control to choose which runs the leaderboard ranks. */
export interface ChallengeLeaderboardScope {
  type: 'challengeLeaderboardScope';
  scope: LeaderboardScope;
}

export function isChallengeLeaderboardScope(msg: unknown): msg is ChallengeLeaderboardScope {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as ChallengeLeaderboardScope;
  return m.type === 'challengeLeaderboardScope' && (m.scope === 'today' || m.scope === 'all');
}

/** Sent by match control to show or hide the leaderboard on the TVs. */
export interface ChallengeLeaderboardOnTv {
  type: 'challengeLeaderboardOnTv';
  show: boolean;
}

export function isChallengeLeaderboardOnTv(msg: unknown): msg is ChallengeLeaderboardOnTv {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as ChallengeLeaderboardOnTv;
  return m.type === 'challengeLeaderboardOnTv' && typeof m.show === 'boolean';
}

/** HTTP body for POST /api/match-review — a human reviewer's final score for one alliance. */
export interface MatchReviewSubmission {
  matchId: string;
  alliance: Alliance;
  score: number;
  autoScore?: number;
  reviewer: string;
}

export function isMatchReviewSubmission(msg: unknown): msg is MatchReviewSubmission {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchReviewSubmission;
  if (typeof m.matchId !== 'string' || !m.matchId) return false;
  if (m.alliance !== 'red' && m.alliance !== 'blue') return false;
  if (typeof m.score !== 'number' || !Number.isFinite(m.score) || m.score < 0) return false;
  if (
    m.autoScore !== undefined &&
    (typeof m.autoScore !== 'number' || !Number.isFinite(m.autoScore) || m.autoScore < 0)
  )
    return false;
  if (typeof m.reviewer !== 'string' || !m.reviewer) return false;
  return true;
}

/** HTTP body for POST /api/match-review/recording — an external system registering
 *  the video-review page URL for a recorded match. */
export interface MatchRecordingRegistration {
  matchId: string;
  url: string;
}

export function isMatchRecordingRegistration(msg: unknown): msg is MatchRecordingRegistration {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as MatchRecordingRegistration;
  if (typeof m.matchId !== 'string' || !m.matchId) return false;
  if (typeof m.url !== 'string' || !/^https?:\/\//.test(m.url)) return false;
  return true;
}

/** Client → Server: clear match history. */
export interface ClearMatchHistory {
  type: 'clearMatchHistory';
}

export function isClearMatchHistory(msg: unknown): msg is ClearMatchHistory {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as ClearMatchHistory).type === 'clearMatchHistory';
}

// ── Field Usage Tracking ───────────────────────────────────────────

export interface UsageSession {
  team: number;
  station: StationName;
  startedAt: number;
  lastSeenAt: number;
  endedAt: number | null;
}

export interface UsageState {
  type: 'usageState';
  sessions: UsageSession[];
}

export function isUsageState(msg: unknown): msg is UsageState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as UsageState).type === 'usageState';
}

// ── Recording metadata (what was happening while a video ran) ──────

/** One robot telemetry sample kept alongside a recording. `t` is server
 *  epoch ms; the fields mirror TelemetryUpdate with the DS status flattened. */
export interface TelemetrySample {
  t: number;
  station: StationName;
  teamNumber?: number;
  batteryVoltage?: number;
  batteryVoltageMin?: number;
  rttMs?: number;
  lostPackets?: number;
  canUtil?: number;
  dsCpuPercent?: number;
  brownout?: boolean;
  enabled?: boolean;
  mode?: RobotMode;
  eStop?: boolean;
  aStop?: boolean;
  robotComms?: boolean;
  robotLinkRttMs?: number;
  robotLinkLossPct?: number;
  /** The rest is the field radio's word on the robot, in samples of its own
   *  whenever its status changes (about every 5 s). The numbers are only there
   *  while the robot is linked. */
  wifi?: 'unlinked' | 'linked' | ConnectionQuality;
  signalDbm?: number;
  noiseDbm?: number;
  bandwidthMbps?: number;
}

/** `metadata.json` written next to every recording (match or practice run):
 *  every score event the goal sensors reported for the window and the
 *  telemetry of every robot on the field during it. */
export interface RecordingMetadata {
  version: 1;
  kind: 'match' | 'practice';
  /** Directory name under the recordings root (match id or practice run id). */
  id: string;
  matchNumber?: number;
  startedAt: number;
  endedAt: number;
  teams: { station: string; teamNumber: number | null; alliance: string | null }[];
  /** Balls scored while the recording ran, as the scoring engine judged them. */
  scoreEvents: ProcessedScoreEvent[];
  telemetry: TelemetrySample[];
}

// ── Practice recording (record while enabled) ───────────────────────

/** How many seconds of footage to keep before the first enable and after
 *  the last disable of a practice run. */
export const PRACTICE_PAD_SECONDS = 3;

/** A recorded practice run: the field video from a few seconds before one
 *  robot was enabled outside a match to a few seconds after it was
 *  disabled. One robot, one clip — six robots running at once make six. */
export interface PracticeRunEntry {
  /** Directory name under the recordings root (`practice-…`). */
  id: string;
  station: StationName;
  teamNumber: number;
  /** Window the clip covers (enable − pad … disable + pad). */
  startedAt: number;
  endedAt: number;
  recordings: MatchRecording[];
  /** `metadata.json` (score events + telemetry) was written for this run. */
  hasMetadata?: boolean;
}

/** Capability token for one team's practice day (`/practice/<token>`). */
export interface PracticeDayToken {
  token: string;
  teamNumber: number;
  /** Local practice day, `YYYY-MM-DD` (a day rolls over at 04:00, not midnight). */
  day: string;
  createdAt: number;
  /** When the link was posted to the team's Slack contact, if it was. */
  slackPostedAt?: number;
  /** Set by older versions, which posted a note to the support channel when
   *  nobody in Slack claimed the team. No longer written or read. */
  noMembersNotedAt?: number;
}

/** Live practice-recording status, broadcast to internal clients. */
export interface PracticeRecordingState {
  type: 'practiceRecordingState';
  /** Teams that turned "record while enabled" off. Every other team records. */
  optOut: number[];
  /** ffmpeg is pulling the streams into the ring buffer (a recording team is on the field). */
  buffering: boolean;
  /** Robots being recorded right now, one run each. */
  activeRuns: { station: StationName; teamNumber: number; startedAt: number }[];
  /** Why practice recording can't work, when it can't (no streams, no ffmpeg). */
  unavailableReason?: string;
  /** Why clips are not being recorded right now though they could be:
   *  matches are being run (every match is recorded instead), or the disk is
   *  nearly full. */
  pausedReason?: string;
  /** Recent runs, newest last. */
  runs: PracticeRunEntry[];
}

export function isPracticeRecordingState(msg: unknown): msg is PracticeRecordingState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as PracticeRecordingState).type === 'practiceRecordingState';
}

/** Client → Server: a station page ticks/unticks "record while enabled" for its team. */
export interface SetPracticeRecording {
  type: 'setPracticeRecording';
  teamNumber: number;
  enabled: boolean;
}

export function isSetPracticeRecording(msg: unknown): msg is SetPracticeRecording {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SetPracticeRecording;
  return (
    m.type === 'setPracticeRecording' &&
    Number.isInteger(m.teamNumber) &&
    m.teamNumber > 0 &&
    typeof m.enabled === 'boolean'
  );
}

/** Client → Server: a station page asks for its team's link for today. The
 *  reply is a PracticeDayLink to that client only — tokens are never
 *  broadcast. */
export interface RequestPracticeDayLink {
  type: 'requestPracticeDayLink';
  teamNumber: number;
}

export function isRequestPracticeDayLink(msg: unknown): msg is RequestPracticeDayLink {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RequestPracticeDayLink;
  return m.type === 'requestPracticeDayLink' && Number.isInteger(m.teamNumber) && m.teamNumber > 0;
}

/** Server → one client: the team's practice-day link, or `token: null`
 *  when nothing has been recorded for that team today. */
export interface PracticeDayLink {
  type: 'practiceDayLink';
  teamNumber: number;
  /** A stand-in (99xx) robot linked to its real team today: the team whose
   *  link this is. */
  filedUnder?: number;
  day: string;
  token: string | null;
  /** Recordings (matches + runs) filed under the day so far. */
  count: number;
}

export function isPracticeDayLink(msg: unknown): msg is PracticeDayLink {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as PracticeDayLink).type === 'practiceDayLink';
}

/** What `/api/public/practice/<token>` returns: one team's practice day. */
export interface PublicPracticeDay {
  teamNumber: number;
  day: string;
  /** Human label for the day in the field's local time, e.g. "Fri, Sep 18". */
  dayLabel: string;
  /** Days match videos are kept before the sweep deletes them. */
  retentionDays: number;
  /** Days practice clips are kept — shorter than matches. */
  practiceRetentionDays: number;
  /** Everything in one zip (videos + metadata). */
  zipUrl: string;
  /** Rough size of that zip (sum of the files). */
  zipBytes: number;
  items: PublicPracticeItem[];
}

/** Where the action is inside one recording, for the list's activity strip:
 *  how many balls scored in each slice of the video, and when this team's
 *  robot was actually enabled. Small enough to ship with the listing (a
 *  couple of hundred numbers), so the strip needs no extra fetch. */
export interface RecordingActivity {
  /** Seconds of video each bin covers. */
  binSeconds: number;
  /** Balls that counted in each bin, per alliance. Both are `bins` long. */
  red: number[];
  blue: number[];
  /** Spans (seconds into the video) when this team's robot was enabled. */
  enabled: { from: number; to: number }[];
}

export interface PublicPracticeItem {
  kind: 'match' | 'practice';
  id: string;
  /** Match number for matches; run number within the day for practice. */
  number: number;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  /** Teams on the field during this recording (this one included). */
  teams: { station: string; teamNumber: number; alliance?: Alliance | null }[];
  /** Match result, for matches. */
  redScore?: number;
  blueScore?: number;
  /** Link to the match summary page, for matches. */
  summaryUrl?: string;
  /** Balls counted per alliance during the window, when metadata exists. */
  scored?: Record<Alliance, number>;
  /** Battery range seen for this team during the window, when telemetry was available. */
  battery?: { min: number; max: number };
  /** Scoring density and enabled spans across the video, when metadata exists. */
  activity?: RecordingActivity;
  recordings: {
    name: string;
    file: string;
    bytes: number;
    durationSeconds?: number;
    status: 'ok' | 'partial';
    url: string;
    downloadUrl: string;
  }[];
  /** Token-scoped URLs of the sidecars, when they exist. */
  metadataUrl?: string;
  telemetryCsvUrl?: string;
  scoresCsvUrl?: string;
}

// ── Recordings on disk (admin inventory + eviction) ────────────────

/** One directory under the recordings root, as the admin page lists it. */
export interface RecordingInventoryEntry {
  id: string;
  kind: 'match' | 'practice' | 'other';
  matchNumber?: number;
  startedAt?: number;
  endedAt?: number;
  /** Team numbers this recording is filed under. */
  teams: number[];
  bytes: number;
  /** Stream files that captured something (status ok/partial). */
  videos: number;
  /** The video files in this directory, so an admin can watch or download
   *  them. From the manifest when there is one; otherwise whatever `.mp4`s
   *  are on disk, so an interrupted recording is still reachable. */
  files: RecordingInventoryFile[];
  /** Which of `metadata.json` / `scores.csv` / `telemetry.csv` are present. */
  sidecars: string[];
  /** The match's public summary page token, when match history has one —
   *  joined in by the server so /recordings needs no history download. */
  shareToken?: string;
}

/** One video file inside a recording directory, as listed to an admin. */
export interface RecordingInventoryFile {
  /** Stream name from the recorder's config (`all-field`), or the file's
   *  own slug when there is no manifest to name it. */
  name: string;
  file: string;
  bytes: number;
  durationSeconds?: number;
  status: 'ok' | 'partial' | 'failed';
  /** Why the capture is partial or failed, when the manifest says. */
  error?: string;
}

/** Everything under the recordings root, sent to an admin on request. */
export interface RecordingsInventory {
  type: 'recordingsInventory';
  entries: RecordingInventoryEntry[];
  storage: RecordingStorage;
  usedBytes?: number;
  diskFreeBytes?: number;
  retentionDays: number;
  practiceRetentionDays: number;
  minFreeBytes: number;
  space: RecordingSpace;
  directory: string;
  scannedAt: number;
}

export function isRecordingsInventory(msg: unknown): msg is RecordingsInventory {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RecordingsInventory).type === 'recordingsInventory';
}

// ── Stand-in (99xx) team numbers linked to a real team ──────────────

/** Team numbers a team gives an extra robot so other software can tell its
 *  two `10.TE.AM.x` networks apart (5940's spare runs as 9940). */
export const STAND_IN_TEAM_MIN = 9900;
export const STAND_IN_TEAM_MAX = 9999;

export function isStandInTeam(team: number): boolean {
  return Number.isInteger(team) && team >= STAND_IN_TEAM_MIN && team <= STAND_IN_TEAM_MAX;
}

/** A real team number a stand-in can be linked to. */
export function isLinkableTeam(team: unknown): team is number {
  return typeof team === 'number' && Number.isInteger(team) && team > 0 && team <= 99999 && !isStandInTeam(team);
}

/**
 * How a link was made: `open` — the real team has no password; `login` — by
 * a device logged in as the real team; `auto` — the spare robot was enabled
 * with the real team's Wi-Fi passphrase (only for a team with no password);
 * `staff` — by an admin.
 */
export type TeamLinkVia = 'open' | 'login' | 'auto' | 'staff';

/** One practice day's link from a spare robot to its real team.
 *  `team: null` means someone unlinked it that day: keep it apart, and don't
 *  auto-link it again until tomorrow. */
export interface TeamLink {
  robotTeam: number;
  team: number | null;
  /** Practice day (`YYYY-MM-DD`, rolls over at 04:00 local). */
  day: string;
  at: number;
  via: TeamLinkVia | 'unlinked';
}

/** Server → all clients: the links (tombstones left out). `links` is today's;
 *  `earlier` holds past days', so match history can still say "5940 B". */
export interface TeamLinksState {
  type: 'teamLinksState';
  day: string;
  links: (TeamLink & { team: number })[];
  earlier: (TeamLink & { team: number })[];
}

export function isTeamLinksState(msg: unknown): msg is TeamLinksState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TeamLinksState).type === 'teamLinksState';
}

/** Client → Server: file a spare robot's day under its real team. Needs a
 *  login for each of the two that has a password. */
export interface LinkTeam {
  type: 'linkTeam';
  robotTeam: number;
  team: number;
}

export function isLinkTeam(msg: unknown): msg is LinkTeam {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as LinkTeam;
  return m.type === 'linkTeam' && isStandInTeam(m.robotTeam) && isLinkableTeam(m.team);
}

/** Client → Server: keep a spare robot's day apart again. Names the team it
 *  is linked to, whose login (if it has a password) it needs too. */
export interface UnlinkTeam {
  type: 'unlinkTeam';
  robotTeam: number;
  team: number;
}

export function isUnlinkTeam(msg: unknown): msg is UnlinkTeam {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as UnlinkTeam;
  return m.type === 'unlinkTeam' && isStandInTeam(m.robotTeam) && isLinkableTeam(m.team);
}

/** Server → the client that asked: the link was made. (A refusal comes back
 *  as the usual `{ error }`.) */
export interface TeamLinkResult {
  type: 'teamLinkResult';
  robotTeam: number;
  team: number;
  ok: boolean;
}

export function isTeamLinkResult(msg: unknown): msg is TeamLinkResult {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TeamLinkResult).type === 'teamLinkResult';
}

/**
 * How a robot is named on match pages: a spare linked to its team that day
 * reads "5940 B" (the next spare "5940 C"), everything else its own number.
 */
export function robotLabel(
  team: number,
  at: number,
  links: Pick<TeamLinksState, 'links' | 'earlier'> | null | undefined,
): string {
  if (!links || !isStandInTeam(team)) return String(team);
  const day = practiceDayOf(at);
  const all = [...links.links, ...links.earlier].filter(l => l.day === day);
  const link = all.find(l => l.robotTeam === team);
  if (!link) return String(team);
  const spares = all
    .filter(l => l.team === link.team)
    .map(l => l.robotTeam)
    .sort((a, b) => a - b);
  return `${link.team} ${String.fromCharCode(66 + spares.indexOf(team))}`;
}

// ── Topic subscriptions ─────────────────────────────────────────────

/**
 * States big or growing enough that only the pages using them should get
 * them: not sent on connect, and not broadcast to sockets that have not
 * subscribed. Each topic names the message type it carries.
 */
export const TOPIC_MESSAGE_TYPES = {
  matchHistory: 'matchHistoryState',
  practiceRecording: 'practiceRecordingState',
  usage: 'usageState',
  timelapse: 'timelapseState',
  savedTeams: 'savedTeamsState',
  /** The last ten minutes of chart data (src/timeline/store.ts): sent once,
   *  on subscribe. What follows comes from the ordinary live messages. */
  timeline: 'timelineSnapshot',
} as const;
export type Topic = keyof typeof TOPIC_MESSAGE_TYPES;

/** Topics that can be narrowed to some teams' entries. */
export const TEAM_FILTERED_TOPICS: readonly Topic[] = ['matchHistory', 'practiceRecording', 'savedTeams', 'timeline'];

/**
 * Start (or change) a subscription; the server answers with the current
 * state, then sends every change. `teams` narrows a team-filtered topic to
 * those teams' entries (a team page needs only its own matches); omitted
 * means everything. Re-sent after every reconnect.
 */
export interface SubscribeTopic {
  type: 'subscribe';
  topic: Topic;
  teams?: number[];
}

export function isSubscribeTopic(msg: unknown): msg is SubscribeTopic {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as SubscribeTopic;
  return (
    m.type === 'subscribe' &&
    typeof m.topic === 'string' &&
    Object.hasOwn(TOPIC_MESSAGE_TYPES, m.topic) &&
    (m.teams === undefined ||
      (Array.isArray(m.teams) && m.teams.length <= 32 && m.teams.every(t => Number.isInteger(t) && t > 0)))
  );
}

export interface UnsubscribeTopic {
  type: 'unsubscribe';
  topic: Topic;
}

export function isUnsubscribeTopic(msg: unknown): msg is UnsubscribeTopic {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as UnsubscribeTopic;
  return m.type === 'unsubscribe' && typeof m.topic === 'string' && Object.hasOwn(TOPIC_MESSAGE_TYPES, m.topic);
}

/** Admin asks for the inventory (it is scanned on demand, not broadcast). */
export interface RequestRecordingsInventory {
  type: 'requestRecordingsInventory';
}

export function isRequestRecordingsInventory(msg: unknown): msg is RequestRecordingsInventory {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RequestRecordingsInventory).type === 'requestRecordingsInventory';
}

/** Admin deletes one recording directory (match or practice run). */
export interface DeleteRecording {
  type: 'deleteRecording';
  id: string;
}

export function isDeleteRecording(msg: unknown): msg is DeleteRecording {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DeleteRecording;
  return m.type === 'deleteRecording' && typeof m.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(m.id);
}

/** Admin deletes every recording that started before `before` (epoch ms). */
export interface DeleteRecordingsBefore {
  type: 'deleteRecordingsBefore';
  before: number;
}

export function isDeleteRecordingsBefore(msg: unknown): msg is DeleteRecordingsBefore {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DeleteRecordingsBefore;
  return m.type === 'deleteRecordingsBefore' && Number.isFinite(m.before) && m.before > 0;
}

// ── Long-term timelapse state (admin) ───────────────────────────────

/** One archival frame that was taken (or attempted). */
export interface TimelapseFrameEntry {
  /** Local day, `YYYY-MM-DD`. */
  day: string;
  /** Scheduled time that produced it, `HH:MM`, or `manual`. */
  slot: string;
  at: number;
  /** One per enabled stream. `thumb` is a small copy of the same frame,
   *  written alongside it so a gallery does not have to load 3 MB a tile. */
  files: { stream: string; file: string; thumb?: string; bytes: number }[];
  /** Whether the pre/post actions ran, and what happened if they didn't. */
  lights: 'none' | 'ran' | 'skipped-field-in-use' | 'failed';
  lightsError?: string;
  error?: string;
}

/** One stretch of fast timelapse, from robots arriving to the field going quiet. */
export interface TimelapseSessionEntry {
  day: string;
  startedAt: number;
  endedAt?: number;
  stream: string;
  file: string;
  bytes: number;
  /** Seconds of field time this chunk covers (not its playback length). */
  coveredSeconds?: number;
}

export interface TimelapseState {
  type: 'timelapseState';
  enabled: boolean;
  /** Why nothing can be captured, when that is the case. */
  unavailableReason?: string;
  /** A fast-timelapse encoder is running right now. */
  capturing: boolean;
  /** Robots have been seen recently, so capture is wanted. */
  robotsPresent: boolean;
  /** Next scheduled archival frame (epoch ms), when one is scheduled. */
  nextDailyAt?: number;
  lastFrame?: TimelapseFrameEntry;
  recentFrames: TimelapseFrameEntry[];
  recentSessions: TimelapseSessionEntry[];
  /** Totals on disk, refreshed with the sweep. */
  frameCount: number;
  frameBytes: number;
  sessionBytes: number;
  renderBytes: number;
  directory: string;
  render?: TimelapseRenderState;
  /** Films built so far, newest first. */
  renders: TimelapseRenderFile[];
}

/** A finished film sitting in `renders/`. */
export interface TimelapseRenderFile {
  file: string;
  bytes: number;
  at: number;
}

export function isTimelapseState(msg: unknown): msg is TimelapseState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TimelapseState).type === 'timelapseState';
}

/** A film being built (or the last one built) from the archival frames. */
export interface TimelapseRenderState {
  status: 'running' | 'done' | 'failed';
  /** What it was built from. */
  source?: TimelapseSource;
  file?: string;
  bytes?: number;
  frames?: number;
  startedAt: number;
  finishedAt?: number;
  error?: string;
}

/** Admin takes an archival frame now, outside the schedule. */
export interface CaptureTimelapseFrame {
  type: 'captureTimelapseFrame';
  /** Run the light actions too (the point of a test capture). */
  withActions: boolean;
}

export function isCaptureTimelapseFrame(msg: unknown): msg is CaptureTimelapseFrame {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as CaptureTimelapseFrame;
  return m.type === 'captureTimelapseFrame' && typeof m.withActions === 'boolean';
}

/** What a film is built out of: the archival stills, or the chunks captured
 *  while robots were on the field. */
export type TimelapseSource = 'frames' | 'practice';

/** Admin builds a film from a date range. */
export interface RenderTimelapse {
  type: 'renderTimelapse';
  source: TimelapseSource;
  /** `YYYY-MM-DD`; omitted means "everything". */
  from?: string;
  to?: string;
  /** Frames per second of the finished film. */
  fps: number;
  /** Output height in pixels; the width follows the source aspect. */
  height: number;
  /** Which stream's frames to use (they are captured per stream). */
  stream?: string;
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function isRenderTimelapse(msg: unknown): msg is RenderTimelapse {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as RenderTimelapse;
  return (
    m.type === 'renderTimelapse' &&
    (m.source === 'frames' || m.source === 'practice') &&
    (m.from === undefined || isDay(m.from)) &&
    (m.to === undefined || isDay(m.to)) &&
    Number.isInteger(m.fps) &&
    m.fps >= 1 &&
    m.fps <= 60 &&
    Number.isInteger(m.height) &&
    m.height >= 240 &&
    m.height <= 2160 &&
    (m.stream === undefined || (typeof m.stream === 'string' && m.stream.length <= 60))
  );
}

/** Admin deletes a film that was built earlier. */
export interface DeleteTimelapseRender {
  type: 'deleteTimelapseRender';
  file: string;
}

export function isDeleteTimelapseRender(msg: unknown): msg is DeleteTimelapseRender {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as DeleteTimelapseRender;
  return m.type === 'deleteTimelapseRender' && typeof m.file === 'string' && /^[A-Za-z0-9._-]{1,120}$/.test(m.file);
}

/** Everything the timelapse has on disk for a range of days, scanned on
 *  demand (like the recordings inventory) rather than broadcast. */
export interface TimelapseDayListing {
  day: string;
  frames: { slot: string; at: number; stream: string; file: string; thumb?: string; bytes: number }[];
  practice: { file: string; stream: string; at: number; bytes: number }[];
}

export interface TimelapseListing {
  type: 'timelapseListing';
  /** Newest day first. */
  days: TimelapseDayListing[];
  scannedAt: number;
}

export function isTimelapseListing(msg: unknown): msg is TimelapseListing {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TimelapseListing).type === 'timelapseListing';
}

// ── The timelapse viewer's timeline (/timelapse) ─────────────────────

/** A stretch of time one robot was on the field (`robot`) or enabled
 *  (`enable`), from the field activity log. */
export interface FieldActivitySpan {
  kind: 'robot' | 'enable';
  team: number;
  station: StationName;
  start: number;
  end: number;
  /** Still going: `end` is "now". */
  open?: boolean;
}

/** A match, as the timeline draws it. */
export interface FieldActivityMatch {
  /** `matchId`, or `t<startedAt>` for entries from before match ids. */
  id: string;
  matchNumber: number;
  start: number;
  end: number;
  teams: { team: number; alliance: Alliance | null }[];
  red?: number;
  blue?: number;
  /** A speed-challenge run rather than a scored match. */
  challenge?: boolean;
}

/** A sheet of small frames from one chunk, for instant scrub previews:
 *  tile `i` is the frame at `i × interval` seconds into the chunk, laid out
 *  left to right, `cols` to a row. */
export interface TimelapseScrub {
  /** Path under `/api/timelapse/scrub/`. */
  file: string;
  cols: number;
  count: number;
  tileWidth: number;
  tileHeight: number;
  /** Seconds of the chunk's own playback between tiles. */
  interval: number;
}

/** One piece of the logical film: a chunk, placed on the wall clock. Media
 *  time maps linearly onto wall time between (`mediaStart`, `start`) and
 *  (`mediaEnd`, `end`). Overlapping chunks are trimmed so every moment is
 *  covered by one segment at most. */
export interface TimelapseSegment {
  /** Path under `/api/timelapse/active/`. */
  file: string;
  /** Captured live while robots were here, or made afterwards from a
   *  match recording (the live capture pauses for matches). */
  source: 'live' | 'match';
  start: number;
  end: number;
  mediaStart: number;
  mediaEnd: number;
  /** Still being written — its end is "now" and it has no scrub sheet yet. */
  capturing?: boolean;
  /** The chunk's timing was estimated rather than measured (it has not been
   *  finalized yet); it can be off by a few seconds of field time. */
  estimated?: boolean;
  scrub?: TimelapseScrub;
  /** Path under `/api/timelapse/proxy/` of the chunk's scrub copy: the same
   *  frames at the same times, smaller and with every frame a keyframe, so
   *  a seek decodes one frame instead of up to thirty. Dragged on; the full
   *  chunk takes over when the drag ends. */
  proxy?: string;
  matchId?: string;
}

export interface TimelapseTimeline {
  type: 'timelapseTimeline';
  from: number;
  to: number;
  now: number;
  /** Stream the segments and frames are for (by name), and the others that
   *  have footage in the range. */
  stream: string | null;
  streams: string[];
  segments: TimelapseSegment[];
  /** Archival stills in the range, for the gaps between segments. */
  frames: { at: number; file: string; thumb?: string }[];
  matches: FieldActivityMatch[];
  robots: FieldActivitySpan[];
  enables: FieldActivitySpan[];
  /** Robots and enables before this come from coarser records (radio-link
   *  sessions, practice runs) because the activity log did not exist yet. */
  activityLoggedSince?: number;
}

export function isTimelapseTimeline(msg: unknown): msg is TimelapseTimeline {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TimelapseTimeline).type === 'timelapseTimeline';
}

/** One practice day (04:00–04:00) that has something to watch. */
export interface TimelapseDaySummary {
  day: string;
  /** Field time covered by video, in seconds. */
  videoSeconds: number;
  segments: number;
  frames: number;
  firstAt: number;
  lastAt: number;
}

export interface TimelapseDays {
  type: 'timelapseDays';
  /** Oldest first. */
  days: TimelapseDaySummary[];
}

/** Admin asks pFMS to reach Home Assistant and list its lights, to fill the
 *  entity picker and prove the token works. The token may be omitted, in
 *  which case the stored one is used. */
export interface TestTimelapseLights {
  type: 'testTimelapseLights';
  baseUrl: string;
  token?: string;
}

export function isTestTimelapseLights(msg: unknown): msg is TestTimelapseLights {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as TestTimelapseLights;
  return (
    m.type === 'testTimelapseLights' &&
    typeof m.baseUrl === 'string' &&
    /^https?:\/\/[^\s]+$/.test(m.baseUrl) &&
    m.baseUrl.length <= 300 &&
    (m.token === undefined || (typeof m.token === 'string' && m.token.length <= 2000))
  );
}

/** One light Home Assistant knows about, for the picker. */
export interface TimelapseLightEntity {
  entityId: string;
  name: string;
  state: string;
  /** Members, when this is a group. Picking a group is fine; pFMS expands it. */
  members?: string[];
}

export interface TimelapseLightsProbe {
  type: 'timelapseLightsProbe';
  ok: boolean;
  error?: string;
  /** Home Assistant version, when it answered. */
  version?: string;
  lights: TimelapseLightEntity[];
}

export function isTimelapseLightsProbe(msg: unknown): msg is TimelapseLightsProbe {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TimelapseLightsProbe).type === 'timelapseLightsProbe';
}

// ── Match queue ─────────────────────────────────────────────────────

/** Robots per alliance a match is formed with. The match manager picks it
 *  per match: 1v1 for demos, 2v2 early in the day, 3v3 once everything
 *  works. Nothing in the engine cares; it only caps each alliance at 3. */
export type QueueShape = { red: number; blue: number };

export function isQueueShape(v: unknown): v is QueueShape {
  if (typeof v !== 'object' || !v) return false;
  const s = v as QueueShape;
  const ok = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 3;
  return ok(s.red) && ok(s.blue) && s.red + s.blue > 0;
}

export type QueueEntryStatus = 'queued' | 'onDeck' | 'playing' | 'played' | 'skipped';

/** One upcoming (or past) match in the queue. Teams are team numbers; the
 *  robots and stations are worked out when the match is set up. */
export type QueueEntry = {
  id: string;
  /** Display number, given once and kept through reorders. */
  number: number;
  /** Where it came from: the pre-made schedule, the fill line, or typed in. */
  source: 'schedule' | 'line' | 'manual';
  /** Epoch ms, schedule entries only. */
  scheduledAt?: number;
  red: number[];
  blue: number[];
  status: QueueEntryStatus;
  /** When it went on deck, for the no-show clock. */
  onDeckAt?: number;
  /** The match it was played as (MatchState.matchId). */
  matchId?: string;
  notes?: string;
};

/** A team waiting in the fill line, in the order they asked. */
export type LineEntry = { team: number; joinedAt: number; alliance?: Alliance };

/** Who may add a team to the line or take one off it:
 *  - `anyone`: whoever has a page open, for any team;
 *  - `team`: a team with a password must be logged in; one without is open;
 *  - `staff`: only whoever runs the queue. */
export type LineAccess = 'anyone' | 'team' | 'staff';
export const LINE_ACCESS: readonly LineAccess[] = ['anyone', 'team', 'staff'];

export function isLineAccess(v: unknown): v is LineAccess {
  return LINE_ACCESS.includes(v as LineAccess);
}

export type QueueSettings = {
  /** Teams may join the line from /line or their own page. */
  lineOpen: boolean;
  lineAccess: LineAccess;
  /** Show the queue to phones that aren't on the field network, and let them
   *  join the line. Off: the queue stays on site. */
  online: boolean;
  /** Default shape when forming a match from the line. */
  shape: QueueShape;
  /** Minutes a team on deck gets before it counts as a no-show; null = never. */
  noShowMinutes: number | null;
  /** Form a match from the line even with fewer robots than the shape asks for. */
  allowShort: boolean;
};

/** Everything a client needs to show the queue. Public-safe: team numbers
 *  and positions only. */
export type QueueState = {
  type: 'queueState';
  entries: QueueEntry[];
  line: LineEntry[];
  settings: QueueSettings;
  /** Teams of the on-deck match whose no-show clock has run out with no
   *  robot on the field and no join. */
  noShows?: number[];
};

export function isQueueState(msg: unknown): msg is QueueState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as QueueState).type === 'queueState';
}

/** Sent instead of the queue to a page that is not on the field network (the
 *  internet, or another site's page) unless the queue is `online`, so the page
 *  can say so rather than wait for it. */
export interface QueueOffSite {
  type: 'queueOffSite';
}

export function isQueueOffSite(msg: unknown): msg is QueueOffSite {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as QueueOffSite).type === 'queueOffSite';
}

/** The Wi-Fi a team's phone can join, for the QR code on the tablet by the
 *  door. Sent to pages on the field network only. */
export interface GuestWifi {
  ssid: string;
  /** Empty for an open network. */
  password: string;
}

export interface GuestWifiState {
  type: 'guestWifiState';
  wifi: GuestWifi | null;
}

export function isGuestWifiState(msg: unknown): msg is GuestWifiState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as GuestWifiState).type === 'guestWifiState';
}

export function isGuestWifi(v: unknown): v is GuestWifi {
  if (typeof v !== 'object' || !v) return false;
  const w = v as GuestWifi;
  // 802.11: a name is 1-32 bytes, a passphrase 8-63 characters
  return (
    typeof w.ssid === 'string' &&
    w.ssid.length > 0 &&
    new TextEncoder().encode(w.ssid).length <= 32 &&
    typeof w.password === 'string' &&
    (w.password === '' || (w.password.length >= 8 && w.password.length <= 63))
  );
}

/** FRC team numbers have at most five digits. */
export const MAX_TEAM_NUMBER = 99_999;
const isTeamNumber = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
const isTeamList = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 3 && v.every(isTeamNumber);

/** A team joins the fill line from /line or its own page. Who may is
 *  `QueueSettings.lineAccess`. */
export type QueueJoinLine = { type: 'queueJoinLine'; team: number; alliance?: Alliance };
export type QueueLeaveLine = { type: 'queueLeaveLine'; team: number };

export function isQueueJoinLine(msg: unknown): msg is QueueJoinLine {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as QueueJoinLine;
  return (
    m.type === 'queueJoinLine' &&
    isTeamNumber(m.team) &&
    m.team <= MAX_TEAM_NUMBER &&
    (m.alliance === undefined || m.alliance === 'red' || m.alliance === 'blue')
  );
}

export function isQueueLeaveLine(msg: unknown): msg is QueueLeaveLine {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as QueueLeaveLine;
  return m.type === 'queueLeaveLine' && isTeamNumber(m.team);
}

/** What the queue manager does from /queue and /match. Admin-gated. */
export type QueueAdmin =
  | { type: 'queueAdd'; red: number[]; blue: number[]; scheduledAt?: number; notes?: string; atFront?: boolean }
  | { type: 'queueUpdate'; id: string; red?: number[]; blue?: number[]; scheduledAt?: number | null; notes?: string }
  | { type: 'queueRemove'; id: string }
  | { type: 'queueReorder'; ids: string[] }
  | { type: 'queueSkip'; id: string }
  | { type: 'queueRequeue'; id: string }
  | { type: 'queueForm'; shape?: QueueShape; allowShort?: boolean }
  | { type: 'queueSettings'; settings: Partial<QueueSettings> }
  | { type: 'queueGuestWifi'; wifi: GuestWifi | null }
  | { type: 'queueLineRemove'; team: number }
  | { type: 'queueLineMove'; team: number; index: number }
  | { type: 'queueReplaceTeam'; id: string; team: number }
  | { type: 'queueSetupNext'; id?: string; mode: 'all' | 'wifi' | 'match' }
  | { type: 'queueClear'; played?: boolean }
  | {
      type: 'queueImport';
      /** A generated or pasted schedule, in order. */
      entries: { red: number[]; blue: number[]; scheduledAt?: number; notes?: string }[];
      /** Drop the queued and skipped entries first. */
      replace?: boolean;
    };

export function isQueueAdmin(msg: unknown): msg is QueueAdmin {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as QueueAdmin;
  switch (m.type) {
    case 'queueAdd':
      return (
        isTeamList(m.red) &&
        isTeamList(m.blue) &&
        (m.scheduledAt === undefined || typeof m.scheduledAt === 'number') &&
        (m.notes === undefined || typeof m.notes === 'string') &&
        (m.atFront === undefined || typeof m.atFront === 'boolean')
      );
    case 'queueUpdate':
      return (
        typeof m.id === 'string' &&
        (m.red === undefined || isTeamList(m.red)) &&
        (m.blue === undefined || isTeamList(m.blue)) &&
        (m.scheduledAt === undefined || m.scheduledAt === null || typeof m.scheduledAt === 'number') &&
        (m.notes === undefined || typeof m.notes === 'string')
      );
    case 'queueRemove':
    case 'queueSkip':
    case 'queueRequeue':
      return typeof m.id === 'string';
    case 'queueReorder':
      return Array.isArray(m.ids) && m.ids.every(id => typeof id === 'string');
    case 'queueForm':
      return (
        (m.shape === undefined || isQueueShape(m.shape)) &&
        (m.allowShort === undefined || typeof m.allowShort === 'boolean')
      );
    case 'queueSettings': {
      if (typeof m.settings !== 'object' || !m.settings) return false;
      const s = m.settings;
      return (
        (s.lineOpen === undefined || typeof s.lineOpen === 'boolean') &&
        (s.lineAccess === undefined || isLineAccess(s.lineAccess)) &&
        (s.online === undefined || typeof s.online === 'boolean') &&
        (s.shape === undefined || isQueueShape(s.shape)) &&
        (s.noShowMinutes === undefined ||
          s.noShowMinutes === null ||
          (typeof s.noShowMinutes === 'number' && s.noShowMinutes > 0)) &&
        (s.allowShort === undefined || typeof s.allowShort === 'boolean')
      );
    }
    case 'queueGuestWifi':
      return m.wifi === null || isGuestWifi(m.wifi);
    case 'queueLineRemove':
      return isTeamNumber(m.team);
    case 'queueLineMove':
      return isTeamNumber(m.team) && typeof m.index === 'number' && Number.isInteger(m.index) && m.index >= 0;
    case 'queueReplaceTeam':
      return typeof m.id === 'string' && isTeamNumber(m.team);
    case 'queueSetupNext':
      return (
        (m.id === undefined || typeof m.id === 'string') &&
        (m.mode === 'all' || m.mode === 'wifi' || m.mode === 'match')
      );
    case 'queueClear':
      return m.played === undefined || typeof m.played === 'boolean';
    case 'queueImport':
      return (
        Array.isArray(m.entries) &&
        m.entries.length <= 500 &&
        m.entries.every(
          e =>
            typeof e === 'object' &&
            !!e &&
            isTeamList(e.red) &&
            isTeamList(e.blue) &&
            (e.scheduledAt === undefined || typeof e.scheduledAt === 'number') &&
            (e.notes === undefined || typeof e.notes === 'string'),
        ) &&
        (m.replace === undefined || typeof m.replace === 'boolean')
      );
    default:
      return false;
  }
}

// ── Team preferences: nudges and push ───────────────────────────────

/** How a team wants to hear that it is next up, on deck, or being waited
 *  for. The page banner is always on; Slack and push are opt-in per team. */
export type NudgeChannels = { banner: boolean; slack: boolean; push: boolean };

/** A browser's push subscription, as PushSubscription.toJSON() gives it. */
export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export function isPushSubscriptionInput(v: unknown): v is PushSubscriptionInput {
  if (typeof v !== 'object' || !v) return false;
  const s = v as PushSubscriptionInput;
  return (
    typeof s.endpoint === 'string' &&
    /^https:\/\//.test(s.endpoint) &&
    typeof s.keys === 'object' &&
    !!s.keys &&
    typeof s.keys.p256dh === 'string' &&
    typeof s.keys.auth === 'string'
  );
}

const isNudgePatch = (v: unknown): v is Partial<NudgeChannels> =>
  typeof v === 'object' &&
  !!v &&
  (['banner', 'slack', 'push'] as const).every(k => {
    const val = (v as Record<string, unknown>)[k];
    return val === undefined || typeof val === 'boolean';
  });

export type TeamPrefsGet = { type: 'teamPrefsGet'; team: number };
export type TeamPrefsSet = { type: 'teamPrefsSet'; team: number; nudge: Partial<NudgeChannels> };
export type PushSubscribe = {
  type: 'pushSubscribe';
  team: number;
  subscription: PushSubscriptionInput;
  label?: string;
};
export type PushUnsubscribe = { type: 'pushUnsubscribe'; team: number; endpoint: string };
export type PushTest = { type: 'pushTest'; team: number };

export function isTeamPrefsGet(msg: unknown): msg is TeamPrefsGet {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as TeamPrefsGet;
  return m.type === 'teamPrefsGet' && isTeamNumber(m.team);
}

export function isTeamPrefsSet(msg: unknown): msg is TeamPrefsSet {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as TeamPrefsSet;
  return m.type === 'teamPrefsSet' && isTeamNumber(m.team) && isNudgePatch(m.nudge);
}

export function isPushSubscribe(msg: unknown): msg is PushSubscribe {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as PushSubscribe;
  return (
    m.type === 'pushSubscribe' &&
    isTeamNumber(m.team) &&
    isPushSubscriptionInput(m.subscription) &&
    (m.label === undefined || (typeof m.label === 'string' && m.label.length <= 80))
  );
}

export function isPushUnsubscribe(msg: unknown): msg is PushUnsubscribe {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as PushUnsubscribe;
  return m.type === 'pushUnsubscribe' && isTeamNumber(m.team) && typeof m.endpoint === 'string';
}

export function isPushTest(msg: unknown): msg is PushTest {
  if (typeof msg !== 'object' || !msg) return false;
  const m = msg as PushTest;
  return m.type === 'pushTest' && isTeamNumber(m.team);
}

/** A team's preferences, sent to the asking client only. */
export type TeamPrefsState = {
  type: 'teamPrefsState';
  team: number;
  nudge: NudgeChannels;
  /** Devices subscribed for push (endpoints are opaque to the client but
   *  let it tell "this device" from the others). */
  pushDevices: { endpoint: string; label?: string; addedAt: number }[];
  /** Present when the server can send pushes; what the browser subscribes with. */
  vapidPublicKey?: string;
  /** Slack is connected, so a Slack DM nudge can actually go somewhere. */
  slackAvailable: boolean;
};

export function isTeamPrefsState(msg: unknown): msg is TeamPrefsState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as TeamPrefsState).type === 'teamPrefsState';
}

// ── Team logins (src/teamAuth.ts) ───────────────────────────────────

/** What anyone may know about a team's login. Broadcast to every page. */
export interface TeamAuthPublicStatus {
  passwordSet: boolean;
  /** Only the team's logged-in laptops reach its robots. */
  lock: boolean;
  devices: number;
}

/** Every team with a password, keyed by team number. Teams without one are
 *  absent. Sent on connecting and after any change. */
export interface TeamAuthStatusMessage {
  type: 'teamAuthStatus';
  teams: Record<number, TeamAuthPublicStatus>;
  /** The field only lets a team's logged-in laptops reach its robots. */
  loginRequired: boolean;
}

export function isTeamAuthStatusMessage(msg: unknown): msg is TeamAuthStatusMessage {
  const m = msg as TeamAuthStatusMessage;
  return m?.type === 'teamAuthStatus' && typeof m.teams === 'object' && m.teams !== null;
}

/** A team page presents the token its login cookie holds (see
 *  src/teamAuthApi.ts), so this socket may change the team's settings. */
export interface TeamAuthPresent {
  type: 'teamAuth';
  team: number;
  token: string;
}

export function isTeamAuthPresent(msg: unknown): msg is TeamAuthPresent {
  const m = msg as TeamAuthPresent;
  return m?.type === 'teamAuth' && isTeamNumber(m.team) && typeof m.token === 'string' && m.token.length <= 128;
}

export interface TeamAuthResult {
  type: 'teamAuthResult';
  team: number;
  loggedIn: boolean;
}

export function isTeamAuthResult(msg: unknown): msg is TeamAuthResult {
  const m = msg as TeamAuthResult;
  return m?.type === 'teamAuthResult' && typeof m.team === 'number' && typeof m.loggedIn === 'boolean';
}

/** /admin's view: every team with a password, and its devices. */
export interface TeamAuthAdminState {
  type: 'teamAuthAdmin';
  /** The `teamLoginRequired` setting. */
  loginRequired: boolean;
  /** Whether the field has an admin passphrase. Requiring logins means little
   *  while anyone can undo it from this page. */
  passphraseSet: boolean;
  /** Teams on a station with no password: nobody reaches their robots while
   *  logins are required. */
  needPassword: number[];
  /** Spare robots (99xx) on a station that aren't linked to a team: the same. */
  unlinkedSpares: number[];
  teams: {
    team: number;
    lock: boolean;
    devices: {
      id: string;
      name: string;
      createdAt: number;
      lastSeenAt: number;
      address?: string;
      addressSeenAt?: number;
    }[];
  }[];
  /** Teams with a password that are here now: on a station, or someone
   *  asked about their login in the last few hours. Newest first. */
  hereNow: number[];
  /** Devices asking to be let in without the password, oldest first. */
  requests: {
    id: string;
    team: number;
    deviceName: string;
    address: string;
    note?: string;
    createdAt: number;
  }[];
  /** How long a laptop stays let through with no traffic, in ms. */
  idleMs: number;
  /** Whether this field can lock networks at all (it manages the VLANs). */
  lockAvailable: boolean;
  /** Where "Forgot password" goes besides Slack: admin devices with push. */
  pushDevices: { endpoint: string; label?: string; addedAt: number }[];
  /** For subscribing this device. Absent when push isn't available. */
  vapidPublicKey?: string;
  /** Whether the Slack support channel is set up. */
  slackConfigured: boolean;
}

/** /admin: send this device the team password alerts. */
export interface AdminPushSubscribe {
  type: 'adminPushSubscribe';
  subscription: PushSubscriptionInput;
  label?: string;
}

export function isAdminPushSubscribe(msg: unknown): msg is AdminPushSubscribe {
  const m = msg as AdminPushSubscribe;
  return (
    m?.type === 'adminPushSubscribe' &&
    isPushSubscriptionInput(m.subscription) &&
    (m.label === undefined || (typeof m.label === 'string' && m.label.length <= 80))
  );
}

export interface AdminPushUnsubscribe {
  type: 'adminPushUnsubscribe';
  endpoint: string;
}

export function isAdminPushUnsubscribe(msg: unknown): msg is AdminPushUnsubscribe {
  const m = msg as AdminPushUnsubscribe;
  return m?.type === 'adminPushUnsubscribe' && typeof m.endpoint === 'string';
}

export function isTeamAuthAdminState(msg: unknown): msg is TeamAuthAdminState {
  const m = msg as TeamAuthAdminState;
  return m?.type === 'teamAuthAdmin' && Array.isArray(m.teams);
}

export interface TeamAuthAdminGet {
  type: 'teamAuthAdminGet';
}

export function isTeamAuthAdminGet(msg: unknown): msg is TeamAuthAdminGet {
  return (msg as TeamAuthAdminGet)?.type === 'teamAuthAdminGet';
}

/** /admin: forget a team's password, devices and lock. */
export interface TeamAuthReset {
  type: 'teamAuthReset';
  team: number;
}

export function isTeamAuthReset(msg: unknown): msg is TeamAuthReset {
  const m = msg as TeamAuthReset;
  return m?.type === 'teamAuthReset' && isTeamNumber(m.team);
}

/** /admin: make a new password for a team, to be told to it in person. Signs
 *  every device of the team out. */
export interface TeamAuthIssue {
  type: 'teamAuthIssue';
  team: number;
}

export function isTeamAuthIssue(msg: unknown): msg is TeamAuthIssue {
  const m = msg as TeamAuthIssue;
  return m?.type === 'teamAuthIssue' && isTeamNumber(m.team);
}

/** Server → the admin who asked, once: the password it made. */
export interface TeamAuthIssued {
  type: 'teamAuthIssued';
  team: number;
  password: string;
}

export function isTeamAuthIssued(msg: unknown): msg is TeamAuthIssued {
  const m = msg as TeamAuthIssued;
  return m?.type === 'teamAuthIssued' && typeof m.team === 'number' && typeof m.password === 'string';
}

/** /admin: sign one of a team's devices out. */
export interface TeamAuthRevokeDevice {
  type: 'teamAuthRevokeDevice';
  team: number;
  deviceId: string;
}

export function isTeamAuthRevokeDevice(msg: unknown): msg is TeamAuthRevokeDevice {
  const m = msg as TeamAuthRevokeDevice;
  return m?.type === 'teamAuthRevokeDevice' && isTeamNumber(m.team) && typeof m.deviceId === 'string';
}

/** /admin: let a device in that asked without the password, or turn it away. */
export interface TeamAuthDecide {
  type: 'teamAuthDecide';
  id: string;
  approve: boolean;
}

export function isTeamAuthDecide(msg: unknown): msg is TeamAuthDecide {
  const m = msg as TeamAuthDecide;
  return m?.type === 'teamAuthDecide' && typeof m.id === 'string' && typeof m.approve === 'boolean';
}

/** /admin: turn a team's network lock off (or back on). */
export interface TeamAuthSetLock {
  type: 'teamAuthSetLock';
  team: number;
  lock: boolean;
}

export function isTeamAuthSetLock(msg: unknown): msg is TeamAuthSetLock {
  const m = msg as TeamAuthSetLock;
  return m?.type === 'teamAuthSetLock' && isTeamNumber(m.team) && typeof m.lock === 'boolean';
}

/** One station a radio reconfigure changes: the robot it had (`from`) and
 *  the one it will have (`to`). Either may be absent — a robot joining an
 *  empty station has no `from`; one leaving has no `to`. SSIDs only: this
 *  goes to the public scoreboard socket. */
export interface ReconfigureStationChange {
  station: StationName;
  from?: string;
  to?: string;
}

/** Whether the field radio is reconfiguring right now, and what it changes.
 *  Public: the scoreboard TVs show it to the teams waiting on their robots. */
export interface RadioReconfigureState {
  type: 'radioReconfigure';
  active: boolean;
  /** Server epoch ms the configuration was sent to the radio. Set while active. */
  since?: number;
  /** How long a reconfigure takes on this radio, ms: the median of recent
   *  ones, or a default before there are any. */
  expectedMs: number;
  /** Stations whose robot changes. Empty when it only re-applies what the
   *  radio should already have (after a radio reboot, a settings change). */
  changes: ReconfigureStationChange[];
}

export function isRadioReconfigureState(msg: unknown): msg is RadioReconfigureState {
  if (typeof msg !== 'object' || !msg) return false;
  return (msg as RadioReconfigureState).type === 'radioReconfigure';
}

/** The match info a robot's code received, read from its NetworkTables `/FMSInfo/`. */
export interface RobotFmsInfo {
  eventName?: string;
  /** 0 none, 1 practice, 2 qualification, 3 elimination (WPILib MatchType). */
  matchType?: number;
  matchNumber?: number;
  replayNumber?: number;
  isRedAlliance?: boolean;
  stationNumber?: number;
  /** The DS control word bits as the robot saw them (enabled, auto, test, e-stop, FMS, DS attached). */
  controlData?: number;
  gameMessage?: string;
}

/** What pFMS read from a robot's NetworkTables server (src/robotNt.ts). */
export interface RobotNtReading {
  station: StationName;
  team: number;
  /** The roboRIO address read, 10.TE.AM.2. */
  ip: string;
  /** When it was read (ms since epoch). */
  at: number;
  /**
   * `running`: the NT server answered, so robot code is up. `not running`: the
   * roboRIO refused the connection (up, but no robot program). `unreachable`:
   * no answer at all.
   */
  code: 'running' | 'not running' | 'unreachable';
  /** Why the reading is partial or failed. */
  error?: string;
  /** Other NT clients (dashboards, tools) connected to the robot, by name and address. */
  clients?: { name: string; address: string }[];
  fms?: RobotFmsInfo;
}

/** A robot camera shown on the scoreboard TVs (the main display). */
export interface MainDisplayCamera {
  station: StationName;
  team: number;
  ip: string;
  port: number;
  /** When it went up (ms since epoch). */
  since: number;
}

/** Broadcast: what the main display shows over the scoreboard, if anything. On site only. */
export interface MainDisplayCameraState {
  type: 'mainDisplayCamera';
  camera: MainDisplayCamera | null;
}
export function isMainDisplayCameraState(msg: unknown): msg is MainDisplayCameraState {
  if (!msg || typeof msg !== 'object') return false;
  return (msg as MainDisplayCameraState).type === 'mainDisplayCamera';
}

/** Staff: put a robot camera on the main display, or take it down (`camera: null`). */
export interface MainDisplayCameraSet {
  type: 'mainDisplayCameraSet';
  camera: { station: StationName; ip: string; port: number } | null;
}
export function isMainDisplayCameraSet(msg: unknown): msg is MainDisplayCameraSet {
  if (!msg || typeof msg !== 'object') return false;
  return (msg as MainDisplayCameraSet).type === 'mainDisplayCameraSet';
}
