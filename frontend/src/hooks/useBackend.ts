import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { jsonEqual } from '../utils/jsonEqual';
import { StopDelivery, type StopPress } from '../utils/stopDelivery';
import { IS_DISPLAY } from '../utils/display';
import {
  Alliance,
  ApiKeyCreated,
  ApiKeyState,
  AppLogMessage,
  InternetToggle,
  MatchConfig,
  MatchState,
  MdnsActivity,
  NetworkStats,
  SavedTeamsState,
  TeamLinkResult,
  TeamLinksState,
  isStandInTeam,
  robotLabel,
  isTeamLinkResult,
  isTeamLinksState,
  SubnetScanResults,
  TeamCheckResults,
  TelemetryUpdate,
  isApiKeyCreated,
  isApiKeyState,
  isAppLogMessage,
  isMatchState,
  isMdnsActivity,
  isNetworkStats,
  isSavedTeamsState,
  isSubnetScanResults,
  isTeamCheckResults,
  isTelemetryUpdate,
  isRoutePreferenceState,
  isPendingCommitState,
  isLastLinkedState,
  isServerInfo,
  isPortBridgeState,
  isRobotTestState,
  isStationTestState,
  isFirmwareUpdateProgress,
  isRadioConfigureProgress,
  isScoreState,
  isStopCast,
  isCastReceiverList,
  isCastReceiverSwap,
  isCastReceiverMute,
  isCastReceiverChecks,
  isCastReceiverView,
  isPlayGetReady,
  isMainDisplayCameraState,
  isSupportState,
  isSupportChatIncoming,
  isAdminAuthResult,
  isOperatorAuthResult,
  isOperatorDevicesState,
  isOperatorPairing,
  isSlackConfigState,
  isSetupProbeState,
  isSetupConfigState,
  isGameCatalogState,
  isGameActionResult,
  type GameCatalogState,
  type GameActionResult,
  isAudioDeviceState,
  AudioDeviceState,
  isMatchHistoryState,
  MatchHistoryState,
  Topic,
  isMatchRecordingState,
  isTimelapseState,
  isTimelapseLightsProbe,
  MatchRecordingState,
  TimelapseState,
  TimelapseListing,
  TimelapseTimeline,
  TimelapseDays,
  TimelapseLightsProbe,
  RenderTimelapse,
  isRecordingStreamTestResult,
  RecordingStreamTestResult,
  isPracticeRecordingState,
  PracticeRecordingState,
  isPracticeDayLink,
  PracticeDayLink,
  isRecordingsInventory,
  RecordingsInventory,
  isUsageState,
  UsageState,
  isDriveSessionState,
  DriveSessionState,
  isHostnamesState,
  isDsClientState,
  type DsClientState,
  HostnamesState,
  isRobotWifiScanState,
  RobotWifiScanState,
  isSixGhzWatchState,
  SixGhzWatchState,
  isSelfUpdateStatus,
  SelfUpdateStatus,
  isWifiCardsState,
  WifiCardsState,
  RobotWifiTest,
  WifiTestJoin,
  isExternalAccessState,
  isExternalAccessTokenCreated,
  ExternalAccessState,
  ExternalAccessTokenCreated,
  CastReceiverList,
  CastReceiverRegister,
  CastReceiverSwap,
  CastReceiverMute,
  CastReceiverChecks,
  CastReceiverView,
  type ScoreboardView,
  PlayGetReady,
  type MainDisplayCamera,
  type MainDisplayCameraSet,
  StopCast,
  RoutePreferenceState,
  RobotTestState,
  StationTestModeRequest,
  StationTestModeStop,
  StationTestState,
  ScoreState,
  FirmwareUpdateProgress,
  FirmwareUpdateRequest,
  RadioConfigureRequest,
  RadioConfigureProgress,
  PendingCommitState,
  LastLinkedState,
  ServerInfo,
  PortBridgeState,
  PortBridgeRequest,
  RoutePreferenceMsg,
  DriveAction,
  RunTeamChecks,
  StaffRole,
  StationName,
  StationUpdate,
  StatusEntry,
  SupportState,
  SupportChatMessage,
  SupportMetadata,
  AdminAuthResult,
  OperatorAuthResult,
  OperatorDevicesState,
  OperatorPairing,
  SlackConfigState,
  SetupProbeState,
  SetupConfigState,
  SetupSettings,
  SetupStepId,
  StagedStationChange,
  QueueState,
  StationChecksState,
  RobotDropoutsState,
  RobotEStopsState,
  QueueAdmin,
  isQueueState,
  isQueueOffSite,
  isGuestWifiState,
  type GuestWifi,
  isHostToolsInstallState,
  isKioskState,
  type HostToolsInstallState,
  type KioskBrowserId,
  type KioskState,
  isSystemdServiceInstallResult,
  isProblemsState,
  type ProblemsState,
  type ResolveProblem,
  type SystemdServiceInstallResult,
  isChallengeLeaderboardState,
  type ChallengeLeaderboardOnTv,
  type ChallengeLeaderboardScope,
  type LeaderboardScope,
  type ChallengeLeaderboardTables,
  isStationChecksState,
  isRobotDropoutsState,
  isRobotEStopsState,
  TeamPrefsState,
  isTeamPrefsState,
  NudgeChannels,
  PushSubscriptionInput,
  type TeamAuthPublicStatus,
  type TeamAuthAdminState,
  isTeamAuthStatusMessage,
  isTeamAuthResult,
  isTeamAuthIssued,
  type TeamAuthIssued,
  isTeamAuthAdminState,
  isRadioReconfigureState,
  type RadioReconfigureState,
} from '../../../src/types';
import { isTimelineSnapshot, type TimelineSnapshot } from '../../../src/timeline/store';
import { Message as RadioMessage } from 'syslog-server';

/** Set once this tab has said a hostname match with a Driver Station is a
 *  coincidence. */
const NOT_A_DS_KEY = 'pfms-not-a-ds';

/** Where an admin login's session token is kept (set by AdminAuthGate). */
export const ADMIN_TOKEN_KEY = 'pfms-admin-token';

/** Where this device's operator token is kept. It doesn't expire: a device
 *  stays logged in until it is signed out, so no login lands mid-match. */
const OPERATOR_TOKEN_KEY = 'pfms-operator-token';

/** For a new passphrase; an older, shorter one still logs in. As in src/adminAuth.ts. */
export const MIN_PASSPHRASE_LENGTH = 12;

/** This page's logins, for the staff HTTP API (src/staffHttp.ts). */
export function staffAuthHeaders(): Record<string, string> {
  const admin = localStorage.getItem(ADMIN_TOKEN_KEY);
  const operator = localStorage.getItem(OPERATOR_TOKEN_KEY);
  return {
    ...(admin ? { 'X-Pfms-Admin-Token': admin } : {}),
    ...(operator ? { 'X-Pfms-Operator-Token': operator } : {}),
  };
}

/** A QR code from "Add a device" opens the page with `#pair=<secret>`. The
 *  fragment never reaches a server or its logs. Taken off the URL straight
 *  away, so it isn't left in the history or copied along with a link. */
function takePairingSecret(): string | null {
  const match = /^#pair=([\w-]+)$/.exec(window.location.hash);
  if (!match) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return match[1];
}

/** A rough name for this device, until an admin sees it in the device list. */
function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = ['iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux'].find(d => ua.includes(d));
  return device ? `${device} browser` : '';
}

let ws: WebSocket | null = null;
let wsConnected = false;
let lastMessageAt = Date.now();

// Every stop goes through this, not straight onto the socket: see stopDelivery.ts.
const stopDelivery = new StopDelivery({
  isOpen: () => wsConnected && ws?.readyState === WebSocket.OPEN,
  send: text => ws?.send(text),
  reconnect: reconnectNow,
});
setInterval(() => stopDelivery.review(), 250);

/** Leave a socket that may be half dead. close() on one can take a long time to
 *  fire onclose, and a stop waiting on it can't wait that long. */
function reconnectNow() {
  const old = ws;
  if (!old) return;
  old.onopen = old.onmessage = old.onerror = old.onclose = null;
  try {
    old.close();
  } catch {
    // already closing
  }
  wsConnected = false;
  stopDelivery.socketLost();
  events.dispatchEvent(new CustomEvent('wsStatus', { detail: false }));
  connect();
}

// Dead-socket watchdog: the server heartbeats serverInfo every 10 s, so a
// socket silent for 30+ s is dead even if TCP never noticed (Chromecast
// receivers whose Wi-Fi naps are the classic case — the display freezes on
// stale scores). Leave it for a new one, where the server replays fresh state.
// Until that opens the page says it's disconnected.
const WS_SILENCE_TIMEOUT_MS = 30_000;
const WS_CONNECT_TIMEOUT_MS = 5_000;
setInterval(() => {
  if (!ws || !wsConnected) return;
  if (Date.now() - lastMessageAt > WS_SILENCE_TIMEOUT_MS) {
    console.warn(`WebSocket silent for ${WS_SILENCE_TIMEOUT_MS / 1000}s — forcing reconnect`);
    reconnectNow();
  }
}, 5_000);

function connect() {
  const schema = window.location.protocol === 'https:' ? 'wss' : 'ws';

  // The scores page uses a public read-only WebSocket that only receives
  // scoreState and matchState — no auth required, no sensitive data.
  // (/scores.html too: from outside, /ws carries nothing a scoreboard could show.)
  const wsPath = ['/scores', '/scores.html', '/camera-feed'].includes(window.location.pathname) ? '/ws/scores' : '/ws';
  const url = `${schema}://${window.location.host}${wsPath}`;

  console.log(`Connecting to backend: ${url}`);

  // TODO: Reconnect
  const nws = new WebSocket(url);

  // A network that's gone swallows the handshake and never says so, and a
  // stop may be waiting on this socket. Closing it lands in onclose's retry.
  setTimeout(() => {
    if (nws.readyState === WebSocket.CONNECTING) nws.close();
  }, WS_CONNECT_TIMEOUT_MS);

  nws.onmessage = msg => {
    lastMessageAt = Date.now();
    const parsed = JSON.parse(msg.data);
    if (Array.isArray(parsed)) {
      processHistory(parsed);
    } else {
      receiveMessage(parsed);
    }
  };

  nws.onopen = () => {
    console.log('Connected to backend');
    lastMessageAt = Date.now();
    // Admin rights belong to the socket, not the browser: every new socket
    // (a reconnect after a deploy, a dropped Wi-Fi) starts without them.
    // Re-present the stored token before anything else is sent, so an open
    // admin page keeps working and public pages know an admin is looking.
    const adminToken = wsPath === '/ws' ? localStorage.getItem(ADMIN_TOKEN_KEY) : null;
    if (adminToken) nws.send(JSON.stringify({ type: 'adminCheckAuth', token: adminToken }));
    // Operator rights too, and a QR code this page was just opened from.
    if (wsPath === '/ws') {
      const operatorToken = localStorage.getItem(OPERATOR_TOKEN_KEY);
      if (operatorToken) nws.send(JSON.stringify({ type: 'operatorCheckAuth', token: operatorToken }));
      const secret = takePairingSecret();
      if (secret) nws.send(JSON.stringify({ type: 'operatorPairRedeem', secret, name: deviceLabel() }));
    }
    // And each team login this page holds, which unlocks that team's settings.
    if (wsPath === '/ws') {
      for (const [team, token] of teamTokens) nws.send(JSON.stringify({ type: 'teamAuth', team, token }));
    }
    // Same for "this isn't a Driver Station", which lasts as long as the tab.
    if (wsPath === '/ws' && sessionStorage.getItem(NOT_A_DS_KEY)) {
      nws.send(JSON.stringify({ type: 'dsClientDismiss' }));
    }
    // Likewise subscriptions: a new socket has none until this page asks.
    if (wsPath === '/ws') resubscribeAll(nws);
    wsConnected = true;
    events.dispatchEvent(new CustomEvent('wsStatus', { detail: true }));
    stopDelivery.socketOpened();
  };
  nws.onerror = error => {
    if (!wsConnected) return;

    console.error('WebSocket error:', error);
    wsConnected = false;
    stopDelivery.socketLost();
    events.dispatchEvent(new CustomEvent('wsStatus', { detail: false }));
  };

  nws.onclose = () => {
    console.log('Disconnected from backend');
    wsConnected = false;
    stopDelivery.socketLost();
    events.dispatchEvent(new CustomEvent('wsStatus', { detail: false }));
    setTimeout(connect, 1000);
  };

  ws = nws;
}

// ── Topic subscriptions ─────────────────────────────────────────────
//
// Match history, practice runs, usage and the timelapse status are sent
// only to pages that ask (see src/topicSubscriptions.ts). Hooks register
// what they need while mounted; the socket's subscription per topic is the
// union — everything if any hook wants everything, else the listed teams.

/** Per topic: what each mounted hook wants (null = every team). */
const topicWants = new Map<Topic, Map<number, readonly number[] | null>>();
/** What the current socket was last told, per topic, to skip repeats. */
const topicSent = new Map<Topic, string>();
let nextWantId = 1;

function subscriptionFor(topic: Topic): { type: 'subscribe' | 'unsubscribe'; topic: Topic; teams?: number[] } {
  const wants = [...(topicWants.get(topic)?.values() ?? [])];
  if (wants.length === 0) return { type: 'unsubscribe', topic };
  if (wants.some(w => w === null)) return { type: 'subscribe', topic };
  const teams = [...new Set(wants.flatMap(w => w ?? []))].sort((a, b) => a - b);
  return { type: 'subscribe', topic, teams };
}

function syncTopic(topic: Topic, socket = ws): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return; // onopen sends it
  // The read-only /ws/scores socket takes no subscriptions.
  if (!new URL(socket.url).pathname.endsWith('/ws')) return;
  const msg = subscriptionFor(topic);
  const json = JSON.stringify(msg);
  if (topicSent.get(topic) === json) return;
  if (msg.type === 'unsubscribe' && !topicSent.has(topic)) return;
  topicSent.set(topic, json);
  socket.send(json);
}

function resubscribeAll(socket: WebSocket): void {
  topicSent.clear();
  for (const topic of topicWants.keys()) syncTopic(topic, socket);
}

/**
 * Subscribe this page to a topic while the calling component is mounted.
 * `teams` narrows it to those teams' entries; omit it for everything.
 * Pass `enabled: false` to hold off (e.g. no team chosen yet).
 */
function useTopic(topic: Topic, teams?: readonly number[] | null, enabled = true): void {
  const teamsKey = teams ? [...teams].sort((a, b) => a - b).join(',') : '*';
  useEffect(() => {
    if (!enabled) return;
    const id = nextWantId++;
    let wants = topicWants.get(topic);
    if (!wants) topicWants.set(topic, (wants = new Map()));
    wants.set(id, teamsKey === '*' ? null : teamsKey.split(',').map(Number));
    syncTopic(topic);
    return () => {
      wants.delete(id);
      syncTopic(topic);
    };
  }, [topic, teamsKey, enabled]);
}

connect();
const history: StatusEntry[] = [];

const radioMessages: RadioMessage[] = [];

// Track time offset between server and client (serverTime - clientTime)
let timeOffset = 0;
let timeOffsetInitialized = false;

/** Fold a server-stamped wall-clock timestamp into the clock-offset estimate.
 *  The first sample seeds the estimate directly — easing from 0 would take
 *  dozens of messages to converge on a large skew — and later samples are
 *  smoothed with an EMA to absorb network-latency jitter. Called for every
 *  message type that carries a fresh server timestamp, so pages on the public
 *  /ws/scores socket (which never sees StatusEntry) still get calibrated. */
function noteServerTimestamp(serverTimestamp: number) {
  const measured = serverTimestamp - Date.now();
  if (!timeOffsetInitialized) {
    timeOffset = measured;
    timeOffsetInitialized = true;
    return;
  }
  const alpha = 0.1;
  timeOffset = timeOffset * (1 - alpha) + measured * alpha;
}

