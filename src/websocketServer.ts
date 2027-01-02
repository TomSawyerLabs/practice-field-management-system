import type { MainDisplayCameraControl } from './mainDisplayCamera.js';
import { createServer, IncomingMessage, ServerResponse } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { buildInfo } from './buildInfo.js';
import { SiteHealthChecker } from './siteHealth.js';
import RadioManager from './radioManager.js';
import {
  isStationUpdate,
  isCancelStationChange,
  isInternetToggle,
  isAdminStopMatch,
  isAdminClearAllStations,
  isAdminRestart,
  isResolveProblem,
  isSelfUpdateApply,
  isMainDisplayCameraSet,
  isSelfUpdateCheck,
  type SelfUpdateStatus,
  isCancelPendingChange,
  isLeaveWifiLine,
  ConfigureResult,
  isQueueJoinLine,
  isQueueLeaveLine,
  isQueueAdmin,
  QueueAdmin,
  GuestWifiState,
  QueueState,
  isTeamPrefsGet,
  isTeamPrefsSet,
  isPushSubscribe,
  isPushUnsubscribe,
  isPushTest,
  TeamPrefsState,
  isRobotWifiTest,
  isWifiTestJoin,
  RobotWifiScanState,
  SixGhzWatchState,
  WifiCardsState,
  isAdminGlobalEStop,
  isAdminClearFieldEStop,
  isAdminStationEStop,
  isAdminStationDisable,
  isAdminClearEStop,
  isStationJoinAlliance,
  isStationLeave,
  isStationReady,
  isStationStartMatch,
  isStationPauseMatch,
  isStationResumeMatch,
  isUpdateMatchConfig,
  isRoutePreferenceMsg,
  isDriveAction,
  isApplyConfig,
  isMatchHoldWifi,
  isRunTeamChecks,
  isFirmwareUpdateRequest,
  isStopCast,
  isCastReceiverRegister,
  isCastReceiverSwap,
  isCastReceiverMute,
  isCastReceiverChecks,
  isChallengeLeaderboardOnTv,
  isChallengeLeaderboardScope,
  type LeaderboardScope,
  isCastReceiverView,
  isKioskWatch,
  isKioskTurnOn,
  isKioskTurnOff,
  isKioskRestart,
  isKioskRename,
  isScoreboardView,
  type ScoreboardView,
  type QueueOffSite,
  isPlayGetReady,
  isRadioConfigureRequest,
  isRemoveSavedTeam,
  isSaveSavedTeam,
  isSetRobotAutoConnect,
  isEnableSavedRobot,
  isCreateApiKey,
  isRevokeApiKey,
  isReactivateApiKey,
  isDeleteApiKey,
  isApprovePendingDevice,
  isDismissPendingDevice,
  isScoreReset,
  isPortBridgeRequest,
  isMatchCreate,
  isMatchCancel,
  isMatchAbortCountdown,
  isMatchClear,
  isMatchSwapStation,
  isMatchKickStation,
  isMatchForceStationReady,
  isMatchSetAutoWinner,
  isMatchChallengeAdjust,
  isMatchChallengeFinish,
  isMatchRelayAdvance,
  isMatchRequestReady,
  isMatchStaffIgnore,
  isStaffReady,
  isStaffHeartbeat,
  isStationSelfDisable,
  isStationSelfUndisable,
  isStationSelfEStop,
  isStationTeamStop,
  isStationClearEmptyMatch,
  isStationSelfAStop,
  isStationClearAStop,
  isAdminStationEnable,
  isSubmitSupportIssue,
  isStartSupportChat,
  isSendSupportChatMessage,
  isEndSupportChat,
  isCreateIssueFromChat,
  isAdminLogin,
  isAdminCheckAuth,
  isAdminSetPassphrase,
  isOperatorCheckAuth,
  isOperatorLogin,
  isOperatorLogout,
  isOperatorPairRedeem,
  isOperatorPairStart,
  isOperatorRevokeDevice,
  isStandInTeam,
  isTeamAuthPresent,
  isTeamAuthAdminGet,
  isTeamAuthDecide,
  isTeamAuthIssue,
  isTeamAuthReset,
  isTeamAuthRevokeDevice,
  isTeamAuthSetLock,
  isAdminPushSubscribe,
  isAdminPushUnsubscribe,
  type TeamAuthResult,
  type TeamAuthStatusMessage,
  type TeamAuthAdminState,
  type TeamAuthIssued,
  type SetupSettingsPatch,
  isOperatorSetCode,
  type OperatorAuthResult,
  type OperatorDevicesState,
  isSaveSlackConfig,
  isRequestSetupProbe,
  isInstallHostTools,
  type HostToolsInstallState,
  isInstallSystemdService,
  type SystemdServiceInstallResult,
  isUpdateSetupSettings,
  isGameUpload,
  isGameDelete,
  isGameReload,
  type GameActionResult,
  type GameCatalogState,
  isTestRecordingStream,
  isMarkSetupStep,
  type SetupConfigState,
  type SetupProbeState,
  isTestSlackConnection,
  isCreateExternalAccessToken,
  isRevokeExternalAccessToken,
  isStationTestModeRequest,
  isStationTestModeStop,
  isStationRadioConfigureRequest,
  isStationFirmwareUpdateRequest,
  isSaveAudioDeviceConfig,
  isTestAudioDevice,
  isRefreshAudioDevices,
  isClearMatchHistory,
  isSetPracticeRecording,
  isRequestPracticeDayLink,
  isLinkTeam,
  isUnlinkTeam,
  isRequestRecordingsInventory,
  redactSetupSettings,
  restoreSetupSecrets,
  settingsPatchFromWire,
  isCaptureTimelapseFrame,
  isDeleteTimelapseRender,
  isTestTimelapseLights,
  isRenderTimelapse,
  isDeleteRecording,
  isDeleteRecordingsBefore,
  type PracticeDayLink,
  type TeamLinkResult,
  AdminAuthResult,
  CastReceiver,
  CastReceiverList,
  CastReceiverRegister,
  RoutePreferenceState,
  PendingCommitState,
  LastLinkedState,
  ServerInfo,
  StationName,
  StationNameList,
  isSubscribeTopic,
  isUnsubscribeTopic,
  isDsClientDismiss,
  type DsClientMatch,
  type DsClientState,
  type MatchState,
  type Topic,
  type ChallengeLeaderboardState,
} from './types.js';
import { TopicSubscriptions, payloadFor, topicOfMessage } from './topicSubscriptions.js';
import { FieldTimeline } from './timeline/store.js';
import { getRealClientIp, normalizeIp } from './utils.js';
import {
  accessOf,
  dsClientMatch,
  isCrossSite,
  isLineMessage,
  isOpenToOutsiders,
  lineTier,
  teamsOfMessage,
  type MessageAccess,
} from './wsAccess.js';
import type { RobotAccess } from './robotAccess.js';
import type { TeamAuth } from './teamAuth.js';
import type { TeamAccessRequests } from './teamAccessRequests.js';
import type { AdminPushStore } from './adminPushStore.js';
import { accessCookieOf } from './externalAccessAuth.js';
import { LoginLimiter } from './loginLimiter.js';
import { isOnSite, ON_SITE_IPV6_PREFIX, OnLinkChecker } from './onLink.js';
import { ipv4OfNeighbor } from './neighborAlias.js';
import { installMissingTools } from './hostTools.js';
import { installSystemdService } from './systemdService.js';
import { isIPv6 } from 'node:net';
import { handleVideoProxy } from './videoProxy.js';
import CIDRMatcher from 'cidr-matcher';
import { appError, appWarn, tellAsker, whileAnswering } from './appLogger.js';
import { howToChange } from './configProblems.js';
import { isDryRun } from './dryRun.js';
import { FieldHold, problemsFor } from './problemAccess.js';
import { problems } from './problems.js';
import { readableRefusal } from './refusals.js';
import { healthReport, MatchEngine } from './matchEngine.js';
import type { SavedTeamStore } from './savedTeamStore.js';
import type { TeamLinkStore } from './teamLinkStore.js';
import type { MatchQueue } from './matchQueue.js';
import type { SetupMode, SetupResult } from './matchSetup.js';
import type { TeamPrefsStore } from './teamPrefsStore.js';
import type { ApiKeyStore } from './apiKeyStore.js';
import type { ScoringEngine } from './scoringEngine.js';
import type { PortBridgeManager } from './portBridgeManager.js';
import type { SupportStore } from './supportStore.js';
import type { SlackBridge } from './slackBridge.js';
import { MIN_PASSPHRASE_LENGTH, type AdminAuth } from './adminAuth.js';
import { MIN_CODE_LENGTH, type OperatorAuth } from './operatorAuth.js';
import type { ExternalAccessStore } from './externalAccessStore.js';
import type { MatchAudio } from './matchAudio.js';
import type { Kiosk } from './kiosk.js';
import type { MatchHistoryStore } from './matchHistoryStore.js';
import { challengeLeaderboard, hasChallengeRuns, startOfDay } from './challengeRanking.js';
import type { UsageTracker } from './usageTracker.js';
import type { HostnameResolver } from './hostnameResolver.js';
import type { SetupConfigStore } from './setupConfigStore.js';
import type { GameRegistry } from './game/registry.js';
import type { MatchRecorder } from './matchRecorder.js';
import type { FieldTimelapse } from './fieldTimelapse.js';
import type { PracticeRecorder } from './practiceRecorder.js';
import type { PracticeStore } from './practiceStore.js';
import { practiceDayOf } from './practiceStore.js';
import { createStaticHandler, findAssetDir } from './staticServer.js';
import { redactForLog } from './logRedact.js';
import { join } from 'node:path';
import {
  setRoutePreference,
  clearRoutePreference,
  getPreference,
  getConflictingTeams,
} from './routePreferenceManager.js';

export type HttpRequestHandler = (req: IncomingMessage, res: ServerResponse) => boolean;

export interface WebSocketContext {
  server: ReturnType<typeof createServer>;
  wss: WebSocketServer;
  /** Send a JSON-serializable message to all connected clients. */
  broadcast: (msg: unknown) => void;
  /** Send updated route preference state to all connected clients (e.g., after config change). */
  broadcastRouteState: () => void;
  /** Public (read-only) WebSocket connections — only receive scoreState and matchState. */
  publicConnections: ReadonlySet<WebSocket>;
  /** Add to what a field connection is told on arrival. Runs on connecting, or
   *  for a stranger once it logs in, so what's sent here never reaches one. */
  onFieldClient: (listener: (ws: WebSocket) => void) => void;
}

export type RunTeamChecksCallback = (station: StationName) => void;
export type FirmwareUpdateCallback = (
  wpaKey: string | undefined,
  wpaKey24: string | undefined,
  skipReconfigure: boolean,
) => void;

export type RadioConfigureCallback = (
  teamNumber: number,
  wpaKey6: string,
  wpaKey24: string | undefined,
  ssidSuffix: string | undefined,
) => void;

/**
 * Called when a client sends a 'drive' message to start or stop driving a station.
 * dsIp is the client's IP, station is null to stop driving.
 */
export type DriveActionCallback = (dsIp: string, station: StationName | null) => void;

export type StationTestModeCallback = (station: StationName, portVlanId: number) => void;
export type StationTestModeStopCallback = (station: StationName) => void;
export type StationRadioConfigureCallback = (
  station: StationName,
  teamNumber: number,
  wpaKey6: string,
  wpaKey24: string | undefined,
  ssidSuffix: string | undefined,
) => void;
export type StationFirmwareUpdateCallback = (
  station: StationName,
  wpaKey: string | undefined,
  wpaKey24: string | undefined,
  skipReconfigure: boolean,
) => void;

/** Everything the WebSocket/HTTP server is wired to. Named rather than
 *  positional: there are more than twenty, several of them adjacent
 *  callbacks of compatible types that were easy to swap by accident. */
export interface SetupWebSocketOptions {
  radioManager: RadioManager;
  matchEngine: MatchEngine;
  port: number;
  trustedProxyMatcher?: CIDRMatcher;
  onRunTeamChecks?: RunTeamChecksCallback;
  httpHandlers?: HttpRequestHandler[];
  onFirmwareUpdate?: FirmwareUpdateCallback;
  onRadioConfigure?: RadioConfigureCallback;
  savedTeamStore?: SavedTeamStore;
  apiKeyStore?: ApiKeyStore;
  scoringEngine?: ScoringEngine;
  portBridgeManager?: PortBridgeManager;
  onDriveAction?: DriveActionCallback;
  supportStore?: SupportStore;
  slackBridge?: SlackBridge;
  adminAuth?: AdminAuth;
  operatorAuth?: OperatorAuth;
  /** Optional per-team passwords; see src/teamAuth.ts. */
  teamAuth?: TeamAuth;
  /** Who may reach which robot, when teams log in; see src/robotAccess.ts. */
  robotAccess?: RobotAccess;
  /** 99xx spare robots linked to their real team for the day. */
  teamLinks?: TeamLinkStore;
  /** Devices asking an admin to be let in, and teams here trying to log in. */
  teamRequests?: TeamAccessRequests;
  /** For /admin's team login card: how long a laptop stays let through with
   *  no traffic, and whether this field can lock networks at all. */
  teamLockInfo?: () => { idleMs: number; available: boolean };
  /** Admin devices that hear about forgotten team passwords. */
  adminPush?: { store: AdminPushStore; vapidPublicKey: () => string | null };
  externalAccessStore?: ExternalAccessStore;
  /** The login has to stay open to the internet, and an old passphrase can be
   *  short. Only strangers count: a flood can't lock out anyone on site or
   *  holding an access cookie. */
  strangerAdminLogins?: LoginLimiter;
  /** How often strangers may join or leave the line while the queue is online. */
  strangerLineChanges?: LoginLimiter;
  onStationTestMode?: StationTestModeCallback;
  onStationTestModeStop?: StationTestModeStopCallback;
  onStationRadioConfigure?: StationRadioConfigureCallback;
  onStationFirmwareUpdate?: StationFirmwareUpdateCallback;
  matchAudio?: MatchAudio;
  matchHistoryStore?: MatchHistoryStore;
  usageTracker?: UsageTracker;
  hostnameResolver?: HostnameResolver;
  /** The games the field can run (src/game/registry.ts) and the /admin list of them. */
  games?: {
    registry: GameRegistry;
    catalog: () => GameCatalogState;
  };
  setup?: {
    configStore: SetupConfigStore;
    runProbe: () => Promise<SetupProbeState>;
    /** Match video recorder — configured through the same admin-gated settings. */
    matchRecorder?: MatchRecorder;
    /** Long-term timelapse of the field (archival frames + robots-present film). */
    timelapse?: FieldTimelapse;
    /** Public address of the field for share links (undefined = use the page's own origin). */
    publicUrl?: () => string | undefined;
    /** "Record while enabled" and the per-team practice-day links. */
    practice?: {
      recorder: PracticeRecorder;
      store: PracticeStore;
      /** Recordings a team's day link lists right now (matches + runs). */
      countItems: (teamNumber: number, day: string) => number;
    };
    /** The scoreboard on a display plugged into this computer (src/kiosk.ts). */
    kiosk?: Pick<
      Kiosk,
      'on' | 'name' | 'state' | 'onChange' | 'look' | 'turnOn' | 'turnOff' | 'restart' | 'rename' | 'setConnected'
    >;
    /** "Restart pFMS" on the admin page: exit gracefully (network rules
     *  kept) and let systemd bring the service back. */
    restart?: () => void;
    /** A robot is enabled, in a match or practicing. */
    robotEnabled?: () => boolean;
    /** The match queue and "Set up next match" (src/matchSetup.ts). */
    queue?: {
      store: MatchQueue;
      setupNext: (id: string | undefined, mode: SetupMode) => Promise<SetupResult>;
    };
    /** Per-team nudge preferences and push devices (src/queueNudger.ts). */
    teamPrefs?: {
      store: TeamPrefsStore;
      vapidPublicKey: () => string | null;
      slackAvailable: () => boolean;
      testPush: (team: number) => Promise<{ sent: number; gone: number; devices: number }>;
    };
    /** Robots' 2.4 GHz networks as heard by pFMS (src/robotWifiScan.ts). */
    robotWifi?: {
      getState: () => RobotWifiScanState;
      /** "Test connection" for a stalled station (rate-limited in the scanner) */
      test: (station: StationName) => void;
      /** Listening for robots, so a new passphrase can be checked on the
       *  robot before the field switches to it */
      listening: () => boolean;
      /** Put saved robot `ssid` on the field once its passphrase checks out */
      requestConnect: (ssid: string) => void;
      cancelRequest: (ssid: string) => void;
    };
    /** Other access points using teams' network names on 6 GHz
     *  (src/sixGhzWatch.ts). */
    sixGhzWatch?: { getState: () => SixGhzWatchState };
    /** Wireless cards on the host and staff test joins (src/wifiCards.ts). */
    wifiCards?: {
      getState: () => WifiCardsState;
      testJoin: (iface: string, ssid: string, passphrase?: string) => Promise<unknown>;
    };
    /** A robot camera over the scoreboard TVs (src/mainDisplayCamera.ts). */
    mainDisplay?: Pick<MainDisplayCameraControl, 'getState' | 'set'>;
    /** Software update: newest build, install it (src/updateManager.ts). */
    selfUpdate?: {
      getState: () => SelfUpdateStatus;
      check: () => Promise<void>;
      /** Why an install can't start now, or null. */
      refusal: () => string | null;
      apply: (who: string) => Promise<void>;
    };
  };
}