function processHistory(entries: StatusEntry[]) {
  // TODO: Validate
  history.push(...entries);

  console.log(`Received ${entries.length} history entries`);

  // The timeline store takes the whole array at once, with its own timestamps.
  events.dispatchEvent(new CustomEvent('history', { detail: entries }));

  // Hooks that hold the latest entry or the whole history refresh on an
  // update. One is enough to show them all of it — a moment later, so
  // components still mounting have their listeners in place, and with
  // whatever is newest by then, so a live entry is not replaced by an old one.
  if (entries.length === 0) return;
  setTimeout(() => events.dispatchEvent(new CustomEvent('update', { detail: history[history.length - 1] })), 200);
}

/** Put a robot on a station, or release it (empty SSID). The server decides
 *  when the radio actually changes: now, once robots are disabled, or once
 *  the match is over / staff apply it. */
export function sendNewConfig(station: StationName, ssid: string, wpaKey: string, internetAccess?: boolean) {
  const update: StationUpdate = {
    type: 'station',
    station,
    ssid,
    wpaKey,
    internetAccess,
  };
  console.log('Sending config update:', { ...update, wpaKey: '***' });
  ws?.send(JSON.stringify(update));
}

/** Withdraw a request that is still waiting (held) for a station. */
export function sendCancelStationChange(station: StationName) {
  ws?.send(JSON.stringify({ type: 'cancelStationChange', station }));
}

/** A team takes its robot out of the line for a full field. */
export function sendLeaveWifiLine(ssid: string) {
  ws?.send(JSON.stringify({ type: 'leaveWifiLine', ssid }));
}

/** Staff withdraw one waiting Wi-Fi change by id (the ✕ on the pending panel). */
export function sendCancelPendingChange(id: string) {
  ws?.send(JSON.stringify({ type: 'cancelPendingChange', id }));
}

export function sendInternetToggle(station: StationName, enabled: boolean) {
  const msg: InternetToggle = {
    type: 'internetToggle',
    station,
    enabled,
  };
  console.log('Sending internet toggle:', msg);
  ws?.send(JSON.stringify(msg));
}

const events = new EventTarget();

type StatusUpdateCallback = (e: StatusEntry) => void;

export function useUpdateCallback(cb: StatusUpdateCallback) {
  useEventListener('update', cb);
}

type RadioMessageCallback = (e: RadioMessage) => void;

export function useRadioMessageCallback(cb: RadioMessageCallback) {
  useEventListener('radio', cb);
}

type AppLogCallback = (e: AppLogMessage) => void;

export function useAppLogCallback(cb: AppLogCallback) {
  useEventListener('appLog', cb);
}

type TelemetryCallback = (e: TelemetryUpdate) => void;

export function useTelemetryCallback(cb: TelemetryCallback) {
  useEventListener('telemetry', cb);
}

function useEventListener(type: 'update', cb: StatusUpdateCallback): void;
function useEventListener(type: 'radio', cb: RadioMessageCallback): void;
function useEventListener(type: 'appLog', cb: AppLogCallback): void;
function useEventListener(type: 'telemetry', cb: TelemetryCallback): void;
function useEventListener(
  type: 'update' | 'radio' | 'appLog' | 'telemetry',
  callback: StatusUpdateCallback | RadioMessageCallback | AppLogCallback | TelemetryCallback,
) {
  const cb: EventListener = useCallback(
    event => {
      const { detail } = event as CustomEvent;
      callback(detail);
    },
    [callback],
  );

  useEffect(() => {
    events.addEventListener(type, cb);
    return () => events.removeEventListener(type, cb);
  }, [type, cb]);
}

/** What a store outside React (the chart timeline) can listen for. */
interface BackendEvents {
  /** One radio status entry, live. */
  update: StatusEntry;
  /** The radio status history the server replays on connect. */
  history: StatusEntry[];
  telemetry: TelemetryUpdate;
  matchState: MatchState;
  radioReconfigure: RadioReconfigureState;
  robotDropouts: RobotDropoutsState;
  /** The server's last ten minutes, in answer to {@link useTimelineBackfill}. */
  timelineSnapshot: TimelineSnapshot;
}

/** Listen to the socket's messages without a component. Returns the
 *  function that stops listening. */
export function onBackendEvent<K extends keyof BackendEvents>(
  type: K,
  callback: (detail: BackendEvents[K]) => void,
): () => void {
  const listener: EventListener = event => callback((event as CustomEvent<BackendEvents[K]>).detail);
  events.addEventListener(type, listener);
  return () => events.removeEventListener(type, listener);
}

/** What has already arrived, for a store that starts listening late. */
export function backendSnapshot() {
  return {
    history: history as readonly StatusEntry[],
    matchState: currentMatchState,
    radioReconfigure: currentRadioReconfigure,
    robotDropouts: currentRobotDropouts,
  };
}

/**
 * One slice of a module-level state. `event` must fire after `getState` has
 * the new value. The caller re-renders only when the slice changes by value,
 * so a broadcast that touched another station costs it nothing. Not
 * useSyncExternalStore: that renders once per message, this keeps React's
 * batching of a burst of them.
 */
function useStateSlice<T, S>(event: string, getState: () => T, select: (state: T) => S): S {
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  const selected = select(getState());
  const last = useRef(selected);
  if (!jsonEqual(last.current, selected)) last.current = selected;

  const changed = useRef<() => boolean>(() => false);
  changed.current = () => !jsonEqual(last.current, select(getState()));

  useEffect(() => {
    const onEvent = () => {
      if (changed.current()) rerender();
    };
    onEvent(); // Anything that arrived between render and this effect
    events.addEventListener(event, onEvent);
    return () => events.removeEventListener(event, onEvent);
  }, [event]);

  return last.current;
}

const MaxHistoryAge = 1000 * 60 * 5; // 5 minutes

/** A radio status entry. When the radio is unreachable the server sends
 *  `{ timestamp, radioUpdate: undefined }`, and JSON drops the undefined key,
 *  so the entry arrives as a bare `{ timestamp }` — it must still count, or
 *  pages never learn the AP went away. Every typed message has been handled
 *  before this check runs, so "a timestamp and no type" is unambiguous. */
function isStatusEntry(entry: unknown): entry is StatusEntry {
  if (typeof entry !== 'object') return false;
  if (!entry) return false;
  if (!('timestamp' in entry) || typeof entry.timestamp !== 'number') return false;
  if ('type' in entry) return false;
  return true;
}

function isErrorEntry(entry: unknown): entry is { error: string; details: string } {
  if (typeof entry !== 'object') return false;
  if (!entry) return false;
  if (!('error' in entry)) return false;
  if (!('details' in entry)) return false;
  return true;
}

let currentMatchState: MatchState | null = null;
let currentNetworkStats: NetworkStats | null = null;
let currentSubnetScan: SubnetScanResults | null = null;
let currentSavedTeams: SavedTeamsState | null = null;
let currentTeamLinks: TeamLinksState | null = null;
let currentQueueState: QueueState | null = null;
/** The server said this page is off the field network, so no queue comes. */
let currentQueueOffSite = false;
let currentGuestWifi: GuestWifi | null = null;
let currentChallengeLeaderboard: ChallengeLeaderboard = { tables: {}, scope: 'today', anyRuns: false, onTv: false };
let currentStationChecks: StationChecksState | null = null;
let currentMainDisplayCamera: MainDisplayCamera | null = null;
let currentRadioReconfigure: RadioReconfigureState | null = null;
let currentRobotDropouts: RobotDropoutsState | null = null;
let currentRobotEStops: RobotEStopsState | null = null;
let currentMdnsActivity: MdnsActivity | null = null;
let currentRoutePreferenceState: RoutePreferenceState | null = null;
let currentPendingCommit = false;
let currentStagedChanges: Record<string, StagedStationChange | null> = {};
let currentLastLinked: Partial<Record<StationName, number>> = {};
let currentServerInfo: ServerInfo | null = null;
const currentTeamCheckResults = new Map<StationName, TeamCheckResults>();

type Message =
  | StatusEntry
  | ErrorMessage
  | RadioMessage
  | MatchState
  | NetworkStats
  | AppLogMessage
  | TelemetryUpdate
  | SubnetScanResults
  | TeamCheckResults
  | ServerInfo
  | RoutePreferenceState
  | PendingCommitState;
type ErrorMessage = { error: string; details: string };

function isRadioMessage(entry: unknown): entry is RadioMessage {
  if (typeof entry !== 'object') return false;
  if (!entry) return false;

  const { host, message, date, protocol } = entry as Omit<RadioMessage, 'date'> & { date: string };

  if (typeof host !== 'string') return false;
  if (typeof message !== 'string') return false;
  if (typeof date !== 'string') return false;
  if (typeof protocol !== 'string') return false;

  (entry as RadioMessage).date = new Date(date); // Convert date to Date object

  return true;
}

function handleErrorEntry(detail: { error: string; details: string }) {
  console.error('Error returned from radio:', detail);
  // Show it to the user too — a failed radio commit that only hits the console
  // looks like the button did nothing (field incident 2026-07-24, team 8048).
  events.dispatchEvent(
    new CustomEvent('serverResponse', {
      detail: { severity: 'error', message: detail.details ? `${detail.error}: ${detail.details}` : detail.error },
    }),
  );
}

function handleStatusEntry(detail: StatusEntry) {
  // detail.timestamp is the server's current time when the message was created
  noteServerTimestamp(detail.timestamp);

  history.push(detail);

  // Remove old history
  while (history[0].timestamp < Date.now() - MaxHistoryAge) history.shift();

  events.dispatchEvent(new CustomEvent('update', { detail }));
}

function handleRadioMessage(detail: RadioMessage) {
  radioMessages.push(detail);
  events.dispatchEvent(new CustomEvent('radio', { detail }));
}

function handleMatchState(state: MatchState) {
  currentMatchState = state;
  stopDelivery.noteState(state);
  events.dispatchEvent(new CustomEvent('matchState', { detail: state }));
}

function handleNetworkStats(stats: NetworkStats) {
  currentNetworkStats = stats;
  events.dispatchEvent(new CustomEvent('networkStats', { detail: stats }));
}

function handleAppLog(msg: AppLogMessage) {
  events.dispatchEvent(new CustomEvent('appLog', { detail: msg }));
}

function handleSubnetScan(scan: SubnetScanResults) {
  currentSubnetScan = scan;
  events.dispatchEvent(new CustomEvent('subnetScan', { detail: scan }));
}

function handleMdnsActivity(activity: MdnsActivity) {
  currentMdnsActivity = activity;
  events.dispatchEvent(new CustomEvent('mdnsActivity', { detail: activity }));
}

function handleTelemetry(update: TelemetryUpdate) {
  // Telemetry is broadcast within milliseconds of the server stamping it, so
  // it doubles as a clock beacon — the only steady one on /ws/scores. Update
  // the offset before dispatching so chart handlers convert with fresh data.
  noteServerTimestamp(update.timestamp);
  events.dispatchEvent(new CustomEvent('telemetry', { detail: update }));
}

function handleRoutePreferenceState(state: RoutePreferenceState) {
  currentRoutePreferenceState = state;
  events.dispatchEvent(new CustomEvent('routePreferenceState', { detail: state }));
}

let currentPendingCommitState: PendingCommitState = { type: 'pendingCommitState', pending: false };

function handlePendingCommitState(state: PendingCommitState) {
  currentPendingCommit = state.pending;
  currentPendingCommitState = state;
  currentStagedChanges = state.stagedChanges ?? {};
  events.dispatchEvent(new CustomEvent('pendingCommitState', { detail: state }));
}

function handleLastLinkedState(state: LastLinkedState) {
  currentLastLinked = state.timestamps;
  events.dispatchEvent(new CustomEvent('lastLinkedState', { detail: state }));
}

function handleTeamCheckResults(results: TeamCheckResults) {
  currentTeamCheckResults.set(results.station, results);
  events.dispatchEvent(new CustomEvent('teamCheckResults', { detail: results }));
}

function handleSavedTeamsState(state: SavedTeamsState) {
  currentSavedTeams = state;
  events.dispatchEvent(new CustomEvent('savedTeamsState', { detail: state }));
}

function handleStationChecks(state: StationChecksState) {
  currentStationChecks = state;
  events.dispatchEvent(new CustomEvent('stationChecks', { detail: state }));
}

function handleQueueState(state: QueueState) {
  currentQueueState = state;
  events.dispatchEvent(new CustomEvent('queueState', { detail: state }));
  currentQueueOffSite = false;
  events.dispatchEvent(new CustomEvent('queueOffSite', { detail: false }));
}

function handleChallengeLeaderboard(leaderboard: ChallengeLeaderboard) {
  currentChallengeLeaderboard = leaderboard;
  events.dispatchEvent(new CustomEvent('challengeLeaderboard', { detail: leaderboard }));
}

// ── Team logins ──────────────────────────────────────────────────────

/** Tokens of the team logins this page holds, presented on every new socket.
 *  In memory only: the login itself is an HttpOnly cookie (see
 *  src/teamAuthApi.ts), and the page fetches the token from it on load. */
const teamTokens = new Map<number, string>();
let currentTeamAuthStatus: Record<number, TeamAuthPublicStatus> = {};
let currentTeamLoginRequired = false;
let currentTeamAuthAdmin: TeamAuthAdminState | null = null;

/** Hold (or drop) a team login on this page's socket. */
export function presentTeamToken(team: number, token: string | null) {
  if (token) {
    if (teamTokens.get(team) === token) return;
    teamTokens.set(team, token);
    sendWhenOpen({ type: 'teamAuth', team, token });
  } else {
    teamTokens.delete(team);
  }
}

/** Which teams have a password, and which have locked their network. */
export function useTeamAuthStatus(): Record<number, TeamAuthPublicStatus> {
  const [state, setState] = useState(currentTeamAuthStatus);
  useEffect(() => {
    setState(currentTeamAuthStatus);
    const handler = (e: Event) => setState((e as CustomEvent<Record<number, TeamAuthPublicStatus>>).detail);
    events.addEventListener('teamAuthStatus', handler);
    return () => events.removeEventListener('teamAuthStatus', handler);
  }, []);
  return state;
}

/** Whether this field only lets a team's logged-in laptops reach its robots. */
export function useTeamLoginRequired(): boolean {
  const [required, setRequired] = useState(currentTeamLoginRequired);
  useEffect(() => {
    const update = () => setRequired(currentTeamLoginRequired);
    update();
    events.addEventListener('teamAuthStatus', update);
    return () => events.removeEventListener('teamAuthStatus', update);
  }, []);
  return required;
}

/** Calls `onRejected` when the server turns down a token this page presented
 *  (the device was signed out elsewhere). */
export function useTeamAuthRejected(team: number, onRejected: () => void) {
  const ref = useRef(onRejected);
  ref.current = onRejected;
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<{ team: number; loggedIn: boolean }>).detail;
      if (d.team === team && !d.loggedIn) ref.current();
    };
    events.addEventListener('teamAuthResult', handler);
    return () => events.removeEventListener('teamAuthResult', handler);
  }, [team]);
}

/** /admin: every team with a password, its devices, and admin push. */
export function useTeamAuthAdmin(): TeamAuthAdminState | null {
  const [state, setState] = useState(currentTeamAuthAdmin);
  useEffect(() => {
    setState(currentTeamAuthAdmin);
    const handler = (e: Event) => setState((e as CustomEvent<TeamAuthAdminState>).detail);
    events.addEventListener('teamAuthAdmin', handler);
    sendWhenOpen({ type: 'teamAuthAdminGet' });
    return () => events.removeEventListener('teamAuthAdmin', handler);
  }, []);
  return state;
}

export function sendTeamAuthAdminGet() {
  sendWhenOpen({ type: 'teamAuthAdminGet' });
}

export function sendTeamAuthReset(team: number) {
  ws?.send(JSON.stringify({ type: 'teamAuthReset', team }));
}

/** Make a new password for a team. It comes back once: see useIssuedTeamPassword. */
export function sendTeamAuthIssue(team: number) {
  ws?.send(JSON.stringify({ type: 'teamAuthIssue', team }));
}

/** The password this page last made for a team, until dismissed. Held only by
 *  the page that asked: the server keeps no copy to show again. */
export function useIssuedTeamPassword(): [TeamAuthIssued | null, () => void] {
  const [issued, setIssued] = useState<TeamAuthIssued | null>(null);
  useEffect(() => {
    const handler = (e: Event) => setIssued((e as CustomEvent<TeamAuthIssued>).detail);
    events.addEventListener('teamAuthIssued', handler);
    return () => events.removeEventListener('teamAuthIssued', handler);
  }, []);
  return [issued, () => setIssued(null)];
}

export function sendTeamAuthRevokeDevice(team: number, deviceId: string) {
  ws?.send(JSON.stringify({ type: 'teamAuthRevokeDevice', team, deviceId }));
}

export function sendTeamAuthSetLock(team: number, lock: boolean) {
  ws?.send(JSON.stringify({ type: 'teamAuthSetLock', team, lock }));
}

/** Let in, or turn away, a device that asked without the team's password. */
export function sendTeamAuthDecide(id: string, approve: boolean) {
  ws?.send(JSON.stringify({ type: 'teamAuthDecide', id, approve }));
}

export function sendAdminPushSubscribe(subscription: PushSubscriptionInput, label?: string) {
  ws?.send(JSON.stringify({ type: 'adminPushSubscribe', subscription, label }));
}

export function sendAdminPushUnsubscribe(endpoint: string) {
  ws?.send(JSON.stringify({ type: 'adminPushUnsubscribe', endpoint }));
}

const currentTeamPrefs = new Map<number, TeamPrefsState>();

function handleTeamPrefsState(state: TeamPrefsState) {
  currentTeamPrefs.set(state.team, state);
  events.dispatchEvent(new CustomEvent('teamPrefsState', { detail: state }));
}

// ── Port Bridge State ────────────────────────────────────────────────

let currentPortBridgeState: PortBridgeState | null = null;

function handlePortBridgeState(state: PortBridgeState) {
  currentPortBridgeState = state;
  events.dispatchEvent(new CustomEvent('portBridgeState', { detail: state }));
}

// ── Support System State ────────────────────────────────────────────

let currentSupportState: SupportState | null = null;
let currentSlackConfigState: SlackConfigState | null = null;
let currentAudioDeviceState: AudioDeviceState | null = null;
let currentMatchHistoryState: MatchHistoryState | null = null;
let currentUsageState: UsageState | null = null;
let currentAdminAuth: AdminAuthResult | null = null;
let currentOperatorAuth: OperatorAuthResult | null = null;
let currentOperatorDevices: OperatorDevicesState | null = null;
let currentOperatorPairing: OperatorPairing | null = null;
let currentSetupProbeState: SetupProbeState | null = null;
let currentProblems: ProblemsState | null = null;
let currentSetupConfigState: SetupConfigState | null = null;
let currentGameCatalog: GameCatalogState | null = null;

function handleSupportState(state: SupportState) {
  currentSupportState = state;
  events.dispatchEvent(new CustomEvent('supportState', { detail: state }));
}

function handleSupportChatIncoming(msg: { message: SupportChatMessage }) {
  events.dispatchEvent(new CustomEvent('supportChatMessage', { detail: msg.message }));
  // Also dispatch to window for non-React consumers
  window.dispatchEvent(new CustomEvent('supportChatMessage', { detail: msg.message }));
}

function handleAdminAuthResult(result: AdminAuthResult) {
  currentAdminAuth = result;
  events.dispatchEvent(new CustomEvent('adminAuthResult', { detail: result }));

  // When admin login succeeds with an external access token, set the browser
  // cookie by fetching the auth URL. This grants remote access automatically.
  if (result.authenticated && result.externalAccessToken) {
    fetch(`/admin/auth/${result.externalAccessToken}`).catch(() => {
      // Cookie-setting failed — not critical, admin can create tokens manually
    });
  }
}

function handleOperatorAuthResult(result: OperatorAuthResult) {
  if (result.token) localStorage.setItem(OPERATOR_TOKEN_KEY, result.token);
  if (result.tokenRejected) localStorage.removeItem(OPERATOR_TOKEN_KEY);
  // Every new socket starts logged out and is told so just before its stored
  // token is answered. Don't flash the page locked over that gap.
  const answerPending = !result.authenticated && !result.tokenRejected && !!localStorage.getItem(OPERATOR_TOKEN_KEY);
  currentOperatorAuth = answerPending
    ? { ...result, authenticated: true, device: currentOperatorAuth?.device }
    : result;
  events.dispatchEvent(new CustomEvent('operatorAuthResult', { detail: currentOperatorAuth }));
}

function handleOperatorDevicesState(state: OperatorDevicesState) {
  currentOperatorDevices = state;
  events.dispatchEvent(new CustomEvent('operatorDevicesState', { detail: state }));
}

function handleOperatorPairing(pairing: OperatorPairing) {
  currentOperatorPairing = pairing;
  events.dispatchEvent(new CustomEvent('operatorPairing', { detail: pairing }));
}

function handleSlackConfigState(state: SlackConfigState) {
  currentSlackConfigState = state;
  events.dispatchEvent(new CustomEvent('slackConfigState', { detail: state }));
}

// ── Practice recording ("record while enabled") ─────────────────────

let currentPracticeRecordingState: PracticeRecordingState | null = null;

function handlePracticeRecordingState(state: PracticeRecordingState) {
  currentPracticeRecordingState = state;
  events.dispatchEvent(new CustomEvent('practiceRecordingState', { detail: state }));
}

function handleSetupProbeState(state: SetupProbeState) {
  currentSetupProbeState = state;
  events.dispatchEvent(new CustomEvent('setupProbeState', { detail: state }));
}

function handleSetupConfigState(state: SetupConfigState) {
  currentSetupConfigState = state;
  events.dispatchEvent(new CustomEvent('setupConfigState', { detail: state }));
}

function handleAudioDeviceState(state: AudioDeviceState) {
  currentAudioDeviceState = state;
  events.dispatchEvent(new CustomEvent('audioDeviceState', { detail: state }));
}

function handleMatchHistoryState(state: MatchHistoryState) {
  currentMatchHistoryState = state;
  events.dispatchEvent(new CustomEvent('matchHistoryState', { detail: state }));
}

let currentTimelapseState: TimelapseState | null = null;

function handleTimelapseState(state: TimelapseState) {
  currentTimelapseState = state;
  events.dispatchEvent(new CustomEvent('timelapseState', { detail: state }));
}

let currentMatchRecordingState: MatchRecordingState | null = null;

function handleMatchRecordingState(state: MatchRecordingState) {
  currentMatchRecordingState = state;
  events.dispatchEvent(new CustomEvent('matchRecordingState', { detail: state }));
}

function handleUsageState(state: UsageState) {
  currentUsageState = state;
  events.dispatchEvent(new CustomEvent('usageState', { detail: state }));
}

function handleSupportIssueCreated(msg: { type: string; issueId: string }) {
  events.dispatchEvent(new CustomEvent('supportIssueCreated', { detail: msg }));
  window.dispatchEvent(new CustomEvent('supportIssueCreated', { detail: msg }));
}

function handleSupportChatStarted(msg: { type: string; sessionId: string }) {
  events.dispatchEvent(new CustomEvent('supportChatStarted', { detail: msg }));
  window.dispatchEvent(new CustomEvent('supportChatStarted', { detail: msg }));
}

function handleSlackTestResult(msg: { ok: boolean; error?: string; channelName?: string }) {
  events.dispatchEvent(new CustomEvent('slackTestResult', { detail: msg }));
}

/** Reloading only fixes a version mismatch if the bundle the server hands back
 *  is actually newer. Cap the attempts so a stale deploy can't spin forever. */
const MAX_VERSION_RELOADS = 3;
const VERSION_RELOAD_WINDOW = 5 * 60_000;
const VERSION_RELOADS_KEY = 'pfms-version-reloads';

function recentVersionReloads(): number[] {
  try {
    const now = Date.now();
    const raw: unknown = JSON.parse(sessionStorage.getItem(VERSION_RELOADS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((t): t is number => typeof t === 'number' && now - t < VERSION_RELOAD_WINDOW);
  } catch {
    return [];
  }
}

function handleServerInfo(info: ServerInfo) {
  // Sent once on connect — seeds the clock offset before any other traffic
  if (info.now !== undefined) noteServerTimestamp(info.now);

  // Auto-refresh if the backend has been updated since this frontend was built.
  // Both sides use the git short hash; 'unknown' means we can't compare (dev mode, no git).
  //
  // Capped, because a reload only helps when the served bundle actually changes.
  // If it doesn't — a deploy that restarted the backend without rsyncing
  // frontend/dist to the directory Caddy serves — an uncapped reload takes out
  // every screen on the field at 2-3 Hz with no way to read the error
  // (2026-09-16). After the cap we keep running the mismatched frontend and say
  // so, which is far better than a field that can't be operated at all.
  const buildVersion = typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'unknown';
  if (buildVersion !== 'unknown' && info.version !== 'unknown' && info.version !== buildVersion) {
    const reloads = recentVersionReloads();
    if (reloads.length < MAX_VERSION_RELOADS) {
      reloads.push(Date.now());
      try {
        sessionStorage.setItem(VERSION_RELOADS_KEY, JSON.stringify(reloads));
      } catch {
        // Private mode / storage disabled — the cap degrades to "reload once
        // per page load", which still can't spin.
      }
      console.log(`Version mismatch: frontend=${buildVersion}, server=${info.version} — reloading`);
      window.location.reload();
      return;
    }
    console.warn(
      `Version mismatch persists after ${MAX_VERSION_RELOADS} reloads: frontend=${buildVersion}, ` +
        `server=${info.version}. The served frontend bundle is stale — continuing with it.`,
    );
    events.dispatchEvent(
      new CustomEvent('versionMismatch', { detail: { frontend: buildVersion, server: info.version } }),
    );
  }

  currentServerInfo = info;
  events.dispatchEvent(new CustomEvent('serverInfo', { detail: info }));
}

function receiveMessage(detail: Message) {
  if (isServerInfo(detail)) {
    handleServerInfo(detail);
    return;
  }

  if (isPendingCommitState(detail)) {
    handlePendingCommitState(detail);
    return;
  }

  if (isLastLinkedState(detail)) {
    handleLastLinkedState(detail);
    return;
  }

  if (isRoutePreferenceState(detail)) {
    handleRoutePreferenceState(detail);
    return;
  }

  if (isErrorEntry(detail)) {
    handleErrorEntry(detail);
    return;
  }

  if (isTelemetryUpdate(detail)) {
    handleTelemetry(detail);
    return;
  }

  if (isMatchState(detail)) {
    handleMatchState(detail);
    return;
  }

  if (isSubnetScanResults(detail)) {
    handleSubnetScan(detail);
    return;
  }

  if (isTeamCheckResults(detail)) {
    handleTeamCheckResults(detail);
    return;
  }

  if (isMdnsActivity(detail)) {
    handleMdnsActivity(detail);
    return;
  }

  if (isNetworkStats(detail)) {
    handleNetworkStats(detail);
    return;
  }

  if (isStationTestState(detail)) {
    handleStationTestState(detail);
    return;
  }

  if (isRobotTestState(detail)) {
    handleRobotTestState(detail);
    return;
  }

  if (isFirmwareUpdateProgress(detail)) {
    handleFirmwareProgress(detail);
    return;
  }

  if (isRadioConfigureProgress(detail)) {
    handleRadioConfigureProgress(detail);
    return;
  }

  if (typeof detail === 'object' && detail !== null && (detail as { type: string }).type === 'firmwareStoreUpdate') {
    handleFirmwareStoreUpdate((detail as unknown as { entries: FirmwareEntry[] }).entries);
    return;
  }

  if (isScoreState(detail)) {
    handleScoreState(detail);
    return;
  }

  if (isStopCast(detail)) {
    handleStopCast();
    return;
  }

  if (isCastReceiverList(detail)) {
    handleCastReceiverList(detail);
    return;
  }

  if (isCastReceiverSwap(detail)) {
    handleCastReceiverSwap(detail);
    return;
  }

  if (isCastReceiverMute(detail)) {
    handleCastReceiverMute(detail);
    return;
  }

  if (isCastReceiverChecks(detail)) {
    handleCastReceiverChecks(detail);
    return;
  }

  if (isCastReceiverView(detail)) {
    handleCastReceiverView(detail);
    return;
  }

  if (isPlayGetReady(detail)) {
    events.dispatchEvent(new CustomEvent('playGetReady'));
    return;
  }

  if (isMainDisplayCameraState(detail)) {
    currentMainDisplayCamera = detail.camera;
    events.dispatchEvent(new CustomEvent('mainDisplayCamera', { detail: detail.camera }));
    return;
  }

  if (isApiKeyState(detail)) {
    handleApiKeyState(detail);
    return;
  }

  if (isApiKeyCreated(detail)) {
    handleApiKeyCreated(detail);
    return;
  }

  if (isExternalAccessState(detail)) {
    handleExternalAccessState(detail);
    return;
  }

  if (isDriveSessionState(detail)) {
    handleDriveSessionState(detail);
    return;
  }

  if (isDsClientState(detail)) {
    handleDsClientState(detail);
    return;
  }

  if (isHostnamesState(detail)) {
    handleHostnamesState(detail);
    return;
  }

  if (isRobotWifiScanState(detail)) {
    currentRobotWifiScan = detail;
    events.dispatchEvent(new CustomEvent('robotWifiScan', { detail }));
    return;
  }

  if (isSixGhzWatchState(detail)) {
    currentSixGhzWatch = detail;
    events.dispatchEvent(new CustomEvent('sixGhzWatch', { detail }));
    return;
  }

  if (isSelfUpdateStatus(detail)) {
    currentSelfUpdate = detail;
    events.dispatchEvent(new CustomEvent('selfUpdate', { detail }));
    return;
  }

  if (isWifiCardsState(detail)) {
    currentWifiCards = detail;
    events.dispatchEvent(new CustomEvent('wifiCards', { detail }));
    return;
  }

  if (isExternalAccessTokenCreated(detail)) {
    handleExternalAccessTokenCreated(detail);
    return;
  }

  if (isSavedTeamsState(detail)) {
    handleSavedTeamsState(detail);
    return;
  }

  if (isTeamLinksState(detail)) {
    currentTeamLinks = detail;
    events.dispatchEvent(new CustomEvent('teamLinksState', { detail }));
    return;
  }

  if (isTeamLinkResult(detail)) {
    events.dispatchEvent(new CustomEvent('teamLinkResult', { detail }));
    return;
  }

  if (isStationChecksState(detail)) {
    handleStationChecks(detail);
    return;
  }

  if (isRobotDropoutsState(detail)) {
    currentRobotDropouts = detail;
    events.dispatchEvent(new CustomEvent('robotDropouts', { detail }));
    return;
  }

  if (isTimelineSnapshot(detail)) {
    events.dispatchEvent(new CustomEvent('timelineSnapshot', { detail }));
    return;
  }

  if (isRobotEStopsState(detail)) {
    currentRobotEStops = detail;
    events.dispatchEvent(new CustomEvent('robotEStops', { detail }));
    return;
  }

  if (isProblemsState(detail)) {
    currentProblems = detail;
    events.dispatchEvent(new CustomEvent('problemsState', { detail }));
    return;
  }

  if (isSystemdServiceInstallResult(detail)) {
    events.dispatchEvent(new CustomEvent('systemdServiceInstallResult', { detail }));
    return;
  }

  if (isGameCatalogState(detail)) {
    currentGameCatalog = detail;
    events.dispatchEvent(new CustomEvent('gameCatalog', { detail }));
    return;
  }

  if (isGameActionResult(detail)) {
    events.dispatchEvent(new CustomEvent('gameActionResult', { detail }));
    return;
  }

  if (isHostToolsInstallState(detail)) {
    events.dispatchEvent(new CustomEvent('hostToolsInstallState', { detail }));
    return;
  }

  if (isKioskState(detail)) {
    currentKiosk = detail;
    events.dispatchEvent(new CustomEvent('kioskState', { detail }));
    return;
  }

  if (isQueueState(detail)) {
    handleQueueState(detail);
    return;
  }

  if (isRadioReconfigureState(detail)) {
    currentRadioReconfigure = detail;
    events.dispatchEvent(new CustomEvent('radioReconfigure', { detail }));
    return;
  }

  if (isQueueOffSite(detail)) {
    currentQueueOffSite = true;
    events.dispatchEvent(new CustomEvent('queueOffSite', { detail: true }));
    return;
  }

  if (isGuestWifiState(detail)) {
    currentGuestWifi = detail.wifi;
    events.dispatchEvent(new CustomEvent('guestWifi', { detail: detail.wifi }));
    return;
  }

  if (isChallengeLeaderboardState(detail)) {
    handleChallengeLeaderboard({
      tables: detail.tables,
      scope: detail.scope === 'all' ? 'all' : 'today',
      // An older server sends neither: then any table means runs exist.
      anyRuns: detail.anyRuns ?? Object.keys(detail.tables).length > 0,
      onTv: detail.onTv === true,
    });
    return;
  }

  if (isTeamPrefsState(detail)) {
    handleTeamPrefsState(detail);
    return;
  }

  if (isTeamAuthStatusMessage(detail)) {
    currentTeamAuthStatus = detail.teams;
    currentTeamLoginRequired = detail.loginRequired;
    events.dispatchEvent(new CustomEvent('teamAuthStatus', { detail: detail.teams }));
    return;
  }

  if (isTeamAuthResult(detail)) {
    if (!detail.loggedIn) teamTokens.delete(detail.team);
    events.dispatchEvent(new CustomEvent('teamAuthResult', { detail }));
    return;
  }

  if (isTeamAuthIssued(detail)) {
    events.dispatchEvent(new CustomEvent('teamAuthIssued', { detail }));
    return;
  }

  if (isTeamAuthAdminState(detail)) {
    currentTeamAuthAdmin = detail;
    events.dispatchEvent(new CustomEvent('teamAuthAdmin', { detail }));
    return;
  }

  if (isPortBridgeState(detail)) {
    handlePortBridgeState(detail);
    return;
  }

  if (isSupportState(detail)) {
    handleSupportState(detail);
    return;
  }

  if (isSupportChatIncoming(detail)) {
    handleSupportChatIncoming(detail);
    return;
  }

  if (isAdminAuthResult(detail)) {
    handleAdminAuthResult(detail);
    return;
  }

  if (isOperatorAuthResult(detail)) {
    handleOperatorAuthResult(detail);
    return;
  }

  if (isOperatorDevicesState(detail)) {
    handleOperatorDevicesState(detail);
    return;
  }

  if (isOperatorPairing(detail)) {
    handleOperatorPairing(detail);
    return;
  }

  if (isSlackConfigState(detail)) {
    handleSlackConfigState(detail);
    return;
  }

  if (isSetupProbeState(detail)) {
    handleSetupProbeState(detail);
    return;
  }

  if (isSetupConfigState(detail)) {
    handleSetupConfigState(detail);
    return;
  }

  if (isAudioDeviceState(detail)) {
    handleAudioDeviceState(detail);
    return;
  }

  if (isMatchHistoryState(detail)) {
    handleMatchHistoryState(detail);
    return;
  }

  if (isMatchRecordingState(detail)) {
    handleMatchRecordingState(detail);
    return;
  }

  if (isTimelapseState(detail)) {
    handleTimelapseState(detail);
    return;
  }

  if (isTimelapseLightsProbe(detail)) {
    events.dispatchEvent(new CustomEvent('timelapseLightsProbe', { detail }));
    return;
  }

  if (isRecordingStreamTestResult(detail)) {
    events.dispatchEvent(new CustomEvent('recordingStreamTestResult', { detail }));
    return;
  }

  if (isPracticeRecordingState(detail)) {
    handlePracticeRecordingState(detail);
    return;
  }

  if (isPracticeDayLink(detail)) {
    events.dispatchEvent(new CustomEvent('practiceDayLink', { detail }));
    return;
  }

  if (isRecordingsInventory(detail)) {
    events.dispatchEvent(new CustomEvent('recordingsInventory', { detail }));
    return;
  }

  if (isUsageState(detail)) {
    handleUsageState(detail);
    return;
  }

  // Handle support-specific response messages
  if (typeof detail === 'object' && detail !== null) {
    const d = detail as { type?: string };
    if (d.type === 'supportIssueCreated') {
      handleSupportIssueCreated(detail as unknown as { type: string; issueId: string });
      return;
    }
    if (d.type === 'supportChatStarted') {
      handleSupportChatStarted(detail as unknown as { type: string; sessionId: string });
      return;
    }
    if (d.type === 'slackTestResult') {
      handleSlackTestResult(detail as unknown as { ok: boolean; error?: string; channelName?: string });
      return;
    }
  }

  if (isAppLogMessage(detail)) {
    handleAppLog(detail);
    return;
  }

  if (isRadioMessage(detail)) {
    handleRadioMessage(detail);
    return;
  }

  if (isStatusEntry(detail)) {
    handleStatusEntry(detail);
    return;
  }

  // Handle generic server responses (info/error messages from config operations etc.)
  if (typeof detail === 'object' && detail !== null) {
    const msg = detail as { info?: string; error?: string };
    if (msg.info) {
      events.dispatchEvent(new CustomEvent('serverResponse', { detail: { severity: 'info', message: msg.info } }));
      return;
    }
    if (msg.error) {
      events.dispatchEvent(new CustomEvent('serverResponse', { detail: { severity: 'error', message: msg.error } }));
      return;
    }
  }

  console.error('Unknown message:', detail);
}

export function useHistory() {
  const [retHistory, setHistory] = useState<StatusEntry[]>([...history]);

  useUpdateCallback(useCallback(_ => setHistory([...history]), [setHistory]));

  return retHistory;
}

export function useLatest() {
  const [latest, setLatest] = useState<StatusEntry | undefined>(history[history.length - 1]);

  useUpdateCallback(setLatest);

  return latest;
}

export function useRadioMessages() {
  const [messages, setMessages] = useState<RadioMessage[]>([...radioMessages]);

  useRadioMessageCallback(useCallback(_ => setMessages([...radioMessages]), [setMessages]));

  return messages;
}

/**
 * Returns the current server time (adjusted for clock offset between client and server)
 */
export function getServerTime(): number {
  return Date.now() + timeOffset;
}

/**
 * Converts a server timestamp to browser/client time
 */
export function serverToBrowserTime(serverTimestamp: number): number {
  return serverTimestamp - timeOffset;
}

// ── Robot Telemetry ─────────────────────────────────────────────────

export function useLatestTelemetry(station: StationName): TelemetryUpdate | undefined {
  const [latest, setLatest] = useState<TelemetryUpdate | undefined>();

  useTelemetryCallback(
    useCallback(
      (update: TelemetryUpdate) => {
        if (update.station === station) setLatest(update);
      },
      [station],
    ),
  );

  return latest;
}

// ── WebSocket Connection State ───────────────────────────────────────

export function useWsConnected(): boolean {
  const [connected, setConnected] = useState(wsConnected);

  useEffect(() => {
    // It may have opened since the first render: on the wired display it does.
    setConnected(wsConnected);
    const handler = (e: Event) => setConnected((e as CustomEvent).detail);
    events.addEventListener('wsStatus', handler);
    return () => events.removeEventListener('wsStatus', handler);
  }, []);

  return connected;
}

/** Stops pressed on this page that the field hasn't shown yet. */
export function useStopPresses(): StopPress[] {
  const [presses, setPresses] = useState(() => stopDelivery.list());

  useEffect(() => {
    setPresses(stopDelivery.list());
    return stopDelivery.subscribe(() => setPresses(stopDelivery.list()));
  }, []);

  return presses;
}

export function dismissStopPress(key: string) {
  stopDelivery.dismiss(key);
}

// ── Saved Teams ─────────────────────────────────────────────────────

/** One team's saved robot configs (its SSIDs), subscribed while mounted.
 *  `null` = no team yet, nothing fetched. */
/**
 * Ask the server for the chart history it has kept: the last ten minutes of
 * every robot of `team` (or of every robot, with `null`) and of the field.
 * It arrives once per connection as a `timelineSnapshot`; the live messages
 * carry on from there.
 */
export function useTimelineBackfill(team: number | null): void {
  useTopic('timeline', team === null ? null : [team]);
}

export function useSavedTeams({ team }: { team: number | null }): SavedTeamsState | null {
  useTopic('savedTeams', team === null ? undefined : [team], team !== null);
  const [state, setState] = useState<SavedTeamsState | null>(currentSavedTeams);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('savedTeamsState', handler);
    return () => events.removeEventListener('savedTeamsState', handler);
  }, []);

  return state;
}