/** Straight from this computer. */
const LOOPBACK_ADDRESS = /^(::1|(::ffff:)?127\.[\d.]+)$/;

/** Closing code for a socket that has lost the credential it came in on. */
const ACCESS_REVOKED = 4401;

export function setupWebSocket(opts: SetupWebSocketOptions): WebSocketContext {
  const {
    radioManager,
    matchEngine,
    port,
    trustedProxyMatcher,
    onRunTeamChecks,
    httpHandlers,
    onFirmwareUpdate,
    onRadioConfigure,
    savedTeamStore,
    apiKeyStore,
    scoringEngine,
    portBridgeManager,
    onDriveAction,
    supportStore,
    slackBridge,
    adminAuth,
    operatorAuth,
    teamAuth,
    robotAccess,
    teamLinks,
    teamRequests,
    teamLockInfo,
    adminPush,
    externalAccessStore,
    strangerAdminLogins = new LoginLimiter(),
    strangerLineChanges = new LoginLimiter(Date.now, { perAddress: 10, overall: 60 }),
    onStationTestMode,
    onStationTestModeStop,
    onStationRadioConfigure,
    onStationFirmwareUpdate,
    matchAudio,
    matchHistoryStore,
    usageTracker,
    hostnameResolver,
    games,
    setup,
  } = opts;
  const serverVersion = buildInfo()?.version ?? 'unknown';

  const serverStartTime = Date.now();

  // What devices on the field network get when they open LAN_URL — see
  // src/siteHealth.ts. Unset means /health/site only proves the backend is up.
  const siteHealth = new SiteHealthChecker(process.env.LAN_URL);
  if (process.env.LAN_URL && !isDryRun()) {
    setTimeout(() => {
      void checkLanUrl(siteHealth);
      setInterval(() => void checkLanUrl(siteHealth), LAN_CHECK_MS).unref();
    }, 60_000).unref();
  }

  // Looks beside the executable first, then in the repo/deploy layout, so a
  // checkout, a container image and an unzipped binary all behave the same.
  const webRoot = findAssetDir(['web', join('frontend', 'dist')], process.env.WEB_ROOT);
  const staticHandler = webRoot ? createStaticHandler({ webRoot, soundsDir: findAssetDir(['sounds']) }) : null;
  if (staticHandler) console.log(`Serving the built frontend from ${webRoot} — no separate web server required`);

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // Try registered HTTP handlers first (e.g. scoring API)
    if (httpHandlers) {
      for (const handler of httpHandlers) {
        if (handler(req, res)) return;
      }
    }

    // WHEP (WebRTC) signaling proxy for the scoreboard video view
    if (handleVideoProxy(req, res)) return;

    // Uptime probe, which the reverse proxy publishes as /health. Kept apart
    // from /health on purpose: update.sh's match guard reads /health with
    // `curl -f`, and a 503 there would read as "no match running" and let a
    // deploy reload straight through a live match.
    if (req.url === '/health/site') {
      siteHealth
        .check()
        .then(result => {
          res.writeHead(result.ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(result));
        })
        .catch((err: unknown) => {
          res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
        });
      return;
    }

    // Health/status endpoint — used by update.sh to check for active matches,
    // and to skip the reload when the running backend is already the commit
    // being deployed (two overlapping deploys used to reload every screen twice).
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(healthReport(matchEngine.getState(), serverVersion)));
      return;
    }

    // Per-field Cast identifiers. A Cast receiver app is registered against a
    // specific HTTPS URL, so a field that wants casting registers its own and
    // sets CAST_RECEIVER_APP_ID rather than inheriting one that points at
    // somebody else's scoreboard.
    if (req.url?.split('?')[0] === '/cast-config.js') {
      const appId = process.env.CAST_RECEIVER_APP_ID ?? '260A23F5';
      const namespace = process.env.CAST_NAMESPACE ?? 'urn:x-cast:com.tomsawyerlabs.pfms';
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(`window.__PFMS_CAST=${JSON.stringify({ appId, namespace })};`);
      return;
    }

    // Built frontend + sounds, so `bun src/index.ts` alone serves a working field.
    // Last in the chain: API routes above always win, and in development
    // there's no build to serve so this is a no-op and Vite handles it.
    if (staticHandler?.(req, res)) return;

    // CORS headers for unhandled routes
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const wss = new WebSocketServer({ server });

  /** Track which IP each WebSocket connection belongs to */
  const wsToIp = new Map<WebSocket, string>();

  /** Track which WebSocket connections are admin-authenticated */
  const adminConnections = new Set<WebSocket>();

  /** Connections logged in as an operator, and as which device. */
  const operatorConnections = new Map<WebSocket, { id: string; name: string }>();

  /** The teams each connection has presented a login for: team → device id. */
  const teamConnections = new Map<WebSocket, Map<number, string>>();

  /** The operator state each connection last heard, to send only changes. */
  const operatorStateSent = new Map<WebSocket, string>();

  /** Connections that said they aren't the Driver Station sharing their
   *  hostname. Only a hostname match can be waved away, never an address. */
  const dsNoticeDismissed = new Set<WebSocket>();

  /** The DS verdict each connection last heard, to send only changes. */
  const dsClientStateSent = new Map<WebSocket, string>();

  /** This host's networks, as the reverse proxy reads them. */
  const siteNetworks = new OnLinkChecker(undefined, undefined, ON_SITE_IPV6_PREFIX);

  /** Sockets from off site, or from another site's page, with the access
   *  cookie they brought if it counts. The token is kept rather than a yes, so
   *  revoking it on /admin takes effect at once. */
  const outsiders = new Map<WebSocket, string | undefined>();

  /** Outsiders that have been sent the field's state. */
  const admitted = new Set<WebSocket>();

  /** What index.ts adds to the state a field connection gets. */
  const fieldClientListeners: ((ws: WebSocket) => void)[] = [];

  /** Track public (read-only) WebSocket connections (connected via /ws/scores).
   *  These only receive scoreState and matchState — no sensitive data. */
  const publicConnections = new Set<WebSocket>();

  /** Message types safe to send to public (unauthenticated) connections. */
  const PUBLIC_SAFE_TYPES = new Set([
    'scoreState',
    'matchState',
    'telemetry',
    'playGetReady',
    'queueState',
    'stationChecks',
    'challengeLeaderboard',
    // The scoreboard TVs show a reconfigure to the teams waiting on it.
    // Station and SSID only.
    'radioReconfigure',
    // A robot camera over the scoreboard, put up by staff
    'mainDisplayCamera',
  ]);

  /** Of those, the ones that stay on the field network: the queue's TV view
   *  is a /scores view, but who is lined up for the field is not for the
   *  internet. Sent only to the public sockets in `publicOnSite`. */
  const PUBLIC_ON_SITE_TYPES = new Set(['queueState', 'mainDisplayCamera']);

  /** Public connections from the field network, judged like a field socket:
   *  an on-site address and not another site's page. The read-only socket
   *  takes no logins, so a credential doesn't count here. */
  const publicOnSite = new Set<WebSocket>();

  /** Track which WebSocket connections are in which chat sessions */
  const wsToChatSession = new Map<WebSocket, string>();

  /** Track registered cast receivers (TV displays) */
  let nextReceiverId = 1;
  const castReceivers = new Map<WebSocket, CastReceiver>();

  const receiverList = (): CastReceiverList => ({
    type: 'castReceiverList',
    receivers: [...castReceivers.values()],
  });
  const broadcastReceiverList = () => broadcast(receiverList());

  /** The kiosk's browser runs on this computer and comes straight here, not
   *  through a proxy. Nothing else can pass for it. */
  const fromThisComputer = (req: IncomingMessage) =>
    LOOPBACK_ADDRESS.test(req.socket.remoteAddress ?? '') && !req.headers['x-forwarded-for'];

  function registerReceiver(ws: WebSocket, req: IncomingMessage, data: CastReceiverRegister) {
    const wired = !!data.wired;
    if (wired && !(setup?.kiosk?.on && fromThisComputer(req))) return;
    const id = `cast-${nextReceiverId++}`;
    castReceivers.set(ws, {
      id,
      name: wired ? setup!.kiosk!.name : data.name,
      swapped: data.swapped,
      muted: !!data.muted,
      checks: !!data.checks,
      view: isScoreboardView(data.view) ? data.view : 'scoreboard',
      ...(wired && { wired }),
    });
    ws.send(JSON.stringify({ type: 'castReceiverId', id }));
    receiversChanged();
  }

  function receiversChanged() {
    setup?.kiosk?.setConnected([...castReceivers.values()].some(r => r.wired));
    broadcastReceiverList();
  }

  /** Change one display, and tell it. */
  function setReceiver(data: { receiverId: string }, change: Partial<CastReceiver>) {
    for (const [ws, receiver] of castReceivers) {
      if (receiver.id !== data.receiverId) continue;
      Object.assign(receiver, change);
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
    }
    broadcastReceiverList();
  }

  /** The admin and setup pages showing kiosk mode. */
  const kioskWatchers = new Set<WebSocket>();
  setup?.kiosk?.onChange(() => {
    const kiosk = setup.kiosk!;
    const state = JSON.stringify(kiosk.state());
    for (const ws of kioskWatchers) if (ws.readyState === WebSocket.OPEN) ws.send(state);
    for (const receiver of castReceivers.values()) {
      if (!receiver.wired || receiver.name === kiosk.name) continue;
      receiver.name = kiosk.name;
      broadcastReceiverList();
    }
  });

  /** Who wants the big states (match history, practice runs, usage,
   *  timelapse). Those go only to subscribers, not to every page. */
  const topicSubs = new TopicSubscriptions<WebSocket>();

  /** The last ten minutes of what the charts draw, kept from the very
   *  messages broadcast to the pages, so a page that opens now can be sent
   *  what it missed (the `timeline` topic) instead of starting empty. */
  const fieldTimeline = new FieldTimeline();
  setInterval(() => fieldTimeline.trim(Date.now()), 5000).unref();

  /** The current state of a topic, for a new subscriber. */
  function topicState(topic: Topic): unknown {
    switch (topic) {
      case 'matchHistory':
        return matchHistoryStore?.getState();
      case 'practiceRecording':
        return setup?.practice?.recorder.getState();
      case 'usage':
        return usageTracker?.getState();
      case 'timelapse':
        return setup?.timelapse?.getState();
      case 'savedTeams':
        return savedTeamStore?.getState();
      case 'timeline':
        return fieldTimeline.snapshot(Date.now());
    }
  }

  /** The recordings inventory, with each match's public summary token
   *  joined in from match history (so /recordings can link to the summary
   *  page without downloading the history). */
  function recordingsInventory(recorder: MatchRecorder) {
    const inv = recorder.inventory();
    const tokens = new Map<string, string>();
    for (const m of matchHistoryStore?.getState().matches ?? []) {
      if (m.matchId && m.shareToken) tokens.set(m.matchId, m.shareToken);
    }
    return { ...inv, entries: inv.entries.map(e => (tokens.has(e.id) ? { ...e, shareToken: tokens.get(e.id) } : e)) };
  }

  function serverInfoMessage(): string {
    return JSON.stringify({
      type: 'serverInfo',
      startTime: serverStartTime,
      version: serverVersion,
      now: Date.now(),
      publicUrl: setup?.publicUrl?.(),
    } satisfies ServerInfo);
  }

  /** Staff have opened the queue to phones off the field network. */
  const queueOnline = () => setup?.queue?.store.getState().settings.online ?? false;

  /** The queue as anyone on the internet may see it: without the staff's notes. */
  function queueForOutside(state: QueueState): QueueState {
    return { ...state, entries: state.entries.map(({ notes: _, ...entry }) => entry) };
  }

  /** The queue, or why there is none, for a socket off the field network. */
  function outsideQueueMessage(queue: QueueState): string {
    return JSON.stringify(
      queue.settings.online ? queueForOutside(queue) : ({ type: 'queueOffSite' } satisfies QueueOffSite),
    );
  }

  /** So that turning `online` off takes the queue off the pages showing it. */
  let queueWasOnline = queueOnline();

  function broadcast(msg: unknown) {
    fieldTimeline.ingestMessage(msg, Date.now());
    if (topicOfMessage(msg)) {
      for (const [client, data] of topicSubs.route(msg)) {
        if (client.readyState !== WebSocket.OPEN || isStranger(client)) continue;
        try {
          client.send(data);
        } catch {
          // Client socket in bad state — ignore, error handler will clean up
        }
      }
      return;
    }
    const data = JSON.stringify(msg);
    const msgType = (msg as Record<string, unknown>)?.type;
    const isPublicSafe = typeof msgType === 'string' && PUBLIC_SAFE_TYPES.has(msgType);
    // Off the field network, only the queue, and only while it is online
    let outside: string | null = null;
    if (msgType === 'queueState') {
      const online = queueOnline();
      if (online || queueWasOnline) outside = outsideQueueMessage(msg as QueueState);
      queueWasOnline = online;
    }
    const sendOutside = (client: WebSocket) => {
      if (!outside) return;
      try {
        client.send(outside);
      } catch {
        // Bad socket — its error handler cleans up
      }
    };

    wss.clients.forEach(client => {
      if (client.readyState !== WebSocket.OPEN) return;
      // Public connections only receive whitelisted message types, and the
      // field-network ones only on site
      if (publicConnections.has(client)) {
        if (!isPublicSafe) return;
        if (PUBLIC_ON_SITE_TYPES.has(msgType as string) && !publicOnSite.has(client)) return sendOutside(client);
      }
      // Nothing else that's broadcast is for a login page
      if (isStranger(client)) return sendOutside(client);
      try {
        client.send(data);
      } catch {
        // Client socket in bad state — ignore, error handler will clean up
      }
    });
  }

  // Periodic serverInfo heartbeat — keeps every client's clock-offset estimate
  // fresh and gives them a liveness signal: a socket silent for much longer
  // than this is dead even if TCP never noticed (e.g. a Chromecast whose Wi-Fi
  // napped without a close), and the client watchdog forces a reconnect.
  setInterval(() => {
    const msg = serverInfoMessage();
    wss.clients.forEach(client => {
      if (client.readyState !== WebSocket.OPEN) return;
      try {
        client.send(msg);
      } catch {
        // Bad socket — its error handler cleans up
      }
    });
  }, 10_000);

  /** A client's address and name, for logs that say who did something. */
  function whoIs(clientIp: string): string {
    const host = hostnameResolver?.getState().hostnames[clientIp];
    return host ? `${clientIp} (${host})` : clientIp;
  }

  function buildRouteState(clientIp: string): RoutePreferenceState {
    return {
      type: 'routePreferenceState',
      yourIp: clientIp,
      preference: getPreference(clientIp),
      conflictingTeams: getConflictingTeams(s => radioManager.getTeamForStation(s)),
      shutOut: StationNameList.filter(s => {
        const team = radioManager.getTeamForStation(s);
        return !!team && robotAccess?.mayReach(team, clientIp) === false;
      }),
    };
  }

  function sendRouteState(ws: WebSocket, clientIp: string) {
    if (ws.readyState !== WebSocket.OPEN || isStranger(ws)) return;
    try {
      ws.send(JSON.stringify(buildRouteState(clientIp)));
    } catch {
      // Client socket in bad state — ignore
    }
  }

  function broadcastRouteState() {
    for (const [ws, ip] of wsToIp) {
      if (ws.readyState === WebSocket.OPEN) {
        sendRouteState(ws, ip);
      }
    }
  }

  // Broadcast radio status to all clients
  radioManager.addStatusListener(broadcast);

  // Broadcast match state to all clients
  matchEngine.addStateListener(broadcast);

  // A DS starting or going stale changes what its laptop's pages may do. The
  // engine broadcasts every couple of seconds while a DS talks, which also
  // picks up hostnames as they resolve.
  matchEngine.addStateListener(state => refreshDsClients(state.connectedStations));

  // Broadcast saved team config changes to all clients
  savedTeamStore?.addListener(broadcast);

  // Today's stand-in links: a handful of team numbers, for every page.
  teamLinks?.addListener(broadcast);

  // Broadcast the match queue (team numbers and positions only; also goes
  // to public connections so a TV can show "next up")
  setup?.queue?.store.addListener(broadcast);

  // Broadcast pending commit state changes to all clients
  radioManager.addPendingCommitListener(() => {
    broadcast({ type: 'pendingCommitState', ...radioManager.getPendingState() } satisfies PendingCommitState);
  });

  // Broadcast radio reconfigures (start, end) to every page and the TVs
  radioManager.addReconfigureListener(broadcast);

  // Broadcast last-linked timestamp changes to all clients
  radioManager.addLastLinkedListener(timestamps => {
    broadcast({ type: 'lastLinkedState', timestamps } satisfies LastLinkedState);
  });

  // Broadcast port bridge state changes to all clients
  portBridgeManager?.setOnChange(() => {
    broadcast(portBridgeManager.getState());
  });

  // ── Setup wizard ──────────────────────────────────────────────────
  // The probe shells out and talks to the radio, so it only runs while a
  // setup page is actually open. Clients register by asking for a probe and
  // are dropped when their socket closes.
  const setupWatchers = new Set<WebSocket>();
  let setupProbeInFlight = false;

  /**
   * Setup is writable by anyone until the field is claimed with an admin
   * passphrase; after that it's an admin surface like the rest of /admin.
   * With no adminAuth wired at all, behave as before.
   */
  function setupWritesAllowed(ws: WebSocket): boolean {
    if (!adminAuth?.isConfigured()) return true;
    return adminConnections.has(ws);
  }

  /** The Driver Station this connection appears to be, unless it has already
   *  said a hostname match is a coincidence. */
  function dsClientOf(
    ws: WebSocket,
    connected: MatchState['connectedStations'] = matchEngine.getState().connectedStations,
    hostnames: Record<string, string> = hostnameResolver?.getState().hostnames ?? {},
  ): DsClientMatch | null {
    const match = dsClientMatch(wsToIp.get(ws) ?? 'unknown', connected, hostnames);
    return match?.by === 'hostname' && dsNoticeDismissed.has(ws) ? null : match;
  }

  function sendDsClientState(ws: WebSocket, match: DsClientMatch | null) {
    if (isStranger(ws)) return;
    const state: DsClientState = { type: 'dsClientState', station: match?.station ?? null, by: match?.by };
    const json = JSON.stringify(state);
    if (dsClientStateSent.get(ws) === json || ws.readyState !== WebSocket.OPEN) return;
    dsClientStateSent.set(ws, json);
    ws.send(json);
  }

  function refreshDsClients(connected: MatchState['connectedStations']) {
    const hostnames = hostnameResolver?.getState().hostnames ?? {};
    for (const [ws, ip] of wsToIp) {
      // Keeps a long-lived page's name from ageing out of the resolver.
      hostnameResolver?.track(ip);
      sendDsClientState(ws, dsClientOf(ws, connected, hostnames));
    }
  }

  function operatorResult(ws: WebSocket): OperatorAuthResult {
    const device = operatorConnections.get(ws);
    return {
      type: 'operatorAuthResult',
      required: operatorAuth?.isRequired() ?? false,
      authenticated: device !== undefined,
      device,
    };
  }

  /** The problems each connection last heard, to send only changes. */
  const problemsSent = new Map<WebSocket, string>();
  const fieldHold = new FieldHold();

  /** What is wrong right now, to one connection or to all that may know. TVs
   *  aren't among them, and someone outside gets nothing. */
  function sendProblems(connections: Iterable<WebSocket> = wsToIp.keys()) {
    const hold = fieldHold.check(matchEngine.getState().phase !== 'idle' || !!setup?.robotEnabled?.());
    const list = problems.list();
    const some = JSON.stringify(problemsFor(list, false, hold));
    const all = JSON.stringify(problemsFor(list, true, hold));
    for (const ws of connections) {
      if (ws.readyState !== WebSocket.OPEN || isStranger(ws)) continue;
      const json = setupWritesAllowed(ws) ? all : some;
      if (problemsSent.get(ws) === json) continue;
      problemsSent.set(ws, json);
      ws.send(json);
    }
  }
  problems.onChange(() => sendProblems());
  // Logins, matches, robots being enabled, and the hold running out change it
  // too. The hold has to be there before anyone looks for a button, so soon.
  setInterval(() => sendProblems(), 250).unref();

  function sendOperatorState(ws: WebSocket) {
    if (isStranger(ws)) return;
    const json = JSON.stringify(operatorResult(ws));
    if (operatorStateSent.get(ws) === json || ws.readyState !== WebSocket.OPEN) return;
    operatorStateSent.set(ws, json);
    ws.send(json);
  }

  /** A login's answer. Extras like the token aren't state, so they always go. */
  function sendOperatorReply(ws: WebSocket, extra: Partial<OperatorAuthResult>) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const result = operatorResult(ws);
    operatorStateSent.set(ws, JSON.stringify(result));
    ws.send(JSON.stringify({ ...result, ...extra }));
  }

  function sendOperatorDevices(ws: WebSocket) {
    if (!operatorAuth || ws.readyState !== WebSocket.OPEN) return;
    const state: OperatorDevicesState = {
      type: 'operatorDevicesState',
      hasCode: operatorAuth.isRequired(),
      devices: operatorAuth.listDevices(),
    };
    ws.send(JSON.stringify(state));
  }

  /** Called after anything changes who is an operator: a signed-out device
   *  loses its rights on the spot, and every page learns if logins changed. */
  function operatorsChanged() {
    for (const [ws, device] of operatorConnections) {
      if (operatorAuth?.hasDevice(device.id)) continue;
      operatorConnections.delete(ws);
      sendOperatorReply(ws, { tokenRejected: true });
    }
    reviewOutsiders();
    for (const ws of wsToIp.keys()) sendOperatorState(ws);
    for (const ws of adminConnections) sendOperatorDevices(ws);
  }

  function dsRefusal(ws: WebSocket): string | null {
    switch (dsClientOf(ws)?.by) {
      case 'ip':
        return 'This device is a Driver Station — use a phone or another device for this';
      case 'hostname':
        return "This device looks like a Driver Station — use another device, or tell this page it isn't one";
      default:
        return null;
    }
  }

  /** Outside the field with no credential. Any credential counts as on site. */
  function isStranger(ws: WebSocket): boolean {
    if (!outsiders.has(ws)) return false;
    if (adminConnections.has(ws) || operatorConnections.has(ws)) return false;
    const cookie = outsiders.get(ws);
    return !(cookie && externalAccessStore?.isValid(cookie));
  }

  /** Call after anything that changes what an outsider holds. A stranger that
   *  now has a credential gets the field's state on the socket it's on, so the
   *  page needs no reload. One that lost it is closed, which also ends its
   *  subscriptions, and comes back as a stranger. */
  function reviewOutsiders() {
    for (const ws of outsiders.keys()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const stranger = isStranger(ws);
      if (stranger && admitted.delete(ws)) {
        ws.close(ACCESS_REVOKED, 'Access revoked');
      } else if (!stranger && !admitted.has(ws)) {
        admitted.add(ws);
        sendFieldState(ws);
      }
    }
  }

  /** Why a stranger may not send this, or null. */
  function outsiderRefusal(ws: WebSocket, type: unknown): string | null {
    if (!isStranger(ws) || isOpenToOutsiders(type)) return null;
    if (!isLineMessage(type) || !queueOnline()) return 'This only works from the field network';
    const wait = strangerLineChanges.take(wsToIp.get(ws) ?? 'unknown');
    return wait === null ? null : `Too many changes. Try again in ${Math.ceil(wait / 1000)} seconds.`;
  }

  /** Why this connection may not send this, now, or null. */
  function lineRefusal(ws: WebSocket, data: unknown): string | null {
    const access = setup?.queue?.store.getState().settings.lineAccess ?? 'anyone';
    // A team with no password can still get in line, whatever its robot needs.
    const refused = access === 'team' ? teamRefusal(ws, data, false) : refusal(ws, lineTier(access), data);
    return refused && access === 'staff' ? 'Field staff are running the line. Ask them to add your team.' : refused;
  }

  /** Whether this connection holds a live login for the team. */
  function loggedInAsTeam(ws: WebSocket, team: number): boolean {
    const deviceId = teamConnections.get(ws)?.get(team);
    return !!deviceId && !!teamAuth?.listDevices(team).some(d => d.id === deviceId);
  }

  /**
   * Why this connection may not change these teams' settings, or null. A team
   * with a password takes its login; with `everyTeam`, so does one without,
   * which can't be had until an admin gives it one.
   */
  function teamRefusal(ws: WebSocket, data: unknown, everyTeam: boolean): string | null {
    if (!teamAuth || adminConnections.has(ws)) return null;
    // A 99xx spare linked to its team today is that team's robot: its
    // settings take the team's login (spares never have their own).
    const owner = (t: number) => teamLinks?.teamFor(t) ?? t;
    const teams = new Set(teamsOfMessage(data, s => radioManager.getTeamForStation(s)).map(owner));
    // Moving a spare that is another team's today takes that team's login too,
    // or anyone could take its robot by linking it to their own.
    if (isLinkTeam(data) && owner(data.robotTeam) !== data.robotTeam) teams.add(owner(data.robotTeam));
    const strange = [...teams].filter(t => !loggedInAsTeam(ws, t));
    const locked = strange.filter(t => teamAuth.hasPassword(t));
    if (locked.length) return `Team ${locked.join(' and ')} has a password. Log in on the team's page first.`;
    if (!everyTeam || !strange.length) return null;
    const spare = strange.find(isStandInTeam);
    return spare !== undefined
      ? `${spare} is a spare robot's number. Link it to its team first.`
      : `Every team has to log in at this field. Get Team ${strange.join(' and ')}'s password from a field admin first.`;
  }

  /** Why this connection may not send a message of this tier, or null. */
  function refusal(ws: WebSocket, access: MessageAccess, data?: unknown): string | null {
    switch (access) {
      case 'anyone':
        return null;
      case 'team':
        return teamRefusal(ws, data, robotAccess?.loginRequired() ?? false);
      case 'admin':
        return setupWritesAllowed(ws) ? null : 'Admin authentication required';
      case 'adminOnly':
        return adminConnections.has(ws) ? null : 'Admin authentication required';
      case 'operator':
        if (adminConnections.has(ws)) return null;
        if (!operatorConnections.has(ws)) return setupWritesAllowed(ws) ? null : 'Admin authentication required';
        return dsRefusal(ws);
      case 'staff':
        if (adminConnections.has(ws)) return null;
        return (
          dsRefusal(ws) ??
          (operatorAuth?.isRequired() && !operatorConnections.has(ws) ? 'Operator login required' : null)
        );
    }
  }

  /** Tell the asking client what its Wi-Fi request came to. Waits and
   *  applies show through the broadcast pending state; the two quiet
   *  outcomes need a word. Releases stay quiet either way. */
  /** A team's preferences, to the asking client only. */
  function sendTeamPrefs(ws: WebSocket, team: number) {
    const tp = setup?.teamPrefs;
    if (!tp) return;
    const prefs = tp.store.get(team);
    ws.send(
      JSON.stringify({
        type: 'teamPrefsState',
        team,
        nudge: prefs.nudge,
        pushDevices: prefs.push.map(d => ({ endpoint: d.endpoint, label: d.label, addedAt: d.addedAt })),
        vapidPublicKey: tp.vapidPublicKey() ?? undefined,
        slackAvailable: tp.slackAvailable(),
      } satisfies TeamPrefsState),
    );
  }

  /** The queue manager's actions from /queue and /match. */
  function handleQueueAdmin(queue: NonNullable<NonNullable<typeof setup>['queue']>, msg: QueueAdmin, ws: WebSocket) {
    const store = queue.store;
    const info = (text: string) => ws.send(JSON.stringify({ info: text }));
    switch (msg.type) {
      case 'queueAdd':
        store.add({
          red: msg.red,
          blue: msg.blue,
          scheduledAt: msg.scheduledAt,
          notes: msg.notes,
          atFront: msg.atFront,
        });
        break;
      case 'queueUpdate':
        store.update(msg.id, { red: msg.red, blue: msg.blue, scheduledAt: msg.scheduledAt, notes: msg.notes });
        break;
      case 'queueRemove':
        store.remove(msg.id);
        break;
      case 'queueReorder':
        store.reorder(msg.ids);
        break;
      case 'queueSkip':
        store.skip(msg.id);
        break;
      case 'queueRequeue':
        store.requeue(msg.id);
        break;
      case 'queueForm':
        if (!store.formFromLine(msg.shape, msg.allowShort)) info('Not enough teams in the line for that shape');
        break;
      case 'queueSettings':
        store.updateSettings(msg.settings);
        break;
      case 'queueGuestWifi':
        store.setGuestWifi(msg.wifi);
        // Not to strangers or the scoreboard socket: `broadcast` leaves them out
        broadcast({ type: 'guestWifiState', wifi: store.getGuestWifi() } satisfies GuestWifiState);
        break;
      case 'queueLineRemove':
        store.leaveLine(msg.team);
        break;
      case 'queueLineMove':
        store.moveInLine(msg.team, msg.index);
        break;
      case 'queueReplaceTeam': {
        const r = store.replaceTeam(msg.id, msg.team);
        info(
          !r.replaced
            ? 'Nothing to replace'
            : r.withTeam
              ? `Team ${msg.team} swapped out for team ${r.withTeam} from the line`
              : `Team ${msg.team} dropped from the match — the line is empty`,
        );
        break;
      }
      case 'queueSetupNext':
        console.log(`Queue: set up next match (${msg.mode})${msg.id ? ` for ${msg.id}` : ''}`);
        queue
          .setupNext(msg.id, msg.mode)
          .then(result => {
            if (result.problems.length > 0) ws.send(JSON.stringify({ error: result.problems.join(' · ') }));
            else if (result.entry) info(`Match ${result.entry.number} is set up`);
          })
          .catch(err => {
            appError('Error setting up the next match: ' + (err instanceof Error ? err.message : String(err)));
            ws.send(JSON.stringify({ error: 'Failed to set up the next match', details: String(err) }));
          });
        break;
      case 'queueClear':
        store.clear(msg.played);
        break;
      case 'queueImport': {
        const n = store.addMany(msg.entries, msg.replace);
        info(`${n} match${n === 1 ? '' : 'es'} added to the queue`);
        break;
      }
    }
  }

  function reportConfigureResult(ws: WebSocket, result: ConfigureResult, ssid: string) {
    if (!ssid) return;
    if (result.result === 'noop') {
      ws.send(JSON.stringify({ info: 'No changes detected — configuration already active' }));
    } else if (result.result === 'kept') {
      ws.send(JSON.stringify({ info: `${ssid} stays on the field — the release waiting for it was withdrawn` }));
    }
  }

  function setupConfigMessage(): SetupConfigState {
    const store = setup!.configStore;
    const config = store.get();
    // Every internal client gets this on connect, station pages included, so
    // secrets in the settings (timelapse action headers) go out masked.
    return {
      type: 'setupConfigState',
      config: { ...config, settings: redactSetupSettings(config.settings) },
      nextStep: store.nextStep(),
    };
  }

  async function runAndBroadcastProbe(): Promise<void> {
    if (!setup || setupProbeInFlight) return;
    setupProbeInFlight = true;
    try {
      const probe = await setup.runProbe();
      broadcast(probe);
      // A step that passes is done — the operator doesn't have to say so, as
      // long as they have the wizard open.
      if (setupWatchers.size === 0) return;
      // (The store's own listener broadcasts the new progress.)
      setup.configStore.markPassingStepsDone(probe.steps);
    } catch (err) {
      appWarn(`Setup probe failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setupProbeInFlight = false;
    }
  }

  if (setup?.matchRecorder) {
    setup.matchRecorder.addListener(state => broadcast(state));
  }
  if (setup?.practice) {
    setup.practice.recorder.addListener(state => broadcast(state));
  }
  if (setup?.timelapse) {
    setup.timelapse.addListener(state => broadcast(state));
  }

  if (games) {
    games.registry.addListener(() => broadcast(games.catalog()));
  }

  if (setup) {
    setup.configStore.addListener(() => broadcast(setupConfigMessage()));
    // Live re-check, so a step goes green the moment the operator fixes it.
    setInterval(() => {
      if (setupWatchers.size > 0) void runAndBroadcastProbe();
    }, 5000).unref();
  }

  // Broadcast support state changes to all clients
  supportStore?.addListener(broadcast);

  // Broadcast Slack config state changes to all clients
  slackBridge?.addListener(broadcast);

  // Broadcast external access token state changes to all clients
  externalAccessStore?.addListener(broadcast);
  externalAccessStore?.addListener(() => reviewOutsiders());

  matchAudio?.addStateListener(broadcast);

  // Broadcast match history changes to all clients
  matchHistoryStore?.addListener(broadcast);

  /** The leaderboard is all the TVs need from match history (the read-only
   *  /ws/scores socket never gets the history itself). Sent only when it
   *  actually changes — most history edits (reviews, recordings) don't
   *  touch it. */
  let leaderboardJson = '';
  /** Off until match control turns it on for a speed challenge day, and off
   *  again after a restart — history keeps every past event's runs, so a
   *  leaderboard left on would sit on the TVs through ordinary practice. */
  let leaderboardOnTv = false;
  /** Today unless match control says otherwise, and today again after a
   *  restart — the same reasoning as the TV switch. */
  let leaderboardScope: LeaderboardScope = 'today';
  function leaderboardMessage(): ChallengeLeaderboardState {
    const matches = matchHistoryStore?.getState().matches ?? [];
    const since = leaderboardScope === 'today' ? startOfDay(Date.now()) : 0;
    return {
      type: 'challengeLeaderboard',
      tables: challengeLeaderboard(matches, since),
      scope: leaderboardScope,
      anyRuns: hasChallengeRuns(matches),
      onTv: leaderboardOnTv,
    };
  }
  function refreshLeaderboard() {
    const msg = leaderboardMessage();
    const json = JSON.stringify(msg);
    if (json === leaderboardJson) return;
    leaderboardJson = json;
    broadcast(msg);
  }
  if (matchHistoryStore) {
    leaderboardJson = JSON.stringify(leaderboardMessage());
    matchHistoryStore.addListener(refreshLeaderboard);
    // A "today" leaderboard empties at midnight with no history change to
    // trigger it. Unchanged rankings aren't re-sent, so this is nearly free.
    setInterval(refreshLeaderboard, 60_000);
  }

  // Broadcast usage tracking state changes to all clients
  usageTracker?.addListener(broadcast);

  // Handle incoming Slack messages and forward to appropriate chat WebSocket clients
  if (slackBridge && supportStore) {
    slackBridge.onSlackMessage = (threadTs, senderName, text) => {
      const session = supportStore.getChatSessionBySlackThread(threadTs);
      if (!session) return;

      const message = supportStore.addChatMessage(session.id, 'admin', senderName, text);
      if (!message) return;

      // Send to all connected clients that are in this chat session
      const incoming = { type: 'supportChatMessage', message };
      const data = JSON.stringify(incoming);
      for (const [clientWs, sessionId] of wsToChatSession) {
        if (sessionId === session.id && clientWs.readyState === WebSocket.OPEN) {
          try {
            clientWs.send(data);
          } catch {
            // Client in bad state
          }
        }
      }
    };
  }

  /** Everything a connection is told about the field on arrival. Nothing here
   *  reaches a stranger, so it can't be on the internet by accident. */
  function sendFieldState(ws: WebSocket) {
    // Send initial history + match state
    ws.send(JSON.stringify(radioManager.getStatusHistory()));
    ws.send(JSON.stringify(matchEngine.getState()));
    if (leaderboardJson) ws.send(leaderboardJson);

    // Send known guest-network hostnames (IP → device name)
    if (hostnameResolver) {
      ws.send(JSON.stringify(hostnameResolver.getState()));
    }

    // Whether this page needs an operator login
    sendOperatorState(ws);

    // What is wrong with the field right now
    sendProblems([ws]);

    // Which teams have a password, and which have locked their network
    if (teamAuth) ws.send(JSON.stringify(teamAuthStatusMessage()));

    // Send initial route preference state
    sendRouteState(ws, wsToIp.get(ws) ?? 'unknown');

    // Send whether this device is a Driver Station
    sendDsClientState(ws, dsClientOf(ws));

    // The TVs showing the scoreboard
    ws.send(JSON.stringify(receiverList()));

    // Send initial pending commit state
    ws.send(
      JSON.stringify({ type: 'pendingCommitState', ...radioManager.getPendingState() } satisfies PendingCommitState),
    );

    // Whether the radio is reconfiguring, and what that changes
    ws.send(JSON.stringify(radioManager.getReconfigureState()));

    // Send initial last-linked timestamps
    ws.send(
      JSON.stringify({
        type: 'lastLinkedState',
        timestamps: radioManager.getLastLinkedTimestamps(),
      } satisfies LastLinkedState),
    );

    // Send server info (start time for uptime display)
    ws.send(serverInfoMessage());

    // Saved team configs are a topic: a team page subscribes to its own.

    // Today's stand-in (99xx) robot links
    if (teamLinks) {
      ws.send(JSON.stringify(teamLinks.getState()));
    }

    // Send the match queue
    if (setup?.queue) {
      ws.send(JSON.stringify(setup.queue.store.getState()));
      ws.send(
        JSON.stringify({ type: 'guestWifiState', wifi: setup.queue.store.getGuestWifi() } satisfies GuestWifiState),
      );
    }

    // Send API key management state
    if (apiKeyStore) {
      ws.send(JSON.stringify(apiKeyStore.getState()));
    }

    // Send port bridge state (available ports and active bridges)
    if (portBridgeManager?.enabled) {
      ws.send(JSON.stringify(portBridgeManager.getState()));
    }

    // Send support system state
    if (supportStore) {
      ws.send(JSON.stringify(supportStore.getState()));
    }

    // Send Slack config state
    if (slackBridge) {
      ws.send(JSON.stringify(slackBridge.getState()));
    }

    // Send external access token state
    if (externalAccessStore) {
      ws.send(JSON.stringify(externalAccessStore.getState()));
    }

    // Send persisted setup state so the wizard can resume where it left off
    if (setup) {
      ws.send(JSON.stringify(setupConfigMessage()));
    }

    // The games the field can run, for the /admin game picker
    if (games) {
      ws.send(JSON.stringify(games.catalog()));
    }

    // Send audio device state
    if (matchAudio) {
      ws.send(JSON.stringify(matchAudio.getState()));
    }

    // Match history, practice runs, usage and the timelapse are not sent
    // here: pages that show them subscribe (see TopicSubscriptions).

    // Send match video recorder state
    if (setup?.matchRecorder) {
      ws.send(JSON.stringify(setup.matchRecorder.getState()));
    }

    // Robots' 2.4 GHz networks heard nearby
    if (setup?.robotWifi) {
      ws.send(JSON.stringify(setup.robotWifi.getState()));
    }
    // Other access points using teams' network names on 6 GHz
    if (setup?.sixGhzWatch) {
      ws.send(JSON.stringify(setup.sixGhzWatch.getState()));
    }
    // Wireless cards on the host (admin page)
    if (setup?.wifiCards) {
      ws.send(JSON.stringify(setup.wifiCards.getState()));
    }
    // Software update (admin page)
    if (setup?.selfUpdate) {
      ws.send(JSON.stringify(setup.selfUpdate.getState()));
    }
    if (setup?.mainDisplay) ws.send(JSON.stringify(setup.mainDisplay.getState()));

    for (const listener of fieldClientListeners) listener(ws);
  }

  wss.on('connection', (ws: WebSocket, req) => {
    // Public connections (/ws/scores) are read-only and only receive score + match data.
    // Handle them separately to avoid leaking sensitive state.
    if (req.url?.startsWith('/ws/scores')) {
      publicConnections.add(ws);
      const publicIp = normalizeIp(getRealClientIp(req.socket.remoteAddress, req.headers, trustedProxyMatcher));
      const onSite = !isCrossSite(req.headers) && isOnSite(publicIp, siteNetworks);
      if (onSite) publicOnSite.add(ws);
      console.log(`Public scores client connected: ${publicIp} (${onSite ? 'on site' : 'off site'})`);
      ws.send(JSON.stringify(matchEngine.getState()));
      if (leaderboardJson) ws.send(leaderboardJson);
      ws.send(serverInfoMessage());
      ws.send(JSON.stringify(radioManager.getReconfigureState()));
      // The queue view: the queue on site, a notice that says why not off it
      if (onSite) {
        if (setup?.queue) ws.send(JSON.stringify(setup.queue.store.getState()));
        if (setup?.mainDisplay) ws.send(JSON.stringify(setup.mainDisplay.getState()));
      } else if (setup?.queue) {
        ws.send(outsideQueueMessage(setup.queue.store.getState()));
      } else {
        ws.send(JSON.stringify({ type: 'queueOffSite' } satisfies QueueOffSite));
      }
      // Cast receivers (Chromecast TVs) load the public scores page, so their
      // registration arrives on this socket. Accept ONLY that message here —
      // everything else on the read-only socket stays ignored.
      ws.on('message', (raw: Buffer) => {
        try {
          const data: unknown = JSON.parse(raw.toString());
          if (isCastReceiverRegister(data)) registerReceiver(ws, req, data);
        } catch {
          // Malformed message on the public socket — ignore
        }
      });
      ws.on('close', () => {
        publicConnections.delete(ws);
        publicOnSite.delete(ws);
        if (castReceivers.delete(ws)) receiversChanged();
      });
      ws.on('error', err => {
        console.error('Public WebSocket error:', err.message);
        ws.terminate();
      });
      // Score state is sent by the index.ts connection handler (which checks publicConnections)
      return;
    }

    // The upgrade request's socket, not ws's private `_socket`: Bun's built-in
    // `ws` has no `_socket`, so every client would read as 'unknown'.
    const socketRemoteAddress = req.socket.remoteAddress;
    const rawIp = getRealClientIp(socketRemoteAddress, req.headers, trustedProxyMatcher);
    // `let`: a client seen over IPv6 switches to its IPv4 address below.
    let clientIp = normalizeIp(rawIp);
    console.log(`New client connected: ${clientIp}`);

    wsToIp.set(ws, clientIp);

    const crossSite = isCrossSite(req.headers);
    if (crossSite || !isOnSite(clientIp, siteNetworks)) {
      // A cookie doesn't count for another site's page: it would be the
      // visitor's browser lending that page their access.
      outsiders.set(ws, crossSite ? undefined : accessCookieOf(req.headers.cookie));
    }

    // Resolve the client's own hostname so pages can label it (e.g. "YOU" rows)
    hostnameResolver?.track(clientIp);

    // Everything pFMS does with a client's address — route preference,
    // Drive, DS matching — is IPv4, so a laptop that reached us over IPv6
    // is known by the same device's IPv4 address once the neighbour table
    // gives it. Handlers read clientIp when they run, so they all follow.
    if (isIPv6(clientIp)) {
      const seenAs = clientIp;
      void ipv4OfNeighbor(seenAs).then(v4 => {
        if (!v4 || ws.readyState !== WebSocket.OPEN) return;
        console.log(`Client ${seenAs} is ${v4} over IPv4`);
        clientIp = v4;
        wsToIp.set(ws, v4);
        hostnameResolver?.track(v4);
        sendRouteState(ws, v4);
        sendDsClientState(ws, dsClientOf(ws));
      });
    }

    // A stranger gets its heartbeat and the answers to its own login messages.
    // Everything else waits: see reviewOutsiders.
    if (isStranger(ws)) {
      ws.send(serverInfoMessage());
      if (setup?.queue) ws.send(outsideQueueMessage(setup.queue.store.getState()));
    } else {
      if (outsiders.has(ws)) admitted.add(ws);
      sendFieldState(ws);
    }

    ws.on('close', () => {
      wsToIp.delete(ws);
      outsiders.delete(ws);
      admitted.delete(ws);
      adminConnections.delete(ws);
      operatorConnections.delete(ws);
      teamConnections.delete(ws);
      operatorStateSent.delete(ws);
      problemsSent.delete(ws);
      dsNoticeDismissed.delete(ws);
      dsClientStateSent.delete(ws);
      topicSubs.drop(ws);
      wsToChatSession.delete(ws);
      setupWatchers.delete(ws);
      if (castReceivers.delete(ws)) receiversChanged();
      kioskWatchers.delete(ws);
    });

    ws.on('error', err => {
      console.error(`WebSocket error from ${clientIp}:`, err.message);
      ws.terminate();
    });

    ws.on('message', (message: string) => {
      whileAnswering(
        reason => {
          const error = readableRefusal(reason, s => radioManager.getTeamForStation(s));
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ error }));
        },
        () => handleMessage(message),
      );
    });

    const handleMessage = (message: string) => {
      let data: unknown;
      try {
        data = JSON.parse(message);
      } catch {
        appError('Invalid JSON from client');
        ws.send(JSON.stringify({ error: 'Invalid JSON', details: 'Could not parse message' }));
        return;
      }

      // Log what arrived for debugging, without passphrases, tokens or keys.
      console.log('Received message:', redactForLog(data));

      // Who may send what is decided in one place: see src/wsAccess.ts.
      const type = (data as { type?: unknown } | null)?.type;
      const refused =
        outsiderRefusal(ws, type) ?? (isLineMessage(type) ? lineRefusal(ws, data) : refusal(ws, accessOf(type), data));
      if (refused) {
        appWarn(`Refused ${String(type)} from ${whoIs(clientIp)}: ${refused}`);
        ws.send(JSON.stringify({ error: refused }));
        return;
      }
      const operator = operatorConnections.get(ws);
      if (operator && type !== 'staffHeartbeat' && accessOf(type) === 'staff') {
        console.log(`${String(type)} by operator device "${operator.name}" at ${whoIs(clientIp)}`);
      }

      if (isStationUpdate(data)) {
        if (matchEngine.isMatchActive()) {
          ws.send(JSON.stringify({ error: 'Cannot reconfigure stations during an active match' }));
        } else {
          const current = radioManager.getStationConfig(data.station);
          const sameRobot = current && current.ssid === data.ssid && current.wpaKey === data.wpaKey;
          const internetChanged = current && !!current.internetAccess !== !!data.internetAccess;

          if (sameRobot && internetChanged) {
            // Only internet access changed — toggle it without reconfiguring
            // the radio. Asking again also means "keep it on the field".
            radioManager.keepRobot(data.ssid);
            radioManager.toggleInternetAccess(data.station, !!data.internetAccess).catch(err => {
              appError('Error toggling internet access: ' + err.message);
              ws.send(JSON.stringify({ error: 'Failed to toggle internet access', details: err.message }));
            });
          } else if (
            data.ssid &&
            !current?.ssid &&
            savedTeamStore &&
            setup?.robotWifi?.listening() &&
            savedTeamStore.getTeam(data.ssid)?.wpaKey !== data.wpaKey &&
            !StationNameList.some(s => radioManager.getStationConfig(s)?.ssid === data.ssid)
          ) {
            // A passphrase pFMS doesn't know yet, for a robot not on the
            // field: check it on the robot's own network before the field
            // reconfigures (a wrong one would cost everyone a reconfigure to
            // find out). Saved now; on the field once it checks out.
            savedTeamStore.saveTeam(data.ssid, data.wpaKey, data.internetAccess);
            setup.robotWifi.requestConnect(data.ssid);
            ws.send(
              JSON.stringify({
                info:
                  `Saved ${data.ssid}. pFMS checks the passphrase on your robot first, and connects it as soon ` +
                  `as it works — make sure the robot is on.`,
              }),
            );
          } else {
            // Everything else goes through the pending list, which decides
            // whether it is a no-op, a kept robot, a wait, or an apply.
            radioManager
              .configure(data.station, data)
              .then(result => reportConfigureResult(ws, result, data.ssid))
              .catch(err => {
                appError('Error configuring station: ' + err.message);
                ws.send(JSON.stringify({ error: 'Failed to configure station', details: err.message }));
              });
          }
        }
      } else if (isCancelStationChange(data)) {
        radioManager.cancelStagedChange(data.station);
      } else if (isCancelPendingChange(data)) {
        radioManager.cancelPendingChange(data.id);
      } else if (isLeaveWifiLine(data)) {
        radioManager.leaveLine(data.ssid);

        // ── Match queue ──────────────────────────────────────────────
      } else if (isQueueJoinLine(data)) {
        if (!setup?.queue) {
          ws.send(JSON.stringify({ error: 'The match queue is not available' }));
        } else {
          const r = setup.queue.store.joinLine(data.team, data.alliance);
          if (r === 'closed') ws.send(JSON.stringify({ error: 'The line is closed right now — ask field staff' }));
          else if (r === 'queued')
            ws.send(JSON.stringify({ info: `Team ${data.team} is already in an upcoming match` }));
        }
      } else if (isQueueLeaveLine(data)) {
        setup?.queue?.store.leaveLine(data.team);
      } else if (isQueueAdmin(data)) {
        if (!setup?.queue) ws.send(JSON.stringify({ error: 'The match queue is not available' }));
        else handleQueueAdmin(setup.queue, data, ws);

        // ── Team preferences: nudges and push (team-page trust, like the
        //    rest of the team page) ─────────────────────────────────────
      } else if (isTeamPrefsGet(data)) {
        sendTeamPrefs(ws, data.team);
      } else if (isTeamPrefsSet(data)) {
        setup?.teamPrefs?.store.setNudge(data.team, data.nudge);
        sendTeamPrefs(ws, data.team);
      } else if (isPushSubscribe(data)) {
        setup?.teamPrefs?.store.addPushDevice(data.team, data.subscription, data.label);
        sendTeamPrefs(ws, data.team);
      } else if (isPushUnsubscribe(data)) {
        setup?.teamPrefs?.store.removePushDevice(data.team, data.endpoint);
        sendTeamPrefs(ws, data.team);
      } else if (isRobotWifiTest(data)) {
        // Rate-limited per station inside the scanner.
        setup?.robotWifi?.test(data.station);
      } else if (isWifiTestJoin(data)) {
        if (setup?.wifiCards) {
          // The result is broadcast in the card state; only a refusal comes back here.
          setup.wifiCards.testJoin(data.iface, data.ssid, data.passphrase || undefined).catch((err: Error) => {
            ws.send(JSON.stringify({ error: `Test join refused: ${err.message}` }));
          });
        }
      } else if (isPushTest(data)) {
        const tp = setup?.teamPrefs;
        if (!tp) ws.send(JSON.stringify({ error: 'Push is not set up on this field' }));
        else {
          tp.testPush(data.team)
            .then(r => {
              const text =
                r.devices === 0
                  ? 'No devices are subscribed for this team yet'
                  : `Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}` +
                    (r.gone ? ` (${r.gone} no longer reachable, forgotten)` : '');
              ws.send(JSON.stringify({ info: text }));
              if (r.gone) sendTeamPrefs(ws, data.team);
            })
            .catch(err => ws.send(JSON.stringify({ error: 'Test push failed', details: String(err) })));
        }
      } else if (isInternetToggle(data)) {
        if (matchEngine.isMatchActive()) {
          ws.send(JSON.stringify({ error: 'Cannot toggle internet access during an active match' }));
        } else {
          radioManager.toggleInternetAccess(data.station, data.enabled).catch(err => {
            appError('Error toggling internet access: ' + err.message);
            ws.send(JSON.stringify({ error: 'Failed to toggle internet access', details: err.message }));
          });
        }
      } else if (isDriveAction(data)) {
        if (clientIp === 'unknown') {
          ws.send(JSON.stringify({ error: 'Cannot drive: client IP could not be determined' }));
        } else if (data.station === null) {
          // Stop driving: clear forward path (ip rule) and reverse path (DNAT)
          clearRoutePreference(clientIp)
            .then(() => {
              sendRouteState(ws, clientIp);
              onDriveAction?.(clientIp, null);
            })
            .catch(tellAsker("Driving didn't stop"));
        } else {
          const team = radioManager.getTeamForStation(data.station);
          if (team === null) {
            ws.send(JSON.stringify({ error: 'Station has no team assigned' }));
          } else if (robotAccess && !robotAccess.mayReach(team, clientIp)) {
            const why = `Only Team ${robotAccess.ownerOf(team)}'s logged-in laptops can drive this robot. Log in on this laptop first.`;
            ws.send(JSON.stringify({ error: 'Could not drive', details: why }));
          } else {
            // Start driving: set forward path (ip rule) and reverse path (DNAT)
            setRoutePreference(clientIp, data.station, team)
              .then(() => {
                sendRouteState(ws, clientIp);
                onDriveAction?.(clientIp, data.station);
              })
              .catch(err => {
                appError('Error starting drive: ' + err.message);
                ws.send(JSON.stringify({ error: 'Could not drive', details: err.message }));
              });
          }
        }
      } else if (isRoutePreferenceMsg(data)) {
        // Legacy: route preference only sets the forward path (ip rule), not DNAT.
        // New clients should use 'drive' instead.
        if (clientIp === 'unknown') {
          ws.send(JSON.stringify({ error: 'Cannot set route preference: client IP could not be determined' }));
        } else if (data.station === null) {
          clearRoutePreference(clientIp)
            .then(() => sendRouteState(ws, clientIp))
            .catch(tellAsker('Could not clear the route preference'));
        } else {
          const team = radioManager.getTeamForStation(data.station);
          if (team === null) {
            ws.send(JSON.stringify({ error: 'Station has no team assigned' }));
          } else {
            setRoutePreference(clientIp, data.station, team)
              .then(() => sendRouteState(ws, clientIp))
              .catch(err => {
                appError('Error setting route preference: ' + err.message);
                ws.send(JSON.stringify({ error: 'Could not set the route preference', details: err.message }));
              });
          }
        }
      } else if (isStationJoinAlliance(data)) {
        matchEngine.joinStationAlliance(data.station, data.alliance);
      } else if (isStationLeave(data)) {
        matchEngine.leaveStation(data.station);
      } else if (isStationReady(data)) {
        matchEngine.setReady(data.station, data.ready);
      } else if (isStationStartMatch(data)) {
        matchEngine.startMatch();
      } else if (isStationPauseMatch(data)) {
        matchEngine.pauseMatch();
      } else if (isStationResumeMatch(data)) {
        matchEngine.resumeMatch();
      } else if (isStationClearEmptyMatch(data)) {
        const who = data.team ? `team ${data.team}'s page` : `a team page (${clientIp})`;
        if (!matchEngine.clearEmptySetup(who)) {
          ws.send(
            JSON.stringify({
              error: 'The match can no longer be cleared from here: a team has joined it, or it has already ended.',
            }),
          );
        }
      } else if (isUpdateMatchConfig(data)) {
        matchEngine.updateMatchConfig(data.config);
      } else if (isAdminStopMatch(data)) {
        matchEngine.stopMatch();
      } else if (isAdminGlobalEStop(data)) {
        console.log(`Field E-Stop pressed by ${whoIs(clientIp)}`);
        matchEngine.fieldEStop();
      } else if (isAdminClearFieldEStop(data)) {
        console.log(`Field E-Stop clear pressed by ${whoIs(clientIp)}`);
        matchEngine.clearFieldEStop();
      } else if (isAdminStationEStop(data)) {
        console.log(`E-Stop for ${data.station} pressed by staff at ${whoIs(clientIp)}`);
        matchEngine.stationEStop(data.station, 'staff');
      } else if (isAdminStationDisable(data)) {
        matchEngine.stationDisable(data.station, 'admin');
      } else if (isAdminStationEnable(data)) {
        matchEngine.undisable(data.station, true);
      } else if (isAdminClearEStop(data)) {
        console.log(`E-Stop clear for ${data.station} pressed by ${whoIs(clientIp)}`);
        matchEngine.clearEStop(data.station);

        // ── Field reset ──────────────────────────────────────────────
        // Staff escape hatches for a field that has got stuck (2026-09-27:
        // the radio and pFMS disagreed for ten minutes and every screen kept
        // showing "Reconfiguration in progress"). Gated like clearMatchHistory;
        // refused mid-match because both take every robot off the field.
      } else if (isAdminClearAllStations(data)) {
        if (matchEngine.isMatchActive()) {
          ws.send(JSON.stringify({ error: 'Cannot clear the radio during an active match' }));
        } else {
          console.log(`Admin cleared all robots from the radio (${clientIp})`);
          for (const station of StationNameList) radioManager.cancelStagedChange(station);
          radioManager.clearAllConfigurations().catch(err => {
            const details = err instanceof Error ? err.message : String(err);
            appError('Error clearing all radio configurations: ' + details);
            ws.send(JSON.stringify({ error: 'Failed to clear the radio', details }));
          });
        }
      } else if (isAdminRestart(data)) {
        if (matchEngine.isMatchActive()) {
          ws.send(JSON.stringify({ error: 'Cannot restart pFMS during an active match' }));
        } else if (!setup?.restart) {
          ws.send(JSON.stringify({ error: 'Restart is not available in this environment' }));
        } else {
          console.log(`Admin requested a pFMS restart (${clientIp})`);
          setup.restart();
        }
      } else if (isResolveProblem(data)) {
        console.log(`Problem "${data.id}": fix asked for by ${whoIs(clientIp)}`);
        const reply = (msg: object) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
        };
        problems
          .resolve(data.id)
          .then(
            () => reply({ info: 'Done' }),
            (err: Error) => reply({ error: err.message }),
          )
          .finally(() => void runAndBroadcastProbe());
      } else if (isSelfUpdateCheck(data)) {
        setup?.selfUpdate?.check().catch(err => {
          ws.send(JSON.stringify({ error: 'Could not check for updates', details: (err as Error).message }));
        });
      } else if (isMainDisplayCameraSet(data)) {
        const refused = setup?.mainDisplay
          ? setup.mainDisplay.set(data.camera, clientIp)
          : 'The main display camera is not available here';
        if (refused) ws.send(JSON.stringify({ error: `Main display: ${refused}` }));
      } else if (isSelfUpdateApply(data)) {
        const blocked = !setup?.selfUpdate ? 'Updating is not available here' : setup.selfUpdate.refusal();
        if (blocked) {
          ws.send(JSON.stringify({ error: blocked }));
        } else {
          setup!.selfUpdate!.apply(`the admin page (${clientIp})`).catch(err => {
            ws.send(JSON.stringify({ error: 'Update failed', details: (err as Error).message }));
          });
        }
      } else if (isMatchCreate(data)) {
        matchEngine.createMatch();
      } else if (isMatchCancel(data)) {
        matchEngine.cancelMatch();
      } else if (isMatchAbortCountdown(data)) {
        matchEngine.abortCountdown();
      } else if (isMatchClear(data)) {
        matchEngine.clearMatch();
      } else if (isMatchSwapStation(data)) {
        matchEngine.swapStationAlliance(data.station);
      } else if (isMatchKickStation(data)) {
        matchEngine.kickStation(data.station);
      } else if (isMatchForceStationReady(data)) {
        matchEngine.setReady(data.station, true, { force: true });
      } else if (isMatchSetAutoWinner(data)) {
        matchEngine.setAutoWinner(data.winner);
      } else if (isMatchChallengeAdjust(data)) {
        matchEngine.challengeAdjust(data.alliance, data.laps ?? 0, data.penalties ?? 0);
      } else if (isMatchChallengeFinish(data)) {
        matchEngine.challengeFinish(data.alliance);
      } else if (isMatchRelayAdvance(data)) {
        matchEngine.relayAdvance(data.alliance, 'staff');
      } else if (isMatchRequestReady(data)) {
        matchEngine.setReadyRequested(data.requested);
      } else if (isMatchStaffIgnore(data)) {
        matchEngine.setStaffIgnored(data.role, data.ignored);
      } else if (isStaffReady(data)) {
        matchEngine.setStaffReady(data.role, data.ready);
      } else if (isStaffHeartbeat(data)) {
        matchEngine.staffHeartbeat(data.role);
      } else if (isPlayGetReady(data)) {
        // "Get ready" attention sound: field speaker + every un-muted display.
        // Hold match starts until the clip clears the exclusive audio device,
        // or a countdown started mid-announcement loses its 3-2-1 audio.
        matchAudio?.play('getready');
        matchEngine.holdStart(3000);
        // The call is a request for a fresh confirmation: everyone readies
        // up again (the ready check stays open).
        matchEngine.clearTeamReadiness('Get Ready called');
        broadcast(data);
      } else if (isStationSelfDisable(data)) {
        matchEngine.stationDisable(data.station, 'self');
      } else if (isStationSelfUndisable(data)) {
        matchEngine.undisable(data.station, false);
      } else if (isStationSelfEStop(data)) {
        console.log(`E-Stop for ${data.station} pressed on its team page at ${whoIs(clientIp)}`);
        matchEngine.stationEStop(data.station, 'team');
      } else if (isStationTeamStop(data)) {
        console.log(
          `${data.stop ? 'Stop' : 'Release'} for ${data.station} pressed on its team page at ${whoIs(clientIp)}`,
        );
        matchEngine.teamStop(data.station, data.stop);
      } else if (isStationSelfAStop(data)) {
        matchEngine.stationAStop(data.station);
      } else if (isStationClearAStop(data)) {
        matchEngine.stationClearAStop(data.station);
      } else if (isApplyConfig(data)) {
        radioManager.applyPendingChanges().catch(err => {
          appError('Error applying config: ' + err.message);
          ws.send(JSON.stringify({ error: 'Failed to apply configuration', details: err.message }));
        });
      } else if (isMatchHoldWifi(data)) {
        // Match-page trust, like Apply now above — which is the stronger
        // power. Whatever is already waiting still needs Apply now.
        console.log(
          `Match page: Wi-Fi changes ${data.hold ? 'held' : 'not held'} while a match is set up (${clientIp})`,
        );
        setup?.configStore.updateSettings({ holdRadioChangesForMatch: data.hold });
      } else if (isRunTeamChecks(data)) {
        onRunTeamChecks?.(data.station);
      } else if (isFirmwareUpdateRequest(data)) {
        onFirmwareUpdate?.(data.wpaKey, data.wpaKey24, !!data.skipReconfigure);
      } else if (isRadioConfigureRequest(data)) {
        onRadioConfigure?.(data.teamNumber, data.wpaKey6, data.wpaKey24, data.ssidSuffix);
      } else if (isStopCast(data)) {
        if (data.receiverId) {
          // Stop a specific receiver
          for (const [rws, info] of castReceivers) {
            if (info.id === data.receiverId && rws.readyState === WebSocket.OPEN) {
              rws.send(JSON.stringify(data));
            }
          }
        } else {
          broadcast(data);
        }
      } else if (isCastReceiverRegister(data)) {
        registerReceiver(ws, req, data);
      } else if (isRemoveSavedTeam(data)) {
        if (savedTeamStore) {
          savedTeamStore.removeTeam(data.ssid);
          setup?.robotWifi?.cancelRequest(data.ssid);
        }
        // Also release any radio slot currently configured with this SSID
        // so the team can re-add the robot without it appearing "already active".
        for (const station of StationNameList) {
          if (radioManager.getStationConfig(station)?.ssid === data.ssid) {
            radioManager
              .configure(station, { ssid: '', wpaKey: '' })
              .catch(tellAsker(`${data.ssid} is removed from the list, but is still on station ${station.slice(4)}`));
            break; // SSIDs are unique across stations
          }
        }
      } else if (isSaveSavedTeam(data)) {
        if (savedTeamStore) {
          savedTeamStore.saveTeam(data.ssid, data.wpaKey);
        }
      } else if (isSetRobotAutoConnect(data)) {
        if (!savedTeamStore?.setAutoConnect(data.ssid, data.autoConnect)) {
          ws.send(JSON.stringify({ error: `No saved robot "${data.ssid}"` }));
        } else if (!data.autoConnect) {
          // Off also withdraws a connect still waiting for its check.
          setup?.robotWifi?.cancelRequest(data.ssid);
        }
      } else if (isEnableSavedRobot(data)) {
        // Enable a previously-saved robot by SSID — server looks up the passphrase
        if (!savedTeamStore) {
          ws.send(JSON.stringify({ error: 'Saved team store not available' }));
        } else if (matchEngine.isMatchActive()) {
          ws.send(JSON.stringify({ error: 'Cannot reconfigure stations during an active match' }));
        } else {
          const saved = savedTeamStore.getTeam(data.ssid);
          if (!saved) {
            ws.send(JSON.stringify({ error: `No saved config found for SSID "${data.ssid}"` }));
          } else {
            radioManager
              .configure(data.station, {
                ssid: saved.ssid,
                wpaKey: saved.wpaKey,
                internetAccess: saved.internetAccess,
              })
              .then(result => reportConfigureResult(ws, result, saved.ssid))
              .catch(err => {
                appError(`Error enabling saved robot ${data.ssid} on ${data.station}: ${err.message}`);
                ws.send(JSON.stringify({ error: 'Failed to configure station', details: err.message }));
              });
          }
        }
      } else if (isCastReceiverSwap(data)) {
        setReceiver(data, { swapped: data.swapped });
      } else if (isCastReceiverMute(data)) {
        setReceiver(data, { muted: data.muted });
      } else if (isCastReceiverView(data)) {
        setReceiver(data, { view: data.view });
      } else if (isChallengeLeaderboardOnTv(data)) {
        leaderboardOnTv = data.show;
        refreshLeaderboard();
      } else if (isChallengeLeaderboardScope(data)) {
        leaderboardScope = data.scope;
        refreshLeaderboard();
      } else if (isCastReceiverChecks(data)) {
        setReceiver(data, { checks: data.checks });
      } else if (isCreateApiKey(data)) {
        if (apiKeyStore) {
          const entry = apiKeyStore.createKey(data.label);
          // Send the full key ONLY to the requesting client (shown once)
          ws.send(JSON.stringify({ type: 'apiKeyCreated', key: entry.key, id: entry.id, label: entry.label }));
        }
      } else if (isRevokeApiKey(data)) {
        apiKeyStore?.revokeKey(data.id);
      } else if (isReactivateApiKey(data)) {
        apiKeyStore?.reactivateKey(data.id);
      } else if (isDeleteApiKey(data)) {
        apiKeyStore?.deleteKey(data.id);
      } else if (isApprovePendingDevice(data)) {
        if (apiKeyStore) {
          const entry = apiKeyStore.approveDevice(data.id, data.label);
          if (entry) {
            // Send the full key ONLY to the requesting admin client (shown once)
            ws.send(JSON.stringify({ type: 'apiKeyCreated', key: entry.key, id: entry.id, label: entry.label }));
          }
        }
      } else if (isDismissPendingDevice(data)) {
        apiKeyStore?.dismissDevice(data.id);
      } else if (isScoreReset(data)) {
        scoringEngine?.reset();
      } else if (isPortBridgeRequest(data)) {
        if (!portBridgeManager?.enabled) {
          ws.send(JSON.stringify({ error: 'Port bridging is not configured on this server' }));
        } else if (data.portVlanId === null) {
          // Unbind all ports from this station
          portBridgeManager.unbridgeAllFromStation(data.station).catch(err => {
            appError('Error unbridging ports: ' + err.message);
            ws.send(JSON.stringify({ error: 'Failed to unbind port', details: err.message }));
          });
        } else {
          portBridgeManager.bridgePort(data.station, data.portVlanId).catch(err => {
            appError('Error bridging port: ' + err.message);
            ws.send(JSON.stringify({ error: 'Failed to bridge port', details: err.message }));
          });
        }

        // ── Station Test Port Mode ─────────────────────────────────
      } else if (isStationTestModeRequest(data)) {
        onStationTestMode?.(data.station, data.portVlanId);
      } else if (isStationTestModeStop(data)) {
        onStationTestModeStop?.(data.station);
      } else if (isStationRadioConfigureRequest(data)) {
        onStationRadioConfigure?.(data.station, data.teamNumber, data.wpaKey6, data.wpaKey24, data.ssidSuffix);
      } else if (isStationFirmwareUpdateRequest(data)) {
        onStationFirmwareUpdate?.(data.station, data.wpaKey, data.wpaKey24, !!data.skipReconfigure);

        // ── Support System ──────────────────────────────────────────
      } else if (isSubmitSupportIssue(data)) {
        if (supportStore) {
          const issue = supportStore.createIssue(
            data.tryingToDo,
            data.stepsPerformed,
            data.expected,
            data.actual,
            { ...data.metadata, clientIp },
            data.screenshotDataUrl,
            data.recentLogs,
          );
          ws.send(JSON.stringify({ type: 'supportIssueCreated', issueId: issue.id }));

          // Forward to Slack if configured
          if (slackBridge?.isConnected()) {
            slackBridge.postIssue(issue).then(threadTs => {
              if (threadTs) {
                supportStore.setIssueSlackThread(issue.id, threadTs);
              }
            });
          }
        }
      } else if (isStartSupportChat(data)) {
        if (supportStore) {
          const session = supportStore.createChatSession(data.issueId, data.senderName);
          wsToChatSession.set(ws, session.id);
          // Slack thread is deferred until the first message arrives
          ws.send(JSON.stringify({ type: 'supportChatStarted', sessionId: session.id }));
        }
      } else if (isSendSupportChatMessage(data)) {
        if (supportStore) {
          const message = supportStore.addChatMessage(
            data.sessionId,
            'user',
            data.senderName ?? 'Field User',
            data.text,
            data.screenshotDataUrl,
          );
          if (message) {
            const session = supportStore.getChatSession(data.sessionId);

            if (session && !session.slackThreadTs && slackBridge?.isConnected()) {
              // First message — create Slack thread with field config summary
              const configLines: string[] = [];
              for (const station of StationNameList) {
                const config = radioManager.getStationConfig(station);
                if (config?.ssid) {
                  const team = radioManager.getTeamForStation(station);
                  configLines.push(`• ${station}: Team ${team ?? 'unknown'} (${config.ssid})`);
                }
              }
              const configSummary =
                configLines.length > 0 ? configLines.join('\n') : 'No stations currently configured';

              const displayName = session.senderName ?? data.senderName ?? 'Unknown';

              slackBridge.startChatThread(session.id, session.issueId, displayName).then(threadTs => {
                if (!threadTs) return;
                supportStore.setSlackThreadTs(session.id, threadTs);

                // Post field config summary as context
                const headerText = `*Field Configuration:*\n${configSummary}`;
                return slackBridge
                  .postChatMessage(threadTs, 'System', headerText)
                  .then(() => {
                    // If started from an issue, also post issue context
                    if (session.issueId) {
                      const issue = supportStore.getIssue(session.issueId);
                      if (issue) {
                        return slackBridge.postChatMessage(
                          threadTs,
                          'System',
                          `Issue context:\n• *Trying to do:* ${issue.tryingToDo}\n• *What happened:* ${issue.actual}`,
                        );
                      }
                    }
                  })
                  .then(() => {
                    // Post the user's first message
                    slackBridge.postChatMessage(threadTs, displayName, data.text, data.screenshotDataUrl);
                  });
              });
            } else if (session?.slackThreadTs && slackBridge?.isConnected()) {
              // Thread already exists — just forward
              slackBridge.postChatMessage(
                session.slackThreadTs,
                data.senderName ?? 'Field User',
                data.text,
                data.screenshotDataUrl,
              );
            }

            // Broadcast to all clients in this chat session
            const incoming = { type: 'supportChatMessage', message };
            const msgData = JSON.stringify(incoming);
            for (const [clientWs, sessionId] of wsToChatSession) {
              if (sessionId === data.sessionId && clientWs.readyState === WebSocket.OPEN) {
                try {
                  clientWs.send(msgData);
                } catch {
                  // Client in bad state
                }
              }
            }
          }
        }
      } else if (isEndSupportChat(data)) {
        if (supportStore) {
          const session = supportStore.getChatSession(data.sessionId);
          supportStore.endChatSession(data.sessionId);
          wsToChatSession.delete(ws);

          // Notify Slack
          if (session?.slackThreadTs && slackBridge?.isConnected()) {
            slackBridge.postChatEnded(session.slackThreadTs);
          }
        }
      } else if (isCreateIssueFromChat(data)) {
        if (supportStore) {
          const issue = supportStore.createIssueFromChat(data.sessionId, data.tryingToDo, data.actual);
          if (issue) {
            ws.send(JSON.stringify({ type: 'supportIssueCreated', issueId: issue.id }));

            // Forward the new issue to Slack
            if (slackBridge?.isConnected()) {
              slackBridge.postIssue(issue).then(threadTs => {
                if (threadTs) {
                  supportStore.setIssueSlackThread(issue.id, threadTs);
                }
              });
            }
          }
        }

        // ── Driver Station guard ────────────────────────────────────
      } else if (isDsClientDismiss(data)) {
        console.log(`${whoIs(clientIp)} says it isn't the Driver Station sharing its name`);
        dsNoticeDismissed.add(ws);
        sendDsClientState(ws, dsClientOf(ws));

        // ── Admin Auth ──────────────────────────────────────────────
      } else if (isAdminLogin(data)) {
        if (adminAuth) {
          const limited = isStranger(ws);
          const retryAfterMs = limited ? strangerAdminLogins.take(clientIp) : null;
          if (retryAfterMs !== null) {
            appWarn(`Too many admin login attempts from ${whoIs(clientIp)}`);
            const reply: AdminAuthResult = {
              type: 'adminAuthResult',
              authenticated: false,
              passphraseConfigured: adminAuth.isConfigured(),
              locked: adminAuth.isLocked() || undefined,
              retryAfterMs,
            };
            ws.send(JSON.stringify(reply));
            return;
          }
          // Slow on purpose, so the answer comes later and the socket may be gone.
          void adminAuth
            .login(data.passphrase)
            .catch((err: unknown) => {
              appError('Admin login failed: ' + String(err));
              return null;
            })
            .then(token => {
              if (ws.readyState !== WebSocket.OPEN) return;
              if (token) {
                if (limited) strangerAdminLogins.clear(clientIp);
                adminConnections.add(ws);
                sendOperatorDevices(ws);
                // Auto-create an external access token so the admin's browser
                // gets a cookie for remote access without a separate step.
                const extToken = externalAccessStore?.createToken(`Admin login`);
                ws.send(
                  JSON.stringify({
                    type: 'adminAuthResult',
                    authenticated: true,
                    token,
                    passphraseConfigured: true,
                    externalAccessToken: extToken?.token,
                  }),
                );
                reviewOutsiders();
              } else {
                ws.send(
                  JSON.stringify({
                    type: 'adminAuthResult',
                    authenticated: false,
                    passphraseConfigured: adminAuth.isConfigured(),
                    locked: adminAuth.isLocked() || undefined,
                  }),
                );
              }
            });
        }
      } else if (isAdminCheckAuth(data)) {
        if (adminAuth) {
          const valid = adminAuth.validateToken(data.token);
          if (valid) {
            adminConnections.add(ws);
            sendOperatorDevices(ws);
          }
          ws.send(
            JSON.stringify({
              type: 'adminAuthResult',
              authenticated: valid,
              passphraseConfigured: adminAuth.isConfigured(),
              locked: adminAuth.isLocked() || undefined,
            }),
          );
          if (valid) reviewOutsiders();
        }
      } else if (isAdminSetPassphrase(data)) {
        if (adminAuth) {
          // Allow setting passphrase if none is configured, or if this connection is admin-authenticated
          const canSet = !adminAuth.isConfigured() || adminConnections.has(ws);
          if (canSet) {
            void (async () => {
              const success = await adminAuth.setPassphrase(data.passphrase, adminConnections.has(ws));
              if (!success) {
                if (ws.readyState !== WebSocket.OPEN) return;
                ws.send(
                  JSON.stringify({
                    error: `Failed to set passphrase (must be at least ${MIN_PASSPHRASE_LENGTH} characters)`,
                  }),
                );
                return;
              }
              // Auto-login the user who set the passphrase
              const token = await adminAuth.login(data.passphrase);
              if (ws.readyState !== WebSocket.OPEN) return;
              if (token) {
                adminConnections.add(ws);
                sendOperatorDevices(ws);
              }
              ws.send(
                JSON.stringify({
                  type: 'adminAuthResult',
                  authenticated: true,
                  token,
                  passphraseConfigured: true,
                }),
              );
              // A new passphrase ends every session, so one in use from outside
              // goes too. On site, a page keeps its rights until it reconnects.
              for (const other of adminConnections) {
                if (other === ws || !outsiders.has(other)) continue;
                adminConnections.delete(other);
                const ended: AdminAuthResult = {
                  type: 'adminAuthResult',
                  authenticated: false,
                  passphraseConfigured: true,
                };
                if (other.readyState === WebSocket.OPEN) other.send(JSON.stringify(ended));
              }
              reviewOutsiders();
              void runAndBroadcastProbe();
            })().catch(tellAsker("The passphrase wasn't changed"));
          } else {
            ws.send(JSON.stringify({ error: 'Not authorized to change passphrase' }));
          }
        }

        // ── Operator Auth ───────────────────────────────────────────
      } else if (isOperatorLogin(data)) {
        if (operatorAuth) {
          const name = data.name?.trim().slice(0, 60) || whoIs(clientIp);
          void operatorAuth.login(data.code, name, clientIp).then(result => {
            if (result.ok) {
              operatorConnections.set(ws, { id: result.device.id, name: result.device.name });
              console.log(`Operator login: "${name}" at ${whoIs(clientIp)}`);
              sendOperatorReply(ws, { token: result.token });
              operatorsChanged();
            } else if (result.retryAfterMs !== undefined) {
              appWarn(`Too many operator code attempts from ${whoIs(clientIp)}`);
              const seconds = Math.ceil(result.retryAfterMs / 1000);
              sendOperatorReply(ws, { error: `Too many tries. Wait ${seconds} seconds and try again.` });
            } else {
              appWarn(`Wrong operator code from ${whoIs(clientIp)}`);
              sendOperatorReply(ws, { error: "That code isn't right." });
            }
          });
        }
      } else if (isOperatorCheckAuth(data)) {
        const device = operatorAuth?.validateToken(data.token);
        if (device) {
          operatorConnections.set(ws, { id: device.id, name: device.name });
          sendOperatorState(ws);
          reviewOutsiders();
          for (const admin of adminConnections) sendOperatorDevices(admin);
        } else {
          sendOperatorReply(ws, { tokenRejected: true });
        }
      } else if (isOperatorLogout(data)) {
        const device = operatorConnections.get(ws);
        if (device) {
          console.log(`Operator logout: "${device.name}" at ${whoIs(clientIp)}`);
          operatorAuth?.revokeDevice(device.id);
          operatorsChanged();
        }
      } else if (isOperatorPairStart(data)) {
        if (operatorAuth && !operatorAuth.isRequired()) {
          ws.send(JSON.stringify({ error: 'Set an operator code first' }));
        } else if (operatorAuth) {
          const by = operatorConnections.get(ws)?.name ?? 'Admin';
          const { secret, expiresAt } = operatorAuth.startPairing(by, data.name?.trim().slice(0, 60) || undefined);
          ws.send(JSON.stringify({ type: 'operatorPairing', secret, expiresAt }));
        }
      } else if (isOperatorPairRedeem(data)) {
        const name = data.name?.trim().slice(0, 60) || whoIs(clientIp);
        const paired = operatorAuth?.redeemPairing(data.secret, name);
        if (paired) {
          operatorConnections.set(ws, { id: paired.device.id, name: paired.device.name });
          console.log(`Operator device paired: "${paired.device.name}" at ${whoIs(clientIp)}`);
          sendOperatorReply(ws, { token: paired.token });
          operatorsChanged();
        } else {
          sendOperatorReply(ws, { error: 'That QR code has expired or was already used. Ask for a new one.' });
        }
      } else if (isOperatorSetCode(data)) {
        if (operatorAuth) {
          if (data.code === null) {
            operatorAuth.clearCode();
            operatorsChanged();
          } else if (data.code.length < MIN_CODE_LENGTH) {
            ws.send(JSON.stringify({ error: `The operator code must be at least ${MIN_CODE_LENGTH} characters` }));
          } else {
            void operatorAuth.setCode(data.code).then(operatorsChanged);
          }
        }
        // ── Team logins ─────────────────────────────────────────────
      } else if (isTeamAuthPresent(data)) {
        const device = teamAuth?.validate(data.team, data.token);
        if (device) {
          const teams = teamConnections.get(ws) ?? new Map<number, string>();
          teams.set(data.team, device.id);
          teamConnections.set(ws, teams);
        } else {
          teamConnections.get(ws)?.delete(data.team);
        }
        ws.send(
          JSON.stringify({ type: 'teamAuthResult', team: data.team, loggedIn: !!device } satisfies TeamAuthResult),
        );
      } else if (isTeamAuthAdminGet(data)) {
        sendTeamAuthAdmin(ws);
      } else if (isTeamAuthReset(data)) {
        if (teamAuth?.reset(data.team)) console.log(`Team ${data.team}'s password was reset by ${whoIs(clientIp)}`);
        teamRequests?.clearTeam(data.team);
      } else if (isTeamAuthIssue(data)) {
        void teamAuth?.issuePassword(data.team).then(password => {
          if (password === null) {
            ws.send(JSON.stringify({ error: `${data.team} is a spare robot's number, so it can't have a password` }));
            return;
          }
          console.log(`Team ${data.team} was given a new password by ${whoIs(clientIp)}`);
          teamRequests?.clearTeam(data.team);
          ws.send(JSON.stringify({ type: 'teamAuthIssued', team: data.team, password } satisfies TeamAuthIssued));
        });
      } else if (isTeamAuthDecide(data)) {
        const r = teamRequests?.decide(data.id, data.approve);
        if (r) {
          console.log(
            `Team ${r.team}'s request to let ${r.deviceName} at ${r.address} in was ${data.approve ? 'approved' : 'denied'} by ${whoIs(clientIp)}`,
          );
        }
      } else if (isTeamAuthRevokeDevice(data)) {
        teamAuth?.removeDevice(data.team, data.deviceId);
      } else if (isTeamAuthSetLock(data)) {
        teamAuth?.setLock(data.team, data.lock);
      } else if (isAdminPushSubscribe(data)) {
        adminPush?.store.add(data.subscription, data.label);
        for (const admin of adminConnections) sendTeamAuthAdmin(admin);
      } else if (isAdminPushUnsubscribe(data)) {
        adminPush?.store.remove(data.endpoint);
        for (const admin of adminConnections) sendTeamAuthAdmin(admin);
      } else if (isOperatorRevokeDevice(data)) {
        if (data.id) operatorAuth?.revokeDevice(data.id);
        else operatorAuth?.revokeAllDevices();
        operatorsChanged();

        // ── Setup wizard ────────────────────────────────────────────
        // Open only while no admin passphrase exists — the same
        // trust-on-first-use window as claiming the passphrase itself. Once a
        // field is claimed, setup writes need admin: `radioUrl` decides where
        // station configs (containing every team's plaintext WPA key) get
        // POSTed, so an unauthenticated write is credential exfiltration.
      } else if (isRequestSetupProbe(data)) {
        if (setup) {
          setupWatchers.add(ws);
          void runAndBroadcastProbe();
        }
      } else if (isInstallSystemdService(data)) {
        console.log(`Setup: installing the systemd service (${clientIp})`);
        void installSystemdService().then(result => {
          if (result.ok) console.log('Setup: systemd service installed and enabled');
          else console.warn(`Setup: service install failed: ${result.error}`);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'systemdServiceInstallResult',
                ok: result.ok,
                ...(result.ok ? {} : { error: result.error }),
              } satisfies SystemdServiceInstallResult),
            );
          }
          void runAndBroadcastProbe();
        });
      } else if (isInstallHostTools(data)) {
        // apt's output goes back to the asker as it arrives (last ~8 KB).
        let log = '';
        const send = (status: HostToolsInstallState['status'], error?: string) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(
            JSON.stringify({ type: 'hostToolsInstallState', status, log, error } satisfies HostToolsInstallState),
          );
        };
        console.log(`Setup: installing missing host tools (${clientIp})`);
        send('running');
        void installMissingTools(text => {
          log = (log + text).slice(-8192);
          send('running');
        }).then(result => {
          if (result.ok) {
            console.log(`Setup: installed ${result.installed.join(' ') || 'nothing (all present)'}`);
            send('done');
          } else {
            console.warn(`Setup: tool install failed: ${result.error}`);
            send('failed', result.error);
          }
          void runAndBroadcastProbe();
        });
      } else if (isKioskWatch(data)) {
        if (setup?.kiosk) {
          kioskWatchers.add(ws);
          ws.send(JSON.stringify(setup.kiosk.state()));
          void setup.kiosk.look().catch(tellAsker("pFMS couldn't look at this computer's display outputs"));
        }
      } else if (isKioskTurnOn(data)) {
        console.log(`Kiosk: turning it on (${clientIp})`);
        void setup?.kiosk?.turnOn(data.user, data.browser).catch(tellAsker("The wired display wasn't turned on"));
      } else if (isKioskTurnOff(data)) {
        console.log(`Kiosk: turning it off (${clientIp})`);
        void setup?.kiosk?.turnOff().catch(tellAsker("The wired display wasn't turned off"));
      } else if (isKioskRestart(data)) {
        void setup?.kiosk?.restart().catch(tellAsker("The wired display wasn't started over"));
      } else if (isKioskRename(data)) {
        setup?.kiosk?.rename(data.name);
      } else if (isUpdateSetupSettings(data)) {
        const refused = loginRequirementRefusal(data.settings);
        if (refused) {
          ws.send(JSON.stringify({ error: refused }));
        } else if (setup) {
          // A masked secret coming back means "keep the stored one".
          setup.configStore.updateSettings(
            restoreSetupSecrets(settingsPatchFromWire(data.settings), setup.configStore.get().settings),
          );
          // Settings change what the probe reports, so re-run immediately.
          void runAndBroadcastProbe();
        }
      } else if (isGameUpload(data) || isGameDelete(data) || isGameReload(data)) {
        if (games) {
          const reply = (result: Omit<GameActionResult, 'type'>) => {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'gameActionResult', ...result }));
          };
          const work: Promise<Omit<GameActionResult, 'type'>> = isGameUpload(data)
            ? games.registry
                .saveJson(data.json)
                .then(errors => ({ action: 'upload' as const, ok: !errors, errors: errors ?? undefined }))
            : isGameDelete(data)
              ? games.registry
                  .deleteJson(data.file)
                  .then(error => ({ action: 'delete' as const, ok: !error, errors: error ? [error] : undefined }))
              : games.registry.load().then(() => ({ action: 'reload' as const, ok: true }));
          void work
            .catch(err => ({
              action: isGameUpload(data)
                ? ('upload' as const)
                : isGameDelete(data)
                  ? ('delete' as const)
                  : ('reload' as const),
              ok: false,
              errors: [err instanceof Error ? err.message : String(err)],
            }))
            .then(reply);
        }
      } else if (isMarkSetupStep(data)) {
        if (setup) {
          setup.configStore.markStep(data.step, data.status);
        }
      } else if (isTestRecordingStream(data)) {
        // Probing makes the server open a connection to whatever URL was
        // typed, so it is gated exactly like saving the setting would be.
        if (setup?.matchRecorder) {
          const recorder = setup.matchRecorder;
          void recorder.testStream(data.url).then(result => {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(result));
          });
        }

        // ── Slack Config ────────────────────────────────────────────
      } else if (isSaveSlackConfig(data)) {
        if (slackBridge && adminAuth) {
          slackBridge
            .saveConfig(data.botToken, data.appToken, data.channelId)
            .then(() => {
              ws.send(JSON.stringify({ info: 'Slack configuration saved and connected' }));
            })
            .catch(err => {
              ws.send(JSON.stringify({ error: 'Failed to configure Slack', details: err.message }));
            });
        }
      } else if (isTestSlackConnection(data)) {
        if (slackBridge) {
          slackBridge.testConnection().then(result => {
            ws.send(
              JSON.stringify({
                type: 'slackTestResult',
                ...result,
              }),
            );
          });
        }

        // ── External Access Tokens ─────────────────────────────────────
      } else if (isCreateExternalAccessToken(data)) {
        if (externalAccessStore) {
          const { token, id } = externalAccessStore.createToken(data.label);
          ws.send(JSON.stringify({ type: 'externalAccessTokenCreated', token, id, label: data.label }));
        }
      } else if (isRevokeExternalAccessToken(data)) {
        externalAccessStore?.revokeToken(data.id);
        // ── Audio Device Management ───────────────────────────────────
      } else if (isSaveAudioDeviceConfig(data)) {
        matchAudio?.selectDevice(data.deviceName);
      } else if (isTestAudioDevice(data)) {
        matchAudio?.play('start');
      } else if (isRefreshAudioDevices(data)) {
        if (matchAudio) ws.send(JSON.stringify(matchAudio.getState()));
      } else if (isClearMatchHistory(data)) {
        matchHistoryStore?.clear();

        // ── Practice recording ("record while enabled") ──────────────
      } else if (isSetPracticeRecording(data)) {
        // Station pages are not authenticated (same trust as the rest of the
        // station page); the checkbox is per team number.
        if (setup?.practice) {
          setup.practice.store.setOptIn(data.teamNumber, data.enabled);
          setup.practice.recorder.onOptInChanged();
        }
        // ── Topic subscriptions (the big states, only for pages using them)
      } else if (isSubscribeTopic(data)) {
        topicSubs.subscribe(ws, data.topic, data.teams);
        const state = topicState(data.topic);
        if (state) ws.send(JSON.stringify(payloadFor(data.topic, state, topicSubs.filterOf(ws, data.topic)!)));
      } else if (isUnsubscribeTopic(data)) {
        topicSubs.unsubscribe(ws, data.topic);
      } else if (isRequestRecordingsInventory(data)) {
        // Anyone: /recordings is open for watching (the videos themselves
        // were already served to anyone with the link). Deleting, below,
        // stays admin-only.
        if (setup?.matchRecorder) {
          ws.send(JSON.stringify(recordingsInventory(setup.matchRecorder)));
        }
      } else if (isDeleteRecording(data) || isDeleteRecordingsBefore(data)) {
        if (setup?.matchRecorder) {
          const recorder = setup.matchRecorder;
          const n = isDeleteRecording(data)
            ? recorder.deleteRecording(data.id)
              ? 1
              : 0
            : recorder.deleteRecordingsBefore(data.before);
          ws.send(JSON.stringify({ info: `Deleted ${n} recording${n === 1 ? '' : 's'}` }));
          ws.send(JSON.stringify(recordingsInventory(recorder)));
        }
        // ── Long-term field timelapse ───────────────────────────────
      } else if (isCaptureTimelapseFrame(data)) {
        // Admin only: this can move the shop's lights, and it opens a
        // connection to whatever the actions point at.
        if (setup?.timelapse) {
          void setup.timelapse
            .captureFrame('manual', data.withActions)
            .then(entry =>
              ws.send(
                JSON.stringify(
                  entry.error
                    ? { error: `Timelapse frame failed: ${entry.error}` }
                    : { info: `Captured ${entry.files.length} frame(s)` },
                ),
              ),
            )
            .catch((err: Error) => ws.send(JSON.stringify({ error: `Timelapse frame failed: ${err.message}` })));
        }
      } else if (isRenderTimelapse(data)) {
        if (setup?.timelapse) {
          // Minutes of ffmpeg for a season of frames, so the client hears
          // about it through the state, not this reply.
          void setup.timelapse
            .renderFilm(data)
            .catch((err: Error) => ws.send(JSON.stringify({ error: `Film failed: ${err.message}` })));
          ws.send(JSON.stringify({ info: 'Building the film…' }));
        }
      } else if (isTestTimelapseLights(data)) {
        // Admin only: it spends the saved token against an admin-named host,
        // and hands back what that host knows.
        if (setup?.timelapse) {
          // No token in the message means "use the one already saved" —
          // the page never has it to send back.
          const saved = setup.configStore.get().settings.timelapse?.lights;
          const token = data.token ?? (saved?.mode === 'homeAssistant' ? saved.token : undefined);
          void setup.timelapse
            .probeLights(data.baseUrl, token)
            .then(probe => ws.send(JSON.stringify(probe)))
            .catch((err: Error) =>
              ws.send(
                JSON.stringify({
                  type: 'timelapseLightsProbe',
                  ok: false,
                  error: err.message,
                  lights: [],
                }),
              ),
            );
        }
      } else if (isDeleteTimelapseRender(data)) {
        if (setup?.timelapse) {
          const ok = setup.timelapse.deleteRender(data.file);
          ws.send(JSON.stringify(ok ? { info: `Deleted ${data.file}` } : { error: 'No such film' }));
        }
      } else if (isRequestPracticeDayLink(data)) {
        // The token is answered to this client only, never broadcast.
        if (setup?.practice) {
          const day = practiceDayOf(Date.now());
          // A stand-in robot linked to its team gets that team's link.
          const filedUnder = setup.practice.store.teamOf(data.teamNumber, day);
          // ...but only to a page that may see that team's: logged in as it
          // when it has a password.
          const allowed = filedUnder === data.teamNumber || refusal(ws, 'team', { team: filedUnder }) === null;
          const entry = allowed ? setup.practice.store.findDay(filedUnder, day) : undefined;
          const reply: PracticeDayLink = {
            type: 'practiceDayLink',
            teamNumber: data.teamNumber,
            filedUnder: filedUnder === data.teamNumber ? undefined : filedUnder,
            day,
            token: entry?.token ?? null,
            count: entry ? setup.practice.countItems(filedUnder, day) : 0,
          };
          ws.send(JSON.stringify(reply));
        }
      } else if (isLinkTeam(data)) {
        // Gated in the `team` tier: a device logged in as the real team when
        // it has a password (src/wsAccess.ts teamsOfMessage), or an admin.
        if (teamLinks) {
          const via = adminConnections.has(ws) ? 'staff' : teamAuth?.hasPassword(data.team) ? 'login' : 'open';
          teamLinks.link(data.robotTeam, data.team, via);
          console.log(
            `Linked spare robot ${data.robotTeam} to team ${data.team} for today (${via}, ${whoIs(clientIp)})`,
          );
          const reply: TeamLinkResult = {
            type: 'teamLinkResult',
            robotTeam: data.robotTeam,
            team: data.team,
            ok: true,
          };
          ws.send(JSON.stringify(reply));
        }
      } else if (isUnlinkTeam(data)) {
        // Names the team it's linked to, so that team's login is checked too.
        const store = teamLinks;
        if (store && store.entryFor(data.robotTeam)?.team === data.team) {
          store.unlink(data.robotTeam);
          console.log(`Unlinked spare robot ${data.robotTeam} from team ${data.team} for today (${whoIs(clientIp)})`);
        }
      } else {
        appWarn('Unknown message type from client: ' + JSON.stringify(redactForLog(data)));
      }
    };
  });

  function teamAuthStatusMessage(): TeamAuthStatusMessage {
    const teams = teamAuth?.allStatus() ?? {};
    for (const [team, s] of Object.entries(teams)) s.lock = robotAccess?.isLocked(Number(team)) ?? s.lock;
    return { type: 'teamAuthStatus', teams, loginRequired: robotAccess?.loginRequired() ?? false };
  }

  /** Why the field can't start requiring team logins, or null. */
  function loginRequirementRefusal(settings: SetupSettingsPatch): string | null {
    if (!settings.teamLoginRequired || robotAccess?.loginRequired()) return null;
    if (!adminAuth?.isConfigured()) return 'Set an admin passphrase first. Without one, anyone could undo this.';
    if (!teamLockInfo?.().available) {
      return "This field doesn't manage the team VLANs, so it can't keep laptops off robots.";
    }
    return null;
  }

  function sendTeamAuthAdmin(ws: WebSocket) {
    if (!teamAuth || ws.readyState !== WebSocket.OPEN) return;
    const info = teamLockInfo?.() ?? { idleMs: 0, available: false };
    const robots = [...new Set(StationNameList.flatMap(s => radioManager.getTeamForStation(s) ?? []))];
    const owners = new Set(robots.map(t => robotAccess?.ownerOf(t) ?? t));
    const state: TeamAuthAdminState = {
      type: 'teamAuthAdmin',
      loginRequired: robotAccess?.loginRequired() ?? false,
      passphraseSet: adminAuth?.isConfigured() ?? false,
      needPassword: [...owners].filter(t => !isStandInTeam(t) && !teamAuth.hasPassword(t)),
      unlinkedSpares: [...owners].filter(isStandInTeam),
      teams: Object.entries(teamAuth.allStatus())
        .map(([team, s]) => ({ team: Number(team), lock: s.lock, devices: teamAuth.listDevices(Number(team)) }))
        .sort((a, b) => a.team - b.team),
      hereNow: teamsHereNow(),
      requests: (teamRequests?.pending() ?? []).map(({ id, team, deviceName, address, note, createdAt }) => ({
        id,
        team,
        deviceName,
        address,
        note,
        createdAt,
      })),
      idleMs: info.idleMs,
      lockAvailable: info.available,
      pushDevices: (adminPush?.store.list() ?? []).map(({ endpoint, label, addedAt }) => ({
        endpoint,
        label,
        addedAt,
      })),
      vapidPublicKey: adminPush?.vapidPublicKey() ?? undefined,
      slackConfigured: !!slackBridge?.isConfigured(),
    };
    ws.send(JSON.stringify(state));
  }

  /** Teams with a password that are at the field: asking for a login,
   *  asked about lately, or on a station. Newest activity first. */
  function teamsHereNow(): number[] {
    if (!teamAuth) return [];
    const teams = [
      ...(teamRequests?.pending() ?? []).map(r => r.team),
      ...(teamRequests?.recentTeams() ?? []),
      ...StationNameList.flatMap(s => radioManager.getTeamForStation(s) ?? []),
    ];
    return [...new Set(teams)].filter(t => teamAuth.hasPassword(t));
  }

  robotAccess?.onChange(() => {
    broadcast(teamAuthStatusMessage());
    broadcastRouteState();
    for (const ws of adminConnections) sendTeamAuthAdmin(ws);
  });
  teamRequests?.onChange(() => {
    for (const ws of adminConnections) sendTeamAuthAdmin(ws);
  });

  server.listen(port, () => {
    console.log(`HTTP + WebSocket server running on port ${port}`);
  });

  return {
    server,
    wss,
    broadcast,
    broadcastRouteState,
    publicConnections,
    onFieldClient: listener => fieldClientListeners.push(listener),
  };
}

/** How often the address laptops use is tried, the way a laptop would. */
const LAN_CHECK_MS = 5 * 60_000;

async function checkLanUrl(siteHealth: SiteHealthChecker): Promise<void> {
  const { ok, lan } = await siteHealth.check();
  problems.set(
    'lan-url',
    ok || !lan
      ? null
      : {
          severity: 'warning',
          // Two looks in a row: a proxy restarting isn't worth a mention.
          after: LAN_CHECK_MS + 60_000,
          title: "Some devices can't open pFMS at its usual address",
          detail: `LAN_URL is ${lan.url}. What a device gets there: ${lan.summary}.`,
          ...howToChange('LAN_URL'),
          steps: [
            'Look up every address the name has in DNS, IPv4 and IPv6. Each one has to lead devices on the field network to pFMS: remove any that leads around the reverse proxy.',
            `Is the name itself wrong? ${howToChange('LAN_URL').steps?.join(' ')}`,
          ],
        },
  );
}