// ── Station setup checks ────────────────────────────────────────────

/** Per-robot setup checks (DS link, radio, comms, joysticks, battery,
 *  Ready), for every station with a robot configured. */
export function useStationChecks(): StationChecksState | null {
  const [state, setState] = useState<StationChecksState | null>(currentStationChecks);

  useEffect(() => {
    setState(currentStationChecks);
    const handler = (e: Event) => setState((e as CustomEvent<StationChecksState>).detail);
    events.addEventListener('stationChecks', handler);
    return () => events.removeEventListener('stationChecks', handler);
  }, []);

  return state;
}

// ── Robot dropouts ──────────────────────────────────────────────────

/** Short robot connection dropouts and brownouts this visit, per station. */
export function useRobotDropouts(): RobotDropoutsState | null {
  const [state, setState] = useState<RobotDropoutsState | null>(currentRobotDropouts);

  useEffect(() => {
    setState(currentRobotDropouts);
    const handler = (e: Event) => setState((e as CustomEvent<RobotDropoutsState>).detail);
    events.addEventListener('robotDropouts', handler);
    return () => events.removeEventListener('robotDropouts', handler);
  }, []);

  return state;
}

// ── Robot e-stops ───────────────────────────────────────────────────

/** Robots e-stopped in the roboRIO itself, which only a reboot clears. */
export function useRobotEStops(): RobotEStopsState | null {
  const [state, setState] = useState<RobotEStopsState | null>(currentRobotEStops);

  useEffect(() => {
    setState(currentRobotEStops);
    const handler = (e: Event) => setState((e as CustomEvent<RobotEStopsState>).detail);
    events.addEventListener('robotEStops', handler);
    return () => events.removeEventListener('robotEStops', handler);
  }, []);

  return state;
}

// ── Match queue ─────────────────────────────────────────────────────

/** The match queue: upcoming matches, the fill line, and its settings. */
export function useQueueState(): QueueState | null {
  const [state, setState] = useState<QueueState | null>(currentQueueState);

  useEffect(() => {
    setState(currentQueueState);
    const handler = (e: Event) => setState((e as CustomEvent<QueueState>).detail);
    events.addEventListener('queueState', handler);
    return () => events.removeEventListener('queueState', handler);
  }, []);

  return state;
}

/** True while the server won't send this page the queue: the page is off the
 *  field network and staff haven't put the queue online. */
export function useQueueOffSite(): boolean {
  const [offSite, setOffSite] = useState(currentQueueOffSite);

  useEffect(() => {
    setOffSite(currentQueueOffSite);
    const handler = (e: Event) => setOffSite((e as CustomEvent<boolean>).detail);
    events.addEventListener('queueOffSite', handler);
    return () => events.removeEventListener('queueOffSite', handler);
  }, []);

  return offSite;
}

/** The Wi-Fi for teams' phones, or null when staff haven't entered one. */
export function useGuestWifi(): GuestWifi | null {
  const [wifi, setWifi] = useState(currentGuestWifi);

  useEffect(() => {
    setWifi(currentGuestWifi);
    const handler = (e: Event) => setWifi((e as CustomEvent<GuestWifi | null>).detail);
    events.addEventListener('guestWifi', handler);
    return () => events.removeEventListener('guestWifi', handler);
  }, []);

  return wifi;
}

export interface ChallengeLeaderboard {
  /** Ranked over `scope`'s runs only. */
  tables: ChallengeLeaderboardTables;
  scope: LeaderboardScope;
  /** Whether history holds any challenge run at all, in or out of scope. */
  anyRuns: boolean;
  /** Whether match control has put it on the scoreboard TVs. */
  onTv: boolean;
}

/** The speed challenge leaderboard, computed by the server. Unlike
 *  `useMatchHistory`, this reaches the read-only /scores socket too. */
/** The server's word on a radio reconfigure: whether one is running, since
 *  when, and what it changes. Reaches the read-only /scores socket too.
 *  Null until the server has said (an older server never does). */
export function useRadioReconfigure(): RadioReconfigureState | null {
  const [state, setState] = useState(currentRadioReconfigure);
  useEffect(() => {
    setState(currentRadioReconfigure);
    const handler = (e: Event) => setState((e as CustomEvent<RadioReconfigureState>).detail);
    events.addEventListener('radioReconfigure', handler);
    return () => events.removeEventListener('radioReconfigure', handler);
  }, []);
  return state;
}

export function useChallengeLeaderboard(): ChallengeLeaderboard {
  const [leaderboard, setLeaderboard] = useState<ChallengeLeaderboard>(currentChallengeLeaderboard);

  useEffect(() => {
    setLeaderboard(currentChallengeLeaderboard);
    const handler = (e: Event) => setLeaderboard((e as CustomEvent<ChallengeLeaderboard>).detail);
    events.addEventListener('challengeLeaderboard', handler);
    return () => events.removeEventListener('challengeLeaderboard', handler);
  }, []);

  return leaderboard;
}

/** A team joins the fill line from /line or its own page. */
export function sendQueueJoinLine(team: number, alliance?: 'red' | 'blue') {
  ws?.send(JSON.stringify({ type: 'queueJoinLine', team, alliance }));
}

export function sendQueueLeaveLine(team: number) {
  ws?.send(JSON.stringify({ type: 'queueLeaveLine', team }));
}

/** The queue manager's actions (admin-gated on the server). */
export function sendQueueAdmin(msg: QueueAdmin) {
  ws?.send(JSON.stringify(msg));
}

// ── Team preferences: nudges and push ───────────────────────────────

/** This team's nudge preferences and push devices. Asks the server on
 *  mount; the server answers this connection only. */
export function useTeamPrefs(team: number): TeamPrefsState | null {
  const [state, setState] = useState<TeamPrefsState | null>(currentTeamPrefs.get(team) ?? null);

  useEffect(() => {
    setState(currentTeamPrefs.get(team) ?? null);
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<TeamPrefsState>).detail;
      if (detail.team === team) setState(detail);
    };
    events.addEventListener('teamPrefsState', handler);
    sendWhenOpen({ type: 'teamPrefsGet', team });
    return () => events.removeEventListener('teamPrefsState', handler);
  }, [team]);

  return state;
}

export function sendTeamPrefsSet(team: number, nudge: Partial<NudgeChannels>) {
  ws?.send(JSON.stringify({ type: 'teamPrefsSet', team, nudge }));
}

export function sendPushSubscribe(team: number, subscription: PushSubscriptionInput, label?: string) {
  ws?.send(JSON.stringify({ type: 'pushSubscribe', team, subscription, label }));
}

export function sendPushUnsubscribe(team: number, endpoint: string) {
  ws?.send(JSON.stringify({ type: 'pushUnsubscribe', team, endpoint }));
}

export function sendPushTest(team: number) {
  ws?.send(JSON.stringify({ type: 'pushTest', team }));
}

// ── Match State ─────────────────────────────────────────────────────

export function useMatchState(): MatchState | null {
  const [state, setState] = useState<MatchState | null>(currentMatchState);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('matchState', handler);
    return () => events.removeEventListener('matchState', handler);
  }, []);

  return state;
}

// ── Network Stats ───────────────────────────────────────────────────

export function useNetworkStats(): NetworkStats | null {
  const [state, setState] = useState<NetworkStats | null>(currentNetworkStats);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('networkStats', handler);
    return () => events.removeEventListener('networkStats', handler);
  }, []);

  return state;
}

// ── Subnet Scan ─────────────────────────────────────────────────────

export function useSubnetScan(): SubnetScanResults | null {
  const [state, setState] = useState<SubnetScanResults | null>(currentSubnetScan);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('subnetScan', handler);
    return () => events.removeEventListener('subnetScan', handler);
  }, []);

  return state;
}

// ── mDNS Activity ───────────────────────────────────────────────────

export function useMdnsActivity(): MdnsActivity | null {
  const [state, setState] = useState<MdnsActivity | null>(currentMdnsActivity);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('mdnsActivity', handler);
    return () => events.removeEventListener('mdnsActivity', handler);
  }, []);

  return state;
}

/** The resolved name for one guest-network IP, or null. */
export function useHostnameFor(ip: string | undefined): string | null {
  return useStateSlice(
    'hostnamesState',
    () => currentHostnames,
    hostnames => (ip && hostnames[ip]) || null,
  );
}

// ── Station match commands ───────────────────────────────────────────

/** Join a station to a specific alliance (decoupled from physical port). */
export function sendStationJoinAlliance(station: StationName, alliance: Alliance) {
  ws?.send(JSON.stringify({ type: 'stationJoinAlliance', station, alliance }));
}

/** Save a team config to the server without assigning it to a station. */
export function sendSaveTeam(ssid: string, wpaKey: string) {
  ws?.send(JSON.stringify({ type: 'saveSavedTeam', ssid, wpaKey }));
}

/** Whether a saved robot connects by itself when its radio is heard. */
export function sendSetRobotAutoConnect(ssid: string, autoConnect: boolean) {
  ws?.send(JSON.stringify({ type: 'setRobotAutoConnect', ssid, autoConnect }));
}

/** Remove a saved team config from the server. */
export function sendRemoveSavedTeam(ssid: string) {
  ws?.send(JSON.stringify({ type: 'removeSavedTeam', ssid }));
}

/** Enable a previously-saved robot by SSID — server looks up the passphrase. */
export function sendEnableSavedRobot(station: StationName, ssid: string) {
  ws?.send(JSON.stringify({ type: 'enableSavedRobot', ssid, station }));
}

export function sendStationLeave(station: StationName) {
  ws?.send(JSON.stringify({ type: 'stationLeave', station }));
}

export function sendStationReady(station: StationName, ready: boolean) {
  ws?.send(JSON.stringify({ type: 'stationReady', station, ready }));
}

export function sendStationStartMatch() {
  ws?.send(JSON.stringify({ type: 'stationStartMatch' }));
}

export function sendStationPauseMatch() {
  stopDelivery.press({ type: 'stationPauseMatch' });
}

export function sendStationResumeMatch() {
  ws?.send(JSON.stringify({ type: 'stationResumeMatch' }));
}

export function sendUpdateMatchConfig(config: MatchConfig) {
  ws?.send(JSON.stringify({ type: 'updateMatchConfig', config }));
}

// ── Admin Commands ──────────────────────────────────────────────────

// ── Match Controller Commands ────────────────────────────────────────

export function sendMatchCreate() {
  ws?.send(JSON.stringify({ type: 'matchCreate' }));
}

export function sendMatchAbortCountdown() {
  stopDelivery.press({ type: 'matchAbortCountdown' });
}

export function sendMatchCancel() {
  ws?.send(JSON.stringify({ type: 'matchCancel' }));
}

/** A team page clears a set-up match nobody has joined, so the Wi-Fi
 *  request it was holding goes through. The server refuses if anyone has
 *  joined since. */
export function sendStationClearEmptyMatch(team: number | undefined) {
  ws?.send(JSON.stringify({ type: 'stationClearEmptyMatch', team }));
}

export function sendMatchClear() {
  ws?.send(JSON.stringify({ type: 'matchClear' }));
}

export function sendMatchSwapStation(station: StationName) {
  ws?.send(JSON.stringify({ type: 'matchSwapStation', station }));
}

export function sendMatchKickStation(station: StationName) {
  ws?.send(JSON.stringify({ type: 'matchKickStation', station }));
}

/** Staff override: ready a station whose Driver Station the field can't hear. */
export function sendMatchForceStationReady(station: StationName) {
  ws?.send(JSON.stringify({ type: 'matchForceStationReady', station }));
}

export function sendMatchSetAutoWinner(winner: Alliance) {
  ws?.send(JSON.stringify({ type: 'matchSetAutoWinner', winner }));
}

/** Tally a lap or a penalty for one alliance in a speed challenge. Deltas,
 *  so two people tapping at once can't clobber each other's count. */
export function sendMatchChallengeAdjust(alliance: Alliance, change: { laps?: number; penalties?: number }) {
  ws?.send(JSON.stringify({ type: 'matchChallengeAdjust', alliance, ...change }));
}

/** Stop the clock for one alliance in a stopwatch challenge. */
export function sendMatchChallengeFinish(alliance: Alliance) {
  ws?.send(JSON.stringify({ type: 'matchChallengeFinish', alliance }));
}

/** Line ref: this alliance's running robot is home — send the next one, or
 *  stop the clock if it was the last. */
export function sendMatchRelayAdvance(alliance: Alliance) {
  ws?.send(JSON.stringify({ type: 'matchRelayAdvance', alliance }));
}

/** Host opens or retracts the ready check. */
export function sendMatchRequestReady(requested: boolean) {
  ws?.send(JSON.stringify({ type: 'matchRequestReady', requested }));
}

/** Host marks a staff role required / not required for this match. */
export function sendMatchStaffIgnore(role: StaffRole, ignored: boolean) {
  ws?.send(JSON.stringify({ type: 'matchStaffIgnore', role, ignored }));
}

// ── Staff Commands (from /staff pages) ───────────────────────────────

export function sendStaffReady(role: StaffRole, ready: boolean) {
  ws?.send(JSON.stringify({ type: 'staffReady', role, ready }));
}

export function sendStaffHeartbeat(role: StaffRole) {
  // Fired on a timer from page mount, so unlike user-action sends it can race
  // the socket still CONNECTING — send() then throws and crashes the page.
  if (ws?.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ type: 'staffHeartbeat', role }));
}

export function sendStationSelfDisable(station: StationName) {
  stopDelivery.press({ type: 'stationSelfDisable', station });
}

/** Out of a match: stop the robot from the team's page, or let it drive again. */
export function sendStationTeamStop(station: StationName, stop: boolean) {
  if (stop) stopDelivery.press({ type: 'stationTeamStop', station, stop });
  else ws?.send(JSON.stringify({ type: 'stationTeamStop', station, stop }));
}

export function sendStationSelfUndisable(station: StationName) {
  ws?.send(JSON.stringify({ type: 'stationSelfUndisable', station }));
}

export function sendStationSelfEStop(station: StationName) {
  stopDelivery.press({ type: 'stationSelfEStop', station });
}

export function sendStationSelfAStop(station: StationName) {
  stopDelivery.press({ type: 'stationSelfAStop', station });
}

export function sendStationClearAStop(station: StationName) {
  ws?.send(JSON.stringify({ type: 'stationClearAStop', station }));
}

/** Cancel Match: end the running or paused match. Only its robots stop. */
export function sendAdminStopMatch() {
  stopDelivery.press({ type: 'adminStopMatch' });
}

/** Latch the field E-Stop: every robot on the field stops until cleared. */
export function sendAdminGlobalEStop() {
  stopDelivery.press({ type: 'adminGlobalEStop' });
}

export function sendAdminClearFieldEStop() {
  ws?.send(JSON.stringify({ type: 'adminClearFieldEStop' }));
}

export function sendAdminStationEStop(station: StationName) {
  stopDelivery.press({ type: 'adminStationEStop', station });
}

export function sendAdminStationDisable(station: StationName) {
  stopDelivery.press({ type: 'adminStationDisable', station });
}

export function sendAdminStationEnable(station: StationName) {
  ws?.send(JSON.stringify({ type: 'adminStationEnable', station }));
}

export function sendAdminClearEStop(station?: StationName) {
  ws?.send(JSON.stringify({ type: 'adminClearEStop', station }));
}

/** Field reset: empty the radio and drop waiting Wi-Fi requests (admin). */
export function sendAdminClearAllStations() {
  ws?.send(JSON.stringify({ type: 'adminClearAllStations' }));
}

/** Field reset: restart the backend gracefully (admin). */
export function sendAdminRestart() {
  ws?.send(JSON.stringify({ type: 'adminRestart' }));
}

// ── Route Preferences ───────────────────────────────────────────────

export function useRoutePreferenceState(): RoutePreferenceState | null {
  const [state, setState] = useState<RoutePreferenceState | null>(currentRoutePreferenceState);

  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent).detail);
    events.addEventListener('routePreferenceState', handler);
    return () => events.removeEventListener('routePreferenceState', handler);
  }, []);

  return state;
}

export function sendRoutePreference(station: RoutePreferenceMsg['station']) {
  ws?.send(JSON.stringify({ type: 'routePreference', station } satisfies RoutePreferenceMsg));
}

/**
 * Send a "drive" action to the server to start or stop driving a station's robot.
 * Unlike sendRoutePreference (which only sets the forward ip rule), this sets up
 * both the forward path (ip rule) AND the reverse path (DNAT).
 */
export function sendDrive(station: DriveAction['station']) {
  ws?.send(JSON.stringify({ type: 'drive', station } satisfies DriveAction));
}

// ── Pending Commit ──────────────────────────────────────────────────

export function usePendingCommit(): boolean {
  const [pending, setPending] = useState(currentPendingCommit);

  useEffect(() => {
    const handler = (e: Event) => setPending((e as CustomEvent<PendingCommitState>).detail.pending);
    events.addEventListener('pendingCommitState', handler);
    return () => events.removeEventListener('pendingCommitState', handler);
  }, []);

  return pending;
}

/** The whole pending-commit message: what is held and why, and what is
 *  waiting for robots to be disabled. */
export function usePendingCommitState(): PendingCommitState {
  const [state, setState] = useState<PendingCommitState>(currentPendingCommitState);

  useEffect(() => {
    setState(currentPendingCommitState);
    const handler = (e: Event) => setState((e as CustomEvent<PendingCommitState>).detail);
    events.addEventListener('pendingCommitState', handler);
    return () => events.removeEventListener('pendingCommitState', handler);
  }, []);

  return state;
}

/** The backend's held changes: requests parked until the match is over,
 *  the admin hold is lifted, or staff apply them. null = a release. */
export function useBackendStagedChanges(): Record<string, StagedStationChange | null> {
  const [staged, setStaged] = useState(currentStagedChanges);

  useEffect(() => {
    const handler = (e: Event) => setStaged((e as CustomEvent<PendingCommitState>).detail.stagedChanges ?? {});
    events.addEventListener('pendingCommitState', handler);
    return () => events.removeEventListener('pendingCommitState', handler);
  }, []);

  return staged;
}

/** Get per-station last-linked timestamps from the backend. */
export function useLastLinked(): Partial<Record<StationName, number>> {
  const [timestamps, setTimestamps] = useState(currentLastLinked);

  useEffect(() => {
    setTimestamps(currentLastLinked);
    const handler = (e: Event) => setTimestamps((e as CustomEvent<LastLinkedState>).detail.timestamps);
    events.addEventListener('lastLinkedState', handler);
    return () => events.removeEventListener('lastLinkedState', handler);
  }, []);

  return timestamps;
}

/** Staff "Apply now": apply every held change regardless of the hold. */
export function sendApplyConfig() {
  ws?.send(JSON.stringify({ type: 'applyConfig' }));
}

/** The match page's switch: hold teams' Wi-Fi requests while a match is set
 *  up or just over. A running match holds them either way. */
export function sendMatchHoldWifi(hold: boolean) {
  ws?.send(JSON.stringify({ type: 'matchHoldWifi', hold }));
}

// ── Team Checks ─────────────────────────────────────────────────────

export function useTeamCheckResults(station: StationName | null): TeamCheckResults | null {
  const [results, setResults] = useState<TeamCheckResults | null>(
    station ? (currentTeamCheckResults.get(station) ?? null) : null,
  );

  useEffect(() => {
    setResults(station ? (currentTeamCheckResults.get(station) ?? null) : null);
    if (!station) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<TeamCheckResults>).detail;
      if (detail.station === station) setResults(detail);
    };
    events.addEventListener('teamCheckResults', handler);
    return () => events.removeEventListener('teamCheckResults', handler);
  }, [station]);

  return results;
}

export function sendRunTeamChecks(station: StationName) {
  ws?.send(JSON.stringify({ type: 'runTeamChecks', station } satisfies RunTeamChecks));
}

// ── Robot Test State ──────────────────────────────────────────────────

let currentRobotTestState: RobotTestState | null = null;

function handleRobotTestState(state: RobotTestState) {
  currentRobotTestState = state;
  events.dispatchEvent(new CustomEvent('robotTestState', { detail: state }));
}

export function useRobotTestState(): RobotTestState | null {
  const [state, setState] = useState<RobotTestState | null>(currentRobotTestState);

  useEffect(() => {
    setState(currentRobotTestState);
    const handler = (e: Event) => setState((e as CustomEvent<RobotTestState>).detail);
    events.addEventListener('robotTestState', handler);
    return () => events.removeEventListener('robotTestState', handler);
  }, []);

  return state;
}

// ── Firmware Update Progress ─────────────────────────────────────────

let currentFirmwareProgress: FirmwareUpdateProgress | null = null;

function handleFirmwareProgress(progress: FirmwareUpdateProgress) {
  currentFirmwareProgress = progress;
  events.dispatchEvent(new CustomEvent('firmwareProgress', { detail: progress }));
}

export function useFirmwareUpdateProgress(): FirmwareUpdateProgress | null {
  const [progress, setProgress] = useState<FirmwareUpdateProgress | null>(currentFirmwareProgress);

  useEffect(() => {
    setProgress(currentFirmwareProgress);
    const handler = (e: Event) => setProgress((e as CustomEvent<FirmwareUpdateProgress>).detail);
    events.addEventListener('firmwareProgress', handler);
    return () => events.removeEventListener('firmwareProgress', handler);
  }, []);

  return progress;
}

// ── Radio Configure Progress ─────────────────────────────────────────

let currentRadioConfigureProgress: RadioConfigureProgress | null = null;

function handleRadioConfigureProgress(progress: RadioConfigureProgress) {
  currentRadioConfigureProgress = progress;
  events.dispatchEvent(new CustomEvent('radioConfigureProgress', { detail: progress }));
}

export function useRadioConfigureProgress(): RadioConfigureProgress | null {
  const [progress, setProgress] = useState<RadioConfigureProgress | null>(currentRadioConfigureProgress);

  useEffect(() => {
    setProgress(currentRadioConfigureProgress);
    const handler = (e: Event) => setProgress((e as CustomEvent<RadioConfigureProgress>).detail);
    events.addEventListener('radioConfigureProgress', handler);
    return () => events.removeEventListener('radioConfigureProgress', handler);
  }, []);

  return progress;
}

export function sendRadioConfigureRequest(teamNumber: number, wpaKey6: string, wpaKey24?: string, ssidSuffix?: string) {
  ws?.send(
    JSON.stringify({
      type: 'radioConfigureRequest',
      teamNumber,
      wpaKey6,
      wpaKey24,
      ssidSuffix,
    } satisfies RadioConfigureRequest),
  );
}

// ── Firmware Store State ─────────────────────────────────────────────

import type { FirmwareEntry } from '../../../src/firmwareStore';

let currentFirmwareEntries: FirmwareEntry[] = [];

function handleFirmwareStoreUpdate(entries: FirmwareEntry[]) {
  currentFirmwareEntries = entries;
  events.dispatchEvent(new CustomEvent('firmwareStoreUpdate', { detail: entries }));
}

export function useFirmwareStore(): FirmwareEntry[] {
  const [entries, setEntries] = useState<FirmwareEntry[]>(currentFirmwareEntries);

  useEffect(() => {
    setEntries(currentFirmwareEntries);
    const handler = (e: Event) => setEntries((e as CustomEvent<FirmwareEntry[]>).detail);
    events.addEventListener('firmwareStoreUpdate', handler);
    return () => events.removeEventListener('firmwareStoreUpdate', handler);
  }, []);

  return entries;
}

export function sendFirmwareUpdateRequest(wpaKey?: string, wpaKey24?: string, skipReconfigure?: boolean) {
  ws?.send(
    JSON.stringify({
      type: 'firmwareUpdateRequest',
      wpaKey,
      wpaKey24,
      skipReconfigure,
    } satisfies FirmwareUpdateRequest),
  );
}

// ── Score State ──────────────────────────────────────────────────────

let currentScoreState: ScoreState | null = null;

function handleScoreState(state: ScoreState) {
  currentScoreState = state;
  events.dispatchEvent(new CustomEvent('scoreState', { detail: state }));
}

export function useScoreState(): ScoreState | null {
  const [state, setState] = useState<ScoreState | null>(currentScoreState);

  useEffect(() => {
    setState(currentScoreState);
    const handler = (e: Event) => setState((e as CustomEvent<ScoreState>).detail);
    events.addEventListener('scoreState', handler);
    return () => events.removeEventListener('scoreState', handler);
  }, []);

  return state;
}

// ── Cast Control ─────────────────────────────────────────────────────

function handleStopCast() {
  // On receiver (Chromecast): stop the Cast app
  try {
    if (window.__isCastReceiver && typeof cast !== 'undefined' && cast.framework) {
      cast.framework.CastReceiverContext.getInstance().stop();
    }
  } catch {
    // Not a receiver
  }
}

export function sendStopCast(receiverId?: string) {
  ws?.send(JSON.stringify({ type: 'stopCast', receiverId } satisfies StopCast));
}

// ── Cast Receiver List ──────────────────────────────────────────────

let currentCastReceivers: CastReceiverList['receivers'] = [];

function handleCastReceiverList(msg: CastReceiverList) {
  currentCastReceivers = msg.receivers;
  events.dispatchEvent(new CustomEvent('castReceiverList', { detail: msg.receivers }));
}

function handleCastReceiverSwap(msg: CastReceiverSwap) {
  // On a TV: apply the swap
  if (IS_DISPLAY) {
    localStorage.setItem('scoreboard-swap', msg.swapped ? '1' : '0');
    window.location.reload();
  }
}

function handleCastReceiverMute(msg: CastReceiverMute) {
  // On a TV: apply the mute
  if (IS_DISPLAY) {
    localStorage.setItem('scoreboard-muted', msg.muted ? '1' : '0');
    window.location.reload();
  }
}

function handleCastReceiverChecks(msg: CastReceiverChecks) {
  // On a TV: show or hide the setup checks
  if (IS_DISPLAY) {
    localStorage.setItem('scoreboard-checks', msg.checks ? '1' : '0');
    window.location.reload();
  }
}

function handleCastReceiverView(msg: CastReceiverView) {
  // On a TV: switch between the scoreboard and the leaderboard
  if (IS_DISPLAY) {
    localStorage.setItem('scoreboard-view', msg.view);
    window.location.reload();
  }
}

export function useCastReceivers(): CastReceiverList['receivers'] {
  const [receivers, setReceivers] = useState(currentCastReceivers);

  useEffect(() => {
    setReceivers(currentCastReceivers);
    const handler = (e: Event) => setReceivers((e as CustomEvent<CastReceiverList['receivers']>).detail);
    events.addEventListener('castReceiverList', handler);
    return () => events.removeEventListener('castReceiverList', handler);
  }, []);

  return receivers;
}

export function sendCastReceiverSwap(receiverId: string, swapped: boolean) {
  ws?.send(JSON.stringify({ type: 'castReceiverSwap', receiverId, swapped } satisfies CastReceiverSwap));
}

export function sendCastReceiverMute(receiverId: string, muted: boolean) {
  ws?.send(JSON.stringify({ type: 'castReceiverMute', receiverId, muted } satisfies CastReceiverMute));
}

export function sendCastReceiverChecks(receiverId: string, checks: boolean) {
  ws?.send(JSON.stringify({ type: 'castReceiverChecks', receiverId, checks } satisfies CastReceiverChecks));
}

export function sendCastReceiverView(receiverId: string, view: ScoreboardView) {
  ws?.send(JSON.stringify({ type: 'castReceiverView', receiverId, view } satisfies CastReceiverView));
}

/** Rank today's speed challenge runs, or every run in history. */
export function sendChallengeLeaderboardScope(scope: LeaderboardScope) {
  ws?.send(JSON.stringify({ type: 'challengeLeaderboardScope', scope } satisfies ChallengeLeaderboardScope));
}

/** Show or hide the speed challenge leaderboard on the scoreboard TVs. */
export function sendChallengeLeaderboardOnTv(show: boolean) {
  ws?.send(JSON.stringify({ type: 'challengeLeaderboardOnTv', show } satisfies ChallengeLeaderboardOnTv));
}

/** The robot camera staff have put over the scoreboard TVs, if any (on site only). */
export function useMainDisplayCamera(): MainDisplayCamera | null {
  const [camera, setCamera] = useState<MainDisplayCamera | null>(currentMainDisplayCamera);
  useEffect(() => {
    setCamera(currentMainDisplayCamera);
    const handler = (e: Event) => setCamera((e as CustomEvent<MainDisplayCamera | null>).detail);
    events.addEventListener('mainDisplayCamera', handler);
    return () => events.removeEventListener('mainDisplayCamera', handler);
  }, []);
  return camera;
}

/** Staff: put a robot camera on the main display, or take it down with null. */
export function sendMainDisplayCamera(camera: MainDisplayCameraSet['camera']) {
  ws?.send(JSON.stringify({ type: 'mainDisplayCameraSet', camera } satisfies MainDisplayCameraSet));
}

/** Ask the server to play the "get ready" attention sound everywhere. */
export function sendPlayGetReady() {
  ws?.send(JSON.stringify({ type: 'playGetReady' } satisfies PlayGetReady));
}

/** Subscribe to the server-broadcast "get ready" signal. Returns unsubscribe. */
export function onPlayGetReady(fn: () => void): () => void {
  const handler = () => fn();
  events.addEventListener('playGetReady', handler);
  return () => events.removeEventListener('playGetReady', handler);
}

export function sendCastReceiverRegister(display: Omit<CastReceiverRegister, 'type'>) {
  ws?.send(JSON.stringify({ type: 'castReceiverRegister', ...display } satisfies CastReceiverRegister));
}

// ── Server Responses ─────────────────────────────────────────────────

export interface ServerResponse {
  severity: 'info' | 'error';
  message: string;
}

/** Subscribe to server info/error responses. Returns the latest response (auto-clears after 5s). */
export function useServerResponse(): ServerResponse | null {
  const [response, setResponse] = useState<ServerResponse | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ServerResponse>).detail;
      setResponse(detail);
      // Auto-clear after 5 seconds
      setTimeout(() => setResponse(prev => (prev === detail ? null : prev)), 5000);
    };
    events.addEventListener('serverResponse', handler);
    return () => events.removeEventListener('serverResponse', handler);
  }, []);

  return response;
}

// ── API Key Management ──────────────────────────────────────────────

let currentApiKeyState: ApiKeyState | null = null;

function handleApiKeyState(state: ApiKeyState) {
  currentApiKeyState = state;
  events.dispatchEvent(new CustomEvent('apiKeyState', { detail: state }));
}

function handleApiKeyCreated(msg: ApiKeyCreated) {
  events.dispatchEvent(new CustomEvent('apiKeyCreated', { detail: msg }));
}

export function useApiKeyState(): ApiKeyState | null {
  const [state, setState] = useState<ApiKeyState | null>(currentApiKeyState);

  useEffect(() => {
    setState(currentApiKeyState);
    const handler = (e: Event) => setState((e as CustomEvent<ApiKeyState>).detail);
    events.addEventListener('apiKeyState', handler);
    return () => events.removeEventListener('apiKeyState', handler);
  }, []);

  return state;
}

/** Subscribe to one-time key creation events (contains the full key value). */
export function useApiKeyCreatedEvent(callback: (msg: ApiKeyCreated) => void) {
  useEffect(() => {
    const handler = (e: Event) => callback((e as CustomEvent<ApiKeyCreated>).detail);
    events.addEventListener('apiKeyCreated', handler);
    return () => events.removeEventListener('apiKeyCreated', handler);
  }, [callback]);
}

export function sendCreateApiKey(label: string) {
  ws?.send(JSON.stringify({ type: 'createApiKey', label }));
}

export function sendRevokeApiKey(id: string) {
  ws?.send(JSON.stringify({ type: 'revokeApiKey', id }));
}

export function sendReactivateApiKey(id: string) {
  ws?.send(JSON.stringify({ type: 'reactivateApiKey', id }));
}

export function sendDeleteApiKey(id: string) {
  ws?.send(JSON.stringify({ type: 'deleteApiKey', id }));
}

export function sendApprovePendingDevice(id: string, label: string) {
  ws?.send(JSON.stringify({ type: 'approvePendingDevice', id, label }));
}

export function sendDismissPendingDevice(id: string) {
  ws?.send(JSON.stringify({ type: 'dismissPendingDevice', id }));
}

// ── External Access Token Management ─────────────────────────────────

let currentExternalAccessState: ExternalAccessState | null = null;

function handleExternalAccessState(state: ExternalAccessState) {
  currentExternalAccessState = state;
  events.dispatchEvent(new CustomEvent('externalAccessState', { detail: state }));
}

function handleExternalAccessTokenCreated(msg: ExternalAccessTokenCreated) {
  events.dispatchEvent(new CustomEvent('externalAccessTokenCreated', { detail: msg }));
}

export function useExternalAccessState(): ExternalAccessState | null {
  const [state, setState] = useState<ExternalAccessState | null>(currentExternalAccessState);

  useEffect(() => {
    setState(currentExternalAccessState);
    const handler = (e: Event) => setState((e as CustomEvent<ExternalAccessState>).detail);
    events.addEventListener('externalAccessState', handler);
    return () => events.removeEventListener('externalAccessState', handler);
  }, []);

  return state;
}

/** Subscribe to one-time token creation events (contains the raw token for sharing). */
export function useExternalAccessTokenCreatedEvent(callback: (msg: ExternalAccessTokenCreated) => void) {
  useEffect(() => {
    const handler = (e: Event) => callback((e as CustomEvent<ExternalAccessTokenCreated>).detail);
    events.addEventListener('externalAccessTokenCreated', handler);
    return () => events.removeEventListener('externalAccessTokenCreated', handler);
  }, [callback]);
}

export function sendCreateExternalAccessToken(label: string) {
  ws?.send(JSON.stringify({ type: 'createExternalAccessToken', label }));
}

export function sendRevokeExternalAccessToken(id: string) {
  ws?.send(JSON.stringify({ type: 'revokeExternalAccessToken', id }));
}

// ── Drive Session State ──────────────────────────────────────────────

let currentDriveSessionState: DriveSessionState | null = null;

function handleDriveSessionState(state: DriveSessionState) {
  currentDriveSessionState = state;
  events.dispatchEvent(new CustomEvent('driveSessionState', { detail: state }));
}

export function useDriveSessionState(): DriveSessionState | null {
  const [state, setState] = useState<DriveSessionState | null>(currentDriveSessionState);

  useEffect(() => {
    setState(currentDriveSessionState);
    const handler = (e: Event) => setState((e as CustomEvent<DriveSessionState>).detail);
    events.addEventListener('driveSessionState', handler);
    return () => events.removeEventListener('driveSessionState', handler);
  }, []);

  return state;
}

/**
 * The station whose robot this browser's laptop drives (a drive session for
 * its IP), or null. Not the route preference: that only says where this
 * device's traffic to the team subnet goes, and a team page sets it on load
 * without driving anything.
 */
export function useMyDriveStation(): StationName | null {
  const drive = useDriveSessionState();
  const yourIp = useRoutePreferenceState()?.yourIp;
  if (!drive || !yourIp) return null;
  for (const [station, session] of Object.entries(drive.sessions)) {
    if (session?.dsIp === yourIp) return station as StationName;
  }
  return null;
}

// ── Driver Station guard ─────────────────────────────────────────────

let currentDsClient: DsClientState | null = null;

function handleDsClientState(state: DsClientState) {
  currentDsClient = state;
  events.dispatchEvent(new CustomEvent('dsClientState', { detail: state }));
}

/** Whether the server takes this device for a Driver Station. `null` until it
 *  has said. Live: follows a DS starting up or going stale on this machine. */
export function useDsClientState(): DsClientState | null {
  const [state, setState] = useState(currentDsClient);

  useEffect(() => {
    setState(currentDsClient);
    const handler = (e: Event) => setState((e as CustomEvent<DsClientState>).detail);
    events.addEventListener('dsClientState', handler);
    return () => events.removeEventListener('dsClientState', handler);
  }, []);

  return state;
}

/** Tell the server a hostname match is a coincidence. */
export function sendDsClientDismiss() {
  sessionStorage.setItem(NOT_A_DS_KEY, '1');
  ws?.send(JSON.stringify({ type: 'dsClientDismiss' }));
}

// ── Guest Host Names ─────────────────────────────────────────────────

let currentHostnames: HostnamesState['hostnames'] = {};

function handleHostnamesState(state: HostnamesState) {
  currentHostnames = state.hostnames;
  events.dispatchEvent(new CustomEvent('hostnamesState', { detail: state }));
}

/** Resolved device names for guest-network hosts (DS laptops etc.), keyed by IP. */
export function useHostnames(): HostnamesState['hostnames'] {
  const [hostnames, setHostnames] = useState(currentHostnames);

  useEffect(() => {
    setHostnames(currentHostnames);
    const handler = (e: Event) => setHostnames((e as CustomEvent<HostnamesState>).detail.hostnames);
    events.addEventListener('hostnamesState', handler);
    return () => events.removeEventListener('hostnamesState', handler);
  }, []);

  return hostnames;
}

// ── Robot Wi-Fi Scan ─────────────────────────────────────────────────

let currentRobotWifiScan: RobotWifiScanState | null = null;

/** Robots' 2.4 GHz networks pFMS hears nearby, matched against saved
 *  robots. Null until the server says (older servers never do). */
export function useRobotWifiScan(): RobotWifiScanState | null {
  const [state, setState] = useState(currentRobotWifiScan);

  useEffect(() => {
    setState(currentRobotWifiScan);
    const handler = (e: Event) => setState((e as CustomEvent<RobotWifiScanState>).detail);
    events.addEventListener('robotWifiScan', handler);
    return () => events.removeEventListener('robotWifiScan', handler);
  }, []);

  return state;
}

/** "Test connection": try the field's passphrase for a stalled station on
 *  its robot's network (rate-limited on the server). */
export function sendRobotWifiTest(station: StationName) {
  ws?.send(JSON.stringify({ type: 'robotWifiTest', station } satisfies RobotWifiTest));
}

// ── Software update ─────────────────────────────────────────────────

let currentSelfUpdate: SelfUpdateStatus | null = null;

/** Installed version, newest published build, and the updater's progress.
 *  Null until the server says (older servers never do). */
export function useSelfUpdate(): SelfUpdateStatus | null {
  const [state, setState] = useState(currentSelfUpdate);

  useEffect(() => {
    setState(currentSelfUpdate);
    const handler = (e: Event) => setState((e as CustomEvent<SelfUpdateStatus>).detail);
    events.addEventListener('selfUpdate', handler);
    return () => events.removeEventListener('selfUpdate', handler);
  }, []);

  return state;
}

/** Look for a new build now (admin). */
export function sendSelfUpdateCheck() {
  ws?.send(JSON.stringify({ type: 'selfUpdateCheck' }));
}

/** Install the newest build and restart into it (admin). */
export function sendSelfUpdateApply() {
  ws?.send(JSON.stringify({ type: 'selfUpdateApply' }));
}

// ── 6 GHz watch ─────────────────────────────────────────────────────

let currentSixGhzWatch: SixGhzWatchState | null = null;

/** Access points heard on 6 GHz, and the ones using a team's network name
 *  that aren't the field. Null until the server says (older servers never
 *  do). */
export function useSixGhzWatch(): SixGhzWatchState | null {
  const [state, setState] = useState(currentSixGhzWatch);

  useEffect(() => {
    setState(currentSixGhzWatch);
    const handler = (e: Event) => setState((e as CustomEvent<SixGhzWatchState>).detail);
    events.addEventListener('sixGhzWatch', handler);
    return () => events.removeEventListener('sixGhzWatch', handler);
  }, []);

  return state;
}

// ── Wireless cards (admin) ──────────────────────────────────────────

let currentWifiCards: WifiCardsState | null = null;

/** The pFMS host's wireless cards, what each is doing, and recent test
 *  joins. Null until the server says (older servers never do). */
export function useWifiCards(): WifiCardsState | null {
  const [state, setState] = useState(currentWifiCards);

  useEffect(() => {
    setState(currentWifiCards);
    const handler = (e: Event) => setState((e as CustomEvent<WifiCardsState>).detail);
    events.addEventListener('wifiCards', handler);
    return () => events.removeEventListener('wifiCards', handler);
  }, []);

  return state;
}

/** Have a card join a network briefly as a test (admin). */
export function sendWifiTestJoin(iface: string, ssid: string, passphrase?: string) {
  ws?.send(
    JSON.stringify({
      type: 'wifiTestJoin',
      iface,
      ssid,
      ...(passphrase && { passphrase }),
    } satisfies WifiTestJoin),
  );
}

export function sendScoreReset() {
  ws?.send(JSON.stringify({ type: 'scoreReset' }));
}

// ── Port Bridge ─────────────────────────────────────────────────────

export function usePortBridgeState(): PortBridgeState | null {
  return useStateSlice(
    'portBridgeState',
    () => currentPortBridgeState,
    state => state,
  );
}

/** Request to bridge a physical port to a station, or unbind (portVlanId=null). */
export function sendPortBridge(station: StationName, portVlanId: number | null) {
  ws?.send(JSON.stringify({ type: 'portBridge', station, portVlanId } satisfies PortBridgeRequest));
}

// ── Tests On A Field Port ───────────────────────────────────────────

let currentStationTestStates: Partial<Record<StationName, StationTestState>> = {};

function handleStationTestState(state: StationTestState) {
  const { [state.station]: _, ...others } = currentStationTestStates;
  // A stopped session is signaled by phase 'disabled' with zeroed port fields.
  const stopped = state.testState.phase === 'disabled' && state.portVlanId === 0;
  currentStationTestStates = stopped ? others : { ...others, [state.station]: state };
  events.dispatchEvent(new CustomEvent('stationTestState'));
}

/** Every robot being tested on a field port, by station. */
export function useStationTestStates(): Partial<Record<StationName, StationTestState>> {
  return useStateSlice(
    'stationTestState',
    () => currentStationTestStates,
    states => states,
  );
}

export function sendStationTestModeRequest(station: StationName, portVlanId: number) {
  ws?.send(JSON.stringify({ type: 'stationTestModeRequest', station, portVlanId } satisfies StationTestModeRequest));
}

export function sendStationTestModeStop(station: StationName) {
  ws?.send(JSON.stringify({ type: 'stationTestModeStop', station } satisfies StationTestModeStop));
}

export function sendStationRadioConfigureRequest(
  station: StationName,
  teamNumber: number,
  wpaKey6: string,
  wpaKey24?: string,
  ssidSuffix?: string,
) {
  ws?.send(
    JSON.stringify({ type: 'stationRadioConfigureRequest', station, teamNumber, wpaKey6, wpaKey24, ssidSuffix }),
  );
}

export function sendStationFirmwareUpdateRequest(
  station: StationName,
  wpaKey?: string,
  wpaKey24?: string,
  skipReconfigure?: boolean,
) {
  ws?.send(JSON.stringify({ type: 'stationFirmwareUpdateRequest', station, wpaKey, wpaKey24, skipReconfigure }));
}

// ── Support System ──────────────────────────────────────────────────

export function useSupportState(): SupportState | null {
  const [state, setState] = useState<SupportState | null>(currentSupportState);

  useEffect(() => {
    setState(currentSupportState);
    const handler = (e: Event) => setState((e as CustomEvent<SupportState>).detail);
    events.addEventListener('supportState', handler);
    return () => events.removeEventListener('supportState', handler);
  }, []);

  return state;
}

/** Subscribe to chat messages for a specific session. */
export function useSupportChatMessages(sessionId: string): SupportChatMessage[] {
  const [messages, setMessages] = useState<SupportChatMessage[]>(() => {
    // Initialize from current support state
    const session = currentSupportState?.activeSessions.find(s => s.id === sessionId);
    return session?.messages ?? [];
  });

  useEffect(() => {
    // Re-initialize if state updates
    const session = currentSupportState?.activeSessions.find(s => s.id === sessionId);
    if (session) setMessages([...session.messages]);

    const handler = (e: Event) => {
      const msg = (e as CustomEvent<SupportChatMessage>).detail;
      if (msg.sessionId === sessionId) {
        setMessages(prev => [...prev, msg]);
      }
    };
    events.addEventListener('supportChatMessage', handler);
    return () => events.removeEventListener('supportChatMessage', handler);
  }, [sessionId]);

  return messages;
}

export function sendSubmitSupportIssue(
  tryingToDo: string,
  stepsPerformed: string,
  expected: string,
  actual: string,
  metadata: SupportMetadata,
  screenshotDataUrl?: string,
  recentLogs: string[] = [],
) {
  ws?.send(
    JSON.stringify({
      type: 'submitSupportIssue',
      tryingToDo,
      stepsPerformed,
      expected,
      actual,
      metadata,
      screenshotDataUrl,
      recentLogs,
    }),
  );
}

export function sendStartSupportChat(issueId?: string, senderName?: string) {
  ws?.send(JSON.stringify({ type: 'startSupportChat', issueId, senderName }));
}

export function sendSupportChatMessage(
  sessionId: string,
  text: string,
  screenshotDataUrl?: string,
  senderName?: string,
) {
  ws?.send(
    JSON.stringify({
      type: 'sendSupportChatMessage',
      sessionId,
      text,
      screenshotDataUrl,
      senderName,
    }),
  );
}

export function sendEndSupportChat(sessionId: string) {
  ws?.send(JSON.stringify({ type: 'endSupportChat', sessionId }));
}

export function sendCreateIssueFromChat(sessionId: string, tryingToDo: string, actual: string) {
  ws?.send(JSON.stringify({ type: 'createIssueFromChat', sessionId, tryingToDo, actual }));
}

// ── Admin Auth ──────────────────────────────────────────────────────

export function useAdminAuth(): AdminAuthResult | null {
  const [state, setState] = useState<AdminAuthResult | null>(currentAdminAuth);

  useEffect(() => {
    setState(currentAdminAuth);
    const handler = (e: Event) => setState((e as CustomEvent<AdminAuthResult>).detail);
    events.addEventListener('adminAuthResult', handler);
    return () => events.removeEventListener('adminAuthResult', handler);
  }, []);

  return state;
}

/** Whether this socket is logged in as admin — for pages anyone may open
 *  that show admin-only controls (the server checks again regardless). */
export function useIsAdmin(): boolean {
  return useAdminAuth()?.authenticated === true;
}

// ── Operator Auth ───────────────────────────────────────────────────

export function useOperatorAuth(): OperatorAuthResult | null {
  const [state, setState] = useState<OperatorAuthResult | null>(currentOperatorAuth);

  useEffect(() => {
    setState(currentOperatorAuth);
    const handler = (e: Event) => setState((e as CustomEvent<OperatorAuthResult>).detail);
    events.addEventListener('operatorAuthResult', handler);
    return () => events.removeEventListener('operatorAuthResult', handler);
  }, []);

  return state;
}

/** Whether this page should hold back operator actions. False until the server
 *  says otherwise; it checks again regardless. */
export function useOperatorLocked(): boolean {
  const auth = useOperatorAuth();
  const isAdmin = useIsAdmin();
  return !!auth?.required && !auth.authenticated && !isAdmin;
}

export function useOperatorDevices(): OperatorDevicesState | null {
  const [state, setState] = useState<OperatorDevicesState | null>(currentOperatorDevices);

  useEffect(() => {
    setState(currentOperatorDevices);
    const handler = (e: Event) => setState((e as CustomEvent<OperatorDevicesState>).detail);
    events.addEventListener('operatorDevicesState', handler);
    return () => events.removeEventListener('operatorDevicesState', handler);
  }, []);

  return state;
}

export function useOperatorPairing(): OperatorPairing | null {
  const [state, setState] = useState<OperatorPairing | null>(currentOperatorPairing);

  useEffect(() => {
    setState(currentOperatorPairing);
    const handler = (e: Event) => setState((e as CustomEvent<OperatorPairing>).detail);
    events.addEventListener('operatorPairing', handler);
    return () => events.removeEventListener('operatorPairing', handler);
  }, []);

  return state;
}

export function sendOperatorLogin(code: string) {
  ws?.send(JSON.stringify({ type: 'operatorLogin', code, name: deviceLabel() }));
}

export function sendOperatorLogout() {
  ws?.send(JSON.stringify({ type: 'operatorLogout' }));
}

export function sendOperatorPairStart(name: string) {
  ws?.send(JSON.stringify({ type: 'operatorPairStart', name }));
}

export function sendOperatorSetCode(code: string | null) {
  ws?.send(JSON.stringify({ type: 'operatorSetCode', code }));
}

/** Sign out one device, or every device with no id. */
export function sendOperatorRevokeDevice(id?: string) {
  ws?.send(JSON.stringify({ type: 'operatorRevokeDevice', id }));
}

export function sendAdminLogin(passphrase: string) {
  ws?.send(JSON.stringify({ type: 'adminLogin', passphrase }));
}

export function sendAdminCheckAuth(token: string) {
  ws?.send(JSON.stringify({ type: 'adminCheckAuth', token }));
}

export function sendAdminSetPassphrase(passphrase: string) {
  ws?.send(JSON.stringify({ type: 'adminSetPassphrase', passphrase }));
}

// ── Slack Config ────────────────────────────────────────────────────

export function useSlackConfigState(): SlackConfigState | null {
  const [state, setState] = useState<SlackConfigState | null>(currentSlackConfigState);

  useEffect(() => {
    setState(currentSlackConfigState);
    const handler = (e: Event) => setState((e as CustomEvent<SlackConfigState>).detail);
    events.addEventListener('slackConfigState', handler);
    return () => events.removeEventListener('slackConfigState', handler);
  }, []);

  return state;
}

// ── Setup wizard ────────────────────────────────────────────────────

/**
 * Live environment probe. Asking for it also registers this client as a
 * watcher, so the server keeps re-probing every few seconds while the page is
 * open — that's what makes a step go green as soon as it's fixed.
 */
export function useSetupProbe(): SetupProbeState | null {
  const [state, setState] = useState<SetupProbeState | null>(currentSetupProbeState);

  useEffect(() => {
    setState(currentSetupProbeState);
    const handler = (e: Event) => setState((e as CustomEvent<SetupProbeState>).detail);
    events.addEventListener('setupProbeState', handler);
    sendRequestSetupProbe();
    // Re-register after a reconnect, which drops the server's watcher set.
    const id = setInterval(sendRequestSetupProbe, 15_000);
    return () => {
      clearInterval(id);
      events.removeEventListener('setupProbeState', handler);
    };
  }, []);

  return state;
}

/** What is wrong with the field right now, as far as this client may know. */
export function useProblems(): ProblemsState | null {
  const [state, setState] = useState<ProblemsState | null>(currentProblems);

  useEffect(() => {
    setState(currentProblems);
    const handler = (e: Event) => setState((e as CustomEvent<ProblemsState>).detail);
    events.addEventListener('problemsState', handler);
    return () => events.removeEventListener('problemsState', handler);
  }, []);

  return state;
}

/** Press the button a problem offers (admin). */
export function sendResolveProblem(id: string) {
  ws?.send(JSON.stringify({ type: 'resolveProblem', id } satisfies ResolveProblem));
}

/** Persisted wizard progress and settings. */
export function useSetupConfig(): SetupConfigState | null {
  const [state, setState] = useState<SetupConfigState | null>(currentSetupConfigState);

  useEffect(() => {
    setState(currentSetupConfigState);
    const handler = (e: Event) => setState((e as CustomEvent<SetupConfigState>).detail);
    events.addEventListener('setupConfigState', handler);
    return () => events.removeEventListener('setupConfigState', handler);
  }, []);

  return state;
}

/**
 * Send once the socket is actually open.
 *
 * Most senders here are user-triggered, so the socket is long since open by
 * the time they fire. The setup page asks for a probe on mount, which races
 * the initial connection — and `send()` while CONNECTING throws
 * InvalidStateError, which would take the whole page down.
 */
function sendWhenOpen(payload: unknown) {
  const socket = ws;
  if (!socket) return;
  const data = JSON.stringify(payload);
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(data);
  } else if (socket.readyState === WebSocket.CONNECTING) {
    socket.addEventListener('open', () => socket.send(data), { once: true });
  }
}

export function sendRequestSetupProbe() {
  sendWhenOpen({ type: 'requestSetupProbe' });
}

/** Ask the server to install and enable the systemd service (setup wizard). */
export function sendInstallSystemdService() {
  sendWhenOpen({ type: 'installSystemdService' });
}

/** The answer to this page's service install, once it comes. */
export function useSystemdServiceInstallResult(): SystemdServiceInstallResult | null {
  const [state, setState] = useState<SystemdServiceInstallResult | null>(null);
  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent<SystemdServiceInstallResult>).detail);
    events.addEventListener('systemdServiceInstallResult', handler);
    return () => events.removeEventListener('systemdServiceInstallResult', handler);
  }, []);
  return state;
}

/** Ask the server to install every missing host tool (setup wizard). */
export function sendInstallHostTools() {
  sendWhenOpen({ type: 'installHostTools' });
}

/** Progress of a tool install this page asked for. */
export function useHostToolsInstall(): HostToolsInstallState | null {
  const [state, setState] = useState<HostToolsInstallState | null>(null);
  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent<HostToolsInstallState>).detail);
    events.addEventListener('hostToolsInstallState', handler);
    return () => events.removeEventListener('hostToolsInstallState', handler);
  }, []);
  return state;
}

let currentKiosk: KioskState | null = null;

/** Kiosk mode, once this page has sent `sendKioskWatch`. */
export function useKioskState(): KioskState | null {
  const [state, setState] = useState<KioskState | null>(currentKiosk);
  useEffect(() => {
    setState(currentKiosk);
    const handler = (e: Event) => setState((e as CustomEvent<KioskState>).detail);
    events.addEventListener('kioskState', handler);
    return () => events.removeEventListener('kioskState', handler);
  }, []);
  return state;
}

/** Have the server look at its display outputs, and keep this page informed. */
export function sendKioskWatch() {
  sendWhenOpen({ type: 'kioskWatch' });
}

export function sendKioskTurnOn(user: string, browser: KioskBrowserId) {
  sendWhenOpen({ type: 'kioskTurnOn', user, browser });
}

export function sendKioskTurnOff() {
  sendWhenOpen({ type: 'kioskTurnOff' });
}

export function sendKioskRestart() {
  sendWhenOpen({ type: 'kioskRestart' });
}

export function sendKioskRename(name: string) {
  sendWhenOpen({ type: 'kioskRename', name });
}

/** `undefined` clears a setting; it goes over the wire as `null`, since
 *  JSON would drop it. */
export function sendUpdateSetupSettings(settings: Partial<SetupSettings>) {
  const patch = Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, v === undefined ? null : v]));
  sendWhenOpen({ type: 'updateSetupSettings', settings: patch });
}

/** The games this field can run, and which one new matches use (/admin). */
export function useGameCatalog(): GameCatalogState | null {
  const [state, setState] = useState<GameCatalogState | null>(currentGameCatalog);
  useEffect(() => {
    setState(currentGameCatalog);
    const handler = (e: Event) => setState((e as CustomEvent<GameCatalogState>).detail);
    events.addEventListener('gameCatalog', handler);
    return () => events.removeEventListener('gameCatalog', handler);
  }, []);
  return state;
}

/** The answer to this page's last game upload, delete or reload. */
export function useGameActionResult(): GameActionResult | null {
  const [state, setState] = useState<GameActionResult | null>(null);
  useEffect(() => {
    const handler = (e: Event) => setState((e as CustomEvent<GameActionResult>).detail);
    events.addEventListener('gameActionResult', handler);
    return () => events.removeEventListener('gameActionResult', handler);
  }, []);
  return state;
}

/** Save a JSON game into the field's games directory. */
export function sendGameUpload(json: string) {
  sendWhenOpen({ type: 'gameUpload', json });
}

/** Delete an uploaded JSON game file. */
export function sendGameDelete(file: string) {
  sendWhenOpen({ type: 'gameDelete', file });
}

/** Re-read the games directory. */
export function sendGameReload() {
  sendWhenOpen({ type: 'gameReload' });
}

export function sendMarkSetupStep(step: SetupStepId, status: 'pending' | 'done' | 'skipped') {
  sendWhenOpen({ type: 'markSetupStep', step, status });
}

/** Live status of pFMS's match video recorder (streams, active match, disk). */
export function useMatchRecordingState(): MatchRecordingState | null {
  const [state, setState] = useState<MatchRecordingState | null>(currentMatchRecordingState);

  useEffect(() => {
    setState(currentMatchRecordingState);
    const handler = (e: Event) => setState((e as CustomEvent<MatchRecordingState>).detail);
    events.addEventListener('matchRecordingState', handler);
    return () => events.removeEventListener('matchRecordingState', handler);
  }, []);

  return state;
}

/** Live status of the long-term field timelapse. */
export function useTimelapseState(): TimelapseState | null {
  useTopic('timelapse');
  const [state, setState] = useState<TimelapseState | null>(currentTimelapseState);

  useEffect(() => {
    setState(currentTimelapseState);
    const handler = (e: Event) => setState((e as CustomEvent<TimelapseState>).detail);
    events.addEventListener('timelapseState', handler);
    return () => events.removeEventListener('timelapseState', handler);
  }, []);

  return state;
}

/** Take one archival frame now. `withActions` also runs the light actions,
 *  which is the only way to find out whether they work. */
export function sendCaptureTimelapseFrame(withActions: boolean) {
  sendWhenOpen({ type: 'captureTimelapseFrame', withActions });
}

/** Build a film for a date range; progress arrives in the state. */
export function sendRenderTimelapse(opts: Omit<RenderTimelapse, 'type'>) {
  sendWhenOpen({ type: 'renderTimelapse', ...opts });
}

/**
 * Ask the server to reach Home Assistant and list its lights — the entity
 * picker's source, and the proof that the token works. Omit the token to use
 * the one already saved (the page never holds it).
 */
export function probeTimelapseLights(baseUrl: string, token?: string): Promise<TimelapseLightsProbe> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      events.removeEventListener('timelapseLightsProbe', handler);
      resolve({ type: 'timelapseLightsProbe', ok: false, error: 'No answer from the server', lights: [] });
    }, 20_000);
    const handler = (e: Event) => {
      clearTimeout(timer);
      events.removeEventListener('timelapseLightsProbe', handler);
      resolve((e as CustomEvent<TimelapseLightsProbe>).detail);
    };
    events.addEventListener('timelapseLightsProbe', handler);
    sendWhenOpen({ type: 'testTimelapseLights', baseUrl, ...(token ? { token } : {}) });
  });
}

/** Throw away a film that was built earlier. */
export function sendDeleteTimelapseRender(file: string) {
  sendWhenOpen({ type: 'deleteTimelapseRender', file });
}

/** What the timelapse has on disk, day by day. Scanned on demand rather than
 *  broadcast, like the recordings inventory. */
export async function fetchTimelapseListing(from?: string, to?: string): Promise<TimelapseListing | null> {
  const query = new URLSearchParams();
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  try {
    const res = await fetch(`/api/timelapse/list${query.size > 0 ? `?${query}` : ''}`);
    if (!res.ok) return null;
    return (await res.json()) as TimelapseListing;
  } catch {
    return null;
  }
}

/** The /timelapse viewer's one logical timeline for [from, to] (epoch ms):
 *  film segments, stills, matches, robots and enables. */
export async function fetchTimelapseTimeline(
  from: number,
  to: number,
  stream?: string,
): Promise<TimelapseTimeline | null> {
  const query = new URLSearchParams({ from: String(Math.round(from)), to: String(Math.round(to)) });
  if (stream) query.set('stream', stream);
  try {
    const res = await fetch(`/api/timelapse/timeline?${query}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as TimelapseTimeline;
  } catch {
    return null;
  }
}

/** Practice days that have timelapse footage, for the viewer's day picker. */
export async function fetchTimelapseDays(stream?: string): Promise<TimelapseDays | null> {
  try {
    const res = await fetch(`/api/timelapse/days${stream ? `?stream=${encodeURIComponent(stream)}` : ''}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as TimelapseDays;
  } catch {
    return null;
  }
}

/** Ask the server to probe a stream URL; resolves with the result (or a
 *  timeout error after 20 s if the server never answers). */
export function testRecordingStream(url: string): Promise<RecordingStreamTestResult> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      events.removeEventListener('recordingStreamTestResult', handler);
      resolve({ type: 'recordingStreamTestResult', url, ok: false, error: 'No answer from the server', ms: 20_000 });
    }, 20_000);
    const handler = (e: Event) => {
      const result = (e as CustomEvent<RecordingStreamTestResult>).detail;
      if (result.url !== url) return;
      clearTimeout(timer);
      events.removeEventListener('recordingStreamTestResult', handler);
      resolve(result);
    };
    events.addEventListener('recordingStreamTestResult', handler);
    sendWhenOpen({ type: 'testRecordingStream', url });
  });
}

export function sendSaveSlackConfig(botToken: string, appToken: string, channelId: string) {
  ws?.send(JSON.stringify({ type: 'saveSlackConfig', botToken, appToken, channelId }));
}

export function sendTestSlackConnection() {
  ws?.send(JSON.stringify({ type: 'testSlackConnection' }));
}

export function useSlackTestResult(callback: (result: { ok: boolean; error?: string; channelName?: string }) => void) {
  useEffect(() => {
    const handler = (e: Event) => callback((e as CustomEvent).detail);
    events.addEventListener('slackTestResult', handler);
    return () => events.removeEventListener('slackTestResult', handler);
  }, [callback]);
}

// ── Audio Device ────────────────────────────────────────────────────

export function useAudioDeviceState(): AudioDeviceState | null {
  const [state, setState] = useState<AudioDeviceState | null>(currentAudioDeviceState);

  useEffect(() => {
    setState(currentAudioDeviceState);
    const handler = (e: Event) => setState((e as CustomEvent<AudioDeviceState>).detail);
    events.addEventListener('audioDeviceState', handler);
    return () => events.removeEventListener('audioDeviceState', handler);
  }, []);

  return state;
}

export function sendSaveAudioDeviceConfig(deviceName: string | null) {
  ws?.send(JSON.stringify({ type: 'saveAudioDeviceConfig', deviceName }));
}

export function sendTestAudioDevice() {
  ws?.send(JSON.stringify({ type: 'testAudioDevice' }));
}

export function sendRefreshAudioDevices() {
  ws?.send(JSON.stringify({ type: 'refreshAudioDevices' }));
}

// ── Match History ──────────────────────────────────────────────────

/**
 * Match history, subscribed while mounted. `team` narrows it to the matches
 * that team played (a team page); `null` means no team chosen yet, so
 * nothing is fetched; omit it for every match (/match, /recordings).
 */
export function useMatchHistory({
  team,
  teams,
}: { team?: number | null; teams?: readonly number[] } = {}): MatchHistoryState | null {
  useTopic('matchHistory', teams ?? (team == null ? undefined : [team]), team !== null);
  const [state, setState] = useState<MatchHistoryState | null>(currentMatchHistoryState);

  useEffect(() => {
    setState(currentMatchHistoryState);
    const handler = (e: Event) => setState((e as CustomEvent<MatchHistoryState>).detail);
    events.addEventListener('matchHistoryState', handler);
    return () => events.removeEventListener('matchHistoryState', handler);
  }, []);

  return state;
}

export function sendClearMatchHistory() {
  ws?.send(JSON.stringify({ type: 'clearMatchHistory' }));
}

// ── Field Usage ─────────────────────────────────────────────────────

export function useUsageState(): UsageState | null {
  useTopic('usage');
  const [state, setState] = useState<UsageState | null>(currentUsageState);

  useEffect(() => {
    setState(currentUsageState);
    const handler = (e: Event) => setState((e as CustomEvent<UsageState>).detail);
    events.addEventListener('usageState', handler);
    return () => events.removeEventListener('usageState', handler);
  }, []);

  return state;
}

// ── Server Info ──────────────────────────────────────────────────────

/** Server build (git short SHA), for bug reports. */
export function useServerVersion(): string | null {
  const [version, setVersion] = useState<string | null>(currentServerInfo?.version ?? null);

  useEffect(() => {
    setVersion(currentServerInfo?.version ?? null);
    const handler = (e: Event) => setVersion((e as CustomEvent<ServerInfo>).detail.version);
    events.addEventListener('serverInfo', handler);
    return () => events.removeEventListener('serverInfo', handler);
  }, []);

  return version;
}

/** Base URL for share links: the configured public address, else this page's origin. */
export function usePublicUrl(): string {
  const [url, setUrl] = useState<string | undefined>(currentServerInfo?.publicUrl);

  useEffect(() => {
    setUrl(currentServerInfo?.publicUrl);
    const handler = (e: Event) => setUrl((e as CustomEvent<ServerInfo>).detail.publicUrl);
    events.addEventListener('serverInfo', handler);
    return () => events.removeEventListener('serverInfo', handler);
  }, []);

  return (url ?? window.location.origin).replace(/\/$/, '');
}

/** Public summary/video page for a match, by share token. */
export function matchSummaryUrl(publicUrl: string, shareToken: string): string {
  return `${publicUrl}/matches/${encodeURIComponent(shareToken)}`;
}

/** Public page listing one team's recordings for a practice day, by token. */
export function practiceDayUrl(publicUrl: string, token: string): string {
  return `${publicUrl}/practice/${encodeURIComponent(token)}`;
}

// ── Practice recording ("record while enabled") ─────────────────────

/** Practice recording, subscribed while mounted; `team` as in useMatchHistory. */
export function usePracticeRecordingState({
  team,
  teams,
}: { team?: number | null; teams?: readonly number[] } = {}): PracticeRecordingState | null {
  useTopic('practiceRecording', teams ?? (team == null ? undefined : [team]), team !== null);
  const [state, setState] = useState<PracticeRecordingState | null>(currentPracticeRecordingState);

  useEffect(() => {
    setState(currentPracticeRecordingState);
    const handler = (e: Event) => setState((e as CustomEvent<PracticeRecordingState>).detail);
    events.addEventListener('practiceRecordingState', handler);
    return () => events.removeEventListener('practiceRecordingState', handler);
  }, []);

  return state;
}

/** Admin: everything on the recordings disk. Asked for on mount and after
 *  every delete; the server answers this client only. */
export function useRecordingsInventory(): [RecordingsInventory | null, () => void] {
  const [inv, setInv] = useState<RecordingsInventory | null>(null);
  const refresh = useCallback(() => sendWhenOpen({ type: 'requestRecordingsInventory' }), []);
  useEffect(() => {
    const handler = (e: Event) => setInv((e as CustomEvent<RecordingsInventory>).detail);
    events.addEventListener('recordingsInventory', handler);
    refresh();
    return () => events.removeEventListener('recordingsInventory', handler);
  }, [refresh]);
  return [inv, refresh];
}

export function sendDeleteRecording(id: string) {
  sendWhenOpen({ type: 'deleteRecording', id });
}

export function sendDeleteRecordingsBefore(before: number) {
  sendWhenOpen({ type: 'deleteRecordingsBefore', before });
}

export function sendSetPracticeRecording(teamNumber: number, enabled: boolean) {
  sendWhenOpen({ type: 'setPracticeRecording', teamNumber, enabled });
}

/**
 * This team's practice-day link for today. Re-asked whenever the practice
 * state changes (a run just finished) or a match lands in history, so the
 * link and its count stay current; the token itself only ever travels to
 * this client.
 */
export function usePracticeDayLink(teamNumber: number | null): PracticeDayLink | null {
  const [link, setLink] = useState<PracticeDayLink | null>(null);
  // Only this team's runs and matches move its link, and those of any
  // stand-in robot filed with it today (which also moves when one is linked).
  const teams = useTeamsFiledTogether(teamNumber);
  const practice = usePracticeRecordingState({ team: teamNumber, teams });
  const history = useMatchHistory({ team: teamNumber, teams });
  const connected = useWsConnected();
  const runCount = practice?.runs.length ?? 0;
  const matchCount = history?.matches.length ?? 0;
  const teamsKey = teams.join(',');

  useEffect(() => {
    if (teamNumber === null) {
      setLink(null);
      return;
    }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<PracticeDayLink>).detail;
      if (detail.teamNumber === teamNumber) setLink(detail);
    };
    events.addEventListener('practiceDayLink', handler);
    sendWhenOpen({ type: 'requestPracticeDayLink', teamNumber });
    return () => events.removeEventListener('practiceDayLink', handler);
  }, [teamNumber, runCount, matchCount, connected, teamsKey]);

  return link;
}

// ── Stand-in (99xx) robots linked to their real team ───────────────

/** Today's links from stand-in robots (9940) to their real teams (5940). */
export function useTeamLinks(): TeamLinksState | null {
  const [state, setState] = useState<TeamLinksState | null>(currentTeamLinks);
  useEffect(() => {
    setState(currentTeamLinks);
    const handler = (e: Event) => setState((e as CustomEvent<TeamLinksState>).detail);
    events.addEventListener('teamLinksState', handler);
    return () => events.removeEventListener('teamLinksState', handler);
  }, []);
  return state;
}

/** Every number filed together with this team's today, real team first:
 *  5940 → [5940, 9940] once 9940 is linked to it, and the same from 9940.
 *  Just the team when nothing is linked. */
export function useTeamsFiledTogether(team: number | null): number[] {
  const links = useTeamLinks();
  if (team === null) return [];
  const real = (isStandInTeam(team) && links?.links.find(l => l.robotTeam === team)?.team) || team;
  const standIns = (links?.links ?? []).filter(l => l.team === real).map(l => l.robotTeam);
  return [real, ...standIns.sort((a, b) => a - b)];
}

export function sendLinkTeam(robotTeam: number, team: number) {
  sendWhenOpen({ type: 'linkTeam', robotTeam, team });
}

/** `team` is the one it's linked to now (its login is checked too). */
export function sendUnlinkTeam(robotTeam: number, team: number) {
  sendWhenOpen({ type: 'unlinkTeam', robotTeam, team });
}

/** A linked spare robot's name on match pages ("5940 B" for 9940), as of
 *  `at` (default now); undefined for every other robot. */
export function useSpareLabel(at?: number): (team: number) => string | undefined {
  const links = useTeamLinks();
  return useCallback(
    (team: number) => {
      const label = robotLabel(team, at ?? Date.now(), links);
      return label === String(team) ? undefined : label;
    },
    [links, at],
  );
}

/** The answer to this page's last link request for a stand-in robot. */
export function useTeamLinkResult(robotTeam: number): TeamLinkResult | null {
  const [result, setResult] = useState<TeamLinkResult | null>(null);
  useEffect(() => {
    setResult(null);
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<TeamLinkResult>).detail;
      if (detail.robotTeam === robotTeam) setResult(detail);
    };
    events.addEventListener('teamLinkResult', handler);
    return () => events.removeEventListener('teamLinkResult', handler);
  }, [robotTeam]);
  return result;
}

export function useServerStartTime(): number | null {
  const [startTime, setStartTime] = useState<number | null>(currentServerInfo?.startTime ?? null);

  useEffect(() => {
    setStartTime(currentServerInfo?.startTime ?? null);
    const handler = (e: Event) => {
      setStartTime((e as CustomEvent<ServerInfo>).detail.startTime);
    };
    events.addEventListener('serverInfo', handler);
    return () => events.removeEventListener('serverInfo', handler);
  }, []);

  return startTime;
}

/** True once the frontend has given up reloading into a matching version.
 *  The served bundle is stale; the page still works, it is just out of date. */
export function useVersionMismatch(): { frontend: string; server: string } | null {
  const [mismatch, setMismatch] = useState<{ frontend: string; server: string } | null>(null);
  useEffect(() => {
    const handler = (e: Event) => setMismatch((e as CustomEvent<{ frontend: string; server: string }>).detail);
    events.addEventListener('versionMismatch', handler);
    return () => events.removeEventListener('versionMismatch', handler);
  }, []);
  return mismatch;
}
