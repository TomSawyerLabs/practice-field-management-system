// MUST come first: exits with a readable message on an unsupported platform
// before networkManager tries to build a network backend at module load.
import './platformGuard.js';
import { installDryRunFetchGuard, skippedInDryRun } from './dryRun.js';
import RadioManager from './radioManager.js';
import { runSyslogServer } from './runSyslogServer.js';
import { setupWebSocket } from './websocketServer.js';
import { runFMS, UdpSendPort, type FmsEvents, type FmsServer } from './fmsServer.js';
import { EventEmitter } from 'node:events';
import dgram from 'node:dgram';
import { startConfigurationScheduler } from './scheduler.js';
import { stationsCutAtStart, StopStore } from './stopStore.js';
import { bringUpTrunk, tearDownTrunk } from './trunkInterface.js';
import CIDRMatcher from 'cidr-matcher';
import {
  hostTeamsInEffect,
  idleReleaseMinutes,
  isRobotOfTeams,
  queueInUse,
  teamOfSsid,
  teamSubnet,
  toCidr,
} from './utils.js';
import { DriveSessions, type BlockRule, type DnatRule } from './driveSessions.js';
import { MatchEngine, stopCut } from './matchEngine.js';
import {
  stopAllDHCP,
  vlanMap,
  bridgeName,
  setStopCut,
  failedStationNetworks,
  duplicateDsBlock,
  migrateAllBridgeNat,
  networkBackend,
  flushManagedNetworkState,
  teamsOnBridges,
} from './networkManager.js';
import { RobotAccess } from './robotAccess.js';
import { TeamAuth } from './teamAuth.js';
import { TeamLock } from './teamLock.js';
import { createLockPortal, createTeamAuthHandler } from './teamAuthApi.js';
import { AdminPushStore } from './adminPushStore.js';
import { alertAccessRequest } from './teamPasswordAlert.js';
import { TeamAccessRequests } from './teamAccessRequests.js';
import { ipv4OfNeighbor } from './neighborAlias.js';
import { isOnSite } from './onLink.js';
import {
  onConfigChange as onRouteConfigChange,
  cleanupAllPreferences,
  syncPreferencesWithKernel,
  setRoutePreference,
  clearRoutePreference,
  getPreference,
} from './routePreferenceManager.js';
import { buildNetworkStats } from './networkStats.js';
import { setBroadcast, appInfo, appWarn, appError, tellAsker } from './appLogger.js';
import { TelemetryManager } from './telemetryManager.js';
import { createTelemetryCoalescer } from './telemetryThrottle.js';
import { Kiosk } from './kiosk.js';
import { thisComputer } from './kioskHost.js';
import { MatchAudio } from './matchAudio.js';
import { SubnetScanner } from './subnetScanner.js';
import { CameraRelay } from './cameraRelay.js';
import { handleCameraRequest, type CameraVerdict } from './cameraRelayApi.js';
import { handleMdnsLookupsRequest } from './mdnsLookupApi.js';
import { openInterfaceTcp } from './mdnsSocket.js';
import { RobotNtReader } from './robotNt.js';
import { MainDisplayCameraControl } from './mainDisplayCamera.js';
import { handleRobotNtRequest, type RobotNtTarget } from './robotNtApi.js';
import { MdnsLookupLog } from './mdnsLookupLog.js';
import { MdnsReflector } from './mdnsReflector.js';
import { TeamChecker, setControllerPolicyResolver, controllerBlockReason, qosEnabledFrom } from './teamChecker.js';
import { RobotTestMonitor } from './robotTestMonitor.js';
import { RobotLinkWatch } from './robotLinkWatch.js';
import { describeDropout, RobotDropoutTracker } from './robotDropouts.js';
import { RobotEStopWatch } from './robotEStopWatch.js';
import { RawPacketLog } from './rawPacketLog.js';
import { RobotPacketCapture } from './robotPacketCapture.js';
import { FirmwareStore } from './firmwareStore.js';
import { handleFirmwareRequest } from './firmwareApi.js';
import { createStaffHttpCheck } from './staffHttp.js';
import { dsClientMatch } from './wsAccess.js';
import { handleTeamAvatarRequest } from './teamAvatarApi.js';
import { ScoringEngine } from './scoringEngine.js';
import { GameRegistry } from './game/registry.js';
import { wireGameLayer } from './game/wire.js';
import { handleScoringRequest } from './scoringApi.js';
import { handleMatchReviewRequest } from './matchReviewApi.js';
import { SavedTeamStore } from './savedTeamStore.js';
import { AutoConnectBatch } from './autoConnectBatch.js';
import { RobotWifiActivityLog } from './robotWifiActivity.js';
import {
  RobotWifiScanner,
  listWirelessInterfaces,
  type ConnectAttempt,
  type KeyFound,
  type SavedRobot,
} from './robotWifiScan.js';
import { SixGhzWatch, type FieldRadio } from './sixGhzWatch.js';
import { WifiCardPool } from './wifiCard.js';
import { WifiCards } from './wifiCards.js';
import { ApiKeyStore } from './apiKeyStore.js';
import { badSetting, checkSwitchSettings, freeThePort, howToChange, numberSetting } from './configProblems.js';
import { StopCuts } from './stopCuts.js';
import { problems } from './problems.js';
import { PortBridgeManager, parseFieldPorts } from './portBridgeManager.js';
import { StationTestManager } from './stationTestManager.js';
import { SupportStore } from './supportStore.js';
import { SlackBridge } from './slackBridge.js';
import { announceDeploy } from './deployAnnouncer.js';
import { AdminAuth } from './adminAuth.js';
import { OperatorAuth } from './operatorAuth.js';
import { handleExternalAccessAuth } from './externalAccessAuth.js';
import { ON_SITE_IPV6_PREFIX, OnLinkChecker } from './onLink.js';
import { ExternalAccessStore } from './externalAccessStore.js';
import { MatchHistoryStore } from './matchHistoryStore.js';
import { MatchQueue } from './matchQueue.js';
import { setupNextMatch, type SetupMode, type StageOutcome } from './matchSetup.js';
import { TeamPrefsStore } from './teamPrefsStore.js';
import { PushService } from './pushService.js';
import { QueueNudger } from './queueNudger.js';
import { handleManifestRequest } from './manifestApi.js';
import { describeSpaceChange, MatchRecorder } from './matchRecorder.js';
import { handleRecordingsRequest } from './recordingsApi.js';
import { handlePublicMatchRequest } from './publicMatchApi.js';
import { SessionMetadataCollector } from './sessionMetadata.js';
import { PracticeStore, practiceDayOf } from './practiceStore.js';
import { TeamLinkStore, autoLinkTarget } from './teamLinkStore.js';
import { PracticeRecorder } from './practiceRecorder.js';
import { FieldTimelapse } from './fieldTimelapse.js';
import { FieldActivityLog } from './fieldActivityLog.js';
import { captureSnapshot, SlackSnapshots } from './slackSnapshots.js';
import { handleTimelapseRequest } from './timelapseApi.js';
import { createDiagReportHandler } from './diagReportApi.js';
import { findAssetDir } from './staticServer.js';
import { getRealClientIp, normalizeIp } from './utils.js';
import { PracticeNotifier } from './practiceNotifier.js';
import { countPracticeDayItems, handlePracticeRequest, type PracticeApiDeps } from './practiceApi.js';
import { UsageTracker } from './usageTracker.js';
import { HostnameResolver } from './hostnameResolver.js';
import {
  StationName,
  StationNameList,
  StationNameRegex,
  TeamCheckResults,
  DriveSessionState,
  RecordingStreamConfig,
  isRecordingStreamConfig,
  RobotController,
  RobotWifiScanState,
  RadioUpdate,
  SixGhzWatchState,
  SelfUpdateStatus,
  WifiCardsState,
  FIELD_CONTROL_ADDRESS,
  isStandInTeam,
  robotLabel,
  type TelemetryUpdate,
  type RadioHoldReason,
  type SetupProbeState,
} from './types.js';
import type { IncomingMessage, ServerResponse } from 'http';
import { maybeRunCli } from './cli.js';
import { SetupConfigStore } from './setupConfigStore.js';
import { scoringRequiresKey } from './httpApiUtils.js';
import { setVideoProxyTargetResolver } from './videoProxy.js';
import { runSetupProbe } from './setupProbe.js';
import { problemsFromProbe } from './setupProblems.js';
import { allMissingTools } from './hostTools.js';
import { isDryRun } from './dryRun.js';
import { StationChecksTracker } from './stationChecks.js';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { KEEP_NETWORK_FLAG, isSupervised, restartSelf } from './restart.js';
import { UpdateManager } from './updateManager.js';
import { join } from 'node:path';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';

const execFile = promisify(execFileCb);

// CLI commands (--clear-config, --help, --version) run instead of starting the field.
// Detected synchronously here so module-level side effects below (notably
// consuming the keep-network flag) don't fire for a command that never starts
// the field. The command itself runs at the top of main().
const CliArgs = process.argv.slice(2);
const CliMode = CliArgs.some(arg => ['--clear-config', '--help', '-h', '--version'].includes(arg));

const IPTABLES_COMMENT_PREFIX = process.env.IPTABLES_COMMENT_PREFIX || 'pfms-';

// When true, skip flushing iptables/ip rules on startup and restore preferences from the kernel.
// Set automatically by a graceful reload (systemctl reload writes /run/pfms-keep-network before
// sending SIGHUP). Can also be forced via KEEP_NETWORK=true env var for manual overrides.
const keepNetworkFlagExists = !CliMode && existsSync(KEEP_NETWORK_FLAG);
if (keepNetworkFlagExists) rmSync(KEEP_NETWORK_FLAG, { force: true });
const KeepNetwork = keepNetworkFlagExists || process.env.KEEP_NETWORK === 'true';

// DRY_RUN changes nothing outside this machine — see src/dryRun.ts.
installDryRunFetchGuard();

// Configuration
// Settings saved in the setup wizard win over the environment; env stays the
// seed for a fresh install. Loaded here, at module scope, because these are
// read once at startup — which is also why changing them in the UI only takes
// effect on the next restart.
const setupConfigStore = new SetupConfigStore();

/** `name=url,name=url` → recording stream list (all enabled). Bad entries are
 *  shown and skipped rather than taking the whole list down. */
function parseRecordingStreamsEnv(raw: string | undefined): RecordingStreamConfig[] {
  if (!raw?.trim()) return [];
  const streams: RecordingStreamConfig[] = [];
  const bad: string[] = [];
  for (const entry of raw.split(',')) {
    const eq = entry.indexOf('=');
    const name = eq > 0 ? entry.slice(0, eq).trim() : '';
    const url = eq > 0 ? entry.slice(eq + 1).trim() : entry.trim();
    const candidate = { name: name || `stream-${streams.length + 1}`, url, enabled: true };
    if (isRecordingStreamConfig(candidate)) streams.push(candidate);
    else bad.push(entry.trim());
  }
  // Streams saved on the admin page replace these, so then it doesn't matter.
  if (bad.length > 0 && !setupConfigStore.get().settings.recordingStreams) {
    badSetting(
      'MATCH_RECORDING_STREAMS',
      raw,
      `but this part isn't name=rtsp://host/path: ${bad.join(', ')}.`,
      'That camera is not recorded.',
    );
  }
  return streams;
}

// resolveSetting() is the single precedence rule (saved value, then env), so
// it's also what the tests exercise — see scripts/test-setup-config.ts.
/** Where the radio's API is — the wizard's value, else RADIO_URL. Read
 *  live: a change saved in the wizard is applied at once (see below). */
const radioUrl = () => setupConfigStore.resolveSetting('radioUrl', 'RADIO_URL').value ?? 'http://10.0.100.2';
/** The trunk interface ('eno1') the wizard chose, else VLAN_INTERFACE, else
 *  none. Read live: a change rebuilds the field network (applyTrunkSetting). */
const trunkSetting = () => setupConfigStore.resolveSetting('vlanInterface', 'VLAN_INTERFACE').value || undefined;
/** Where field control lives when it isn't the trunk's native VLAN — the
 *  wizard's value, else FIELD_CONTROL_INTERFACE. Unset: the trunk itself. */
const fieldControlSetting = () =>
  setupConfigStore.resolveSetting('fieldControlInterface', 'FIELD_CONTROL_INTERFACE').value || undefined;
// Experimental: stations whose DS gets the TCP station-assignment reply even
// outside a match ("slot1,slot2" or "all") — for testing whether a TCP-only
// reply locks the DS out of local enable before defaulting it on for everyone.
const FmsTcpReplyStations = process.env.FMS_TCP_REPLY_STATIONS ?? '';
const StartSyslog = process.env.SYSLOG_ENDPOINT === 'true';
const StartMdnsReflector = process.env.MDNS_REFLECTOR === 'true';
const TestInterface = process.env.TEST_INTERFACE;
const VlanHostOctet = numberSetting('VLAN_HOST_OCTET', { min: 220, max: 254, fallback: '254' }) ?? 254;
const WebSocketPort = numberSetting('WEBSOCKET_PORT', { min: 1, max: 65535, fallback: 'port 3000' }) ?? 3000;

// Physical port bridging configuration
const FieldPorts = parseFieldPorts(process.env.FIELD_PORTS, bad =>
  badSetting(
    'FIELD_PORTS',
    process.env.FIELD_PORTS!,
    `but this part isn't a VLAN number and a name, like 201:Port A: ${bad.join(', ')}.`,
    "That wall port doesn't work.",
  ),
);
checkSwitchSettings();

// Trusted proxy configuration. A proxy on this host is always believed: without
// that, everyone behind it would look like loopback, and so like they're on site.
const trustedProxyMatcher = new CIDRMatcher(
  (process.env.TRUSTED_PROXIES || '127.0.0.1/8,::1/128')
    .split(/[,\s]+/g)
    .filter(s => s)
    .map(toCidr),
);

// Devices on this host's own networks get the internal UI without a cookie,
// whichever address family they arrive on — see src/onLink.ts.
const onLinkChecker = new OnLinkChecker();

// Scheduled configuration clearing
const RadioClearSchedule = process.env.RADIO_CLEAR_SCHEDULE;
const RadioClearTimezone = process.env.RADIO_CLEAR_TIMEZONE;

(async () => {
  if (CliMode) {
    process.exit((await maybeRunCli(CliArgs)) ?? 0);
  }

  // The trunk interface pFMS runs the field network on, once it is up. A
  // change in the setup wizard rebuilds it in place (applyTrunkSetting).
  let vlanInterface: string | undefined;
  /** Why the chosen trunk isn't up — shown by the setup wizard. */
  let trunkProblem: string | null = null;
  /** Run after the trunk is rebuilt: everything pFMS had in the kernel was
   *  flushed, so whoever owns rules puts them back. */
  const afterTrunkRebuild: (() => void)[] = [];
  /** The field-control interface the running trunk was built with. */
  let fieldControlInterface: string | undefined;
  const startupTrunk = trunkSetting();
  const startupFieldControl = fieldControlSetting();
  // Stops left by the last run, read first: bringing up the trunk needs to know
  // which cuts to keep, and nothing may run in between with a robot unstopped.
  const stopStore = new StopStore();
  const savedStops = stopStore.load();
  const startupCuts = stationsCutAtStart(savedStops);
  if (startupTrunk) {
    const result = await bringUpTrunk(startupTrunk, {
      keepNetwork: KeepNetwork,
      fieldControl: startupFieldControl,
      stopped: startupCuts,
    });
    fieldControlInterface = startupFieldControl;
    if (result.ok) vlanInterface = startupTrunk;
    else {
      trunkProblem = result.reason;
      appError(`Field network not started on ${startupTrunk}: ${result.reason}`);
    }
  }

  // Initialize port bridge manager (physical Ethernet port → station bridge mapping)
  let portBridgeManager: PortBridgeManager | undefined;
  if (FieldPorts.length > 0) {
    portBridgeManager = new PortBridgeManager(networkBackend(), vlanInterface, FieldPorts);

    if (!vlanInterface) {
      // Nothing to restore or clean until a trunk is set up.
    } else if (KeepNetwork) {
      // Graceful restart — try to restore port bridge state from kernel
      await portBridgeManager.restoreFromKernel();
    } else {
      // Full restart — clean up stale port VLAN interfaces
      await portBridgeManager.cleanupPortInterfaces();
    }

    console.log(`Port bridging enabled: ${FieldPorts.length} port(s) configured`);
  }

  // Initialize radio manager — firmware mode will be set when the radio connects
  const radioManager = new RadioManager(radioUrl(), vlanInterface);
  // Nothing can be known about robots yet: no commit until telemetry, below,
  // takes over this answer and the 5 s retry picks the commit up.
  radioManager.setShouldDefer(() => true);
  // The wizard's radio URL takes effect the moment it's saved.
  setupConfigStore.addListener(() => radioManager.setApiBaseUrl(radioUrl()));

  // Before anything can ask for a route. A graceful restart keeps the rules of
  // the teams still on the field; after a full one, none of them should be
  // here, and any that are were left by a crash.
  if (startupTrunk) {
    await syncPreferencesWithKernel(KeepNetwork ? s => radioManager.getTeamForStation(s) : () => null).catch(err =>
      appWarn(`Could not read the per-laptop ip rules: ${(err as Error).message}`),
    );
  }

  // Stations whose network couldn't be set up. Listeners run after every pass.
  radioManager.addNetworkReadyListener(() => {
    const failed = [...failedStationNetworks()];
    const who = failed.map(([s]) => radioManager.getTeamForStation(s) ?? s).join(', ');
    problems.set(
      'station-networks',
      failed.length === 0
        ? null
        : {
            severity: 'critical',
            title: `The network didn't come up for ${who}`,
            detail: `That robot can't be reached. ${failed.map(([s, err]) => `${s}: ${err}`).join('; ')}`,
            steps: ['Try again. If it keeps failing, restart pFMS.'],
            actions: [{ kind: 'restart' }],
            resolve: {
              label: 'Try again',
              run: async () => {
                if (matchEngine.isMatchActive()) throw new Error('Wait until the match is over');
                await radioManager.commitConfiguration();
              },
            },
          },
    );
  });

  // Connect to the radio in the background — don't block startup.
  // After a full restart (iptables were flushed), re-apply the restored activeConfig
  // once firmware mode is known, so configureNetwork knows whether to start dnsmasq.
  // A graceful reload keeps the network: recoverLostCommit, below, checks it.
  (async () => {
    // Whichever radio answers first — the URL may be corrected in the setup
    // wizard while we wait. RadioManager detects the firmware mode itself.
    await radioManager.whenConnected();

    if (!KeepNetwork && vlanInterface && Object.keys(radioManager.getTeamMappings()).length > 0) {
      await radioManager.commitConfiguration();
    }
  })().catch(err => {
    console.error('Background radio connection failed:', err);
  });

  // Initialize match engine (for admin page match simulation & e-stop)
  const matchEngine = new MatchEngine(
    s => radioManager.getTeamForStation(s),
    s => radioManager.getProjectedTeamForStation(s),
    s => radioManager.getRobotForStation(s),
    s => radioManager.getProjectedRobotForStation(s),
  );
  // A joined robot whose Wi-Fi request changes during setup leaves the match.
  // Held requests only announce themselves through the pending-commit state,
  // so listen to both.
  radioManager.addConfigChangeListener(() => matchEngine.reconcileJoinedTeams());
  radioManager.addPendingCommitListener(() => matchEngine.reconcileJoinedTeams());

  // Which control system answered on each station, learned from the team
  // checks. Only a positive identification can block a robot, so a dropped
  // detection never strands a legitimate one.
  const stationController = new Map<StationName, RobotController | null>();

  /** Why this station's robot may not be enabled, per the field policy. */
  function policyBlockReason(station: StationName): string | null {
    return controllerBlockReason(
      stationController.get(station) ?? null,
      setupConfigStore.get().settings.controllerPolicy,
    );
  }

  // Every enable in the match engine goes through this gate.
  matchEngine.setEnableBlocked(policyBlockReason);

  /** Staff set the admin "Freeplay outside matches" switch to Held
   *  (setting `outOfMatchControl: false`). Read live so a flip takes effect
   *  without a restart. Default Allowed. */
  function outOfMatchControlOff(): boolean {
    return setupConfigStore.get().settings.outOfMatchControl === false;
  }

  /** Why the field holds this station's robot disabled OUTSIDE a match, or
   *  null. A policy block (which also applies in a match) wins; then an
   *  e-stop (staff clear it); then the admin switch. Callers only ask about
   *  stations that aren't joined. */
  function outOfMatchHoldReason(station: StationName): string | null {
    return (
      policyBlockReason(station) ??
      (matchEngine.isFieldEStopped()
        ? 'Field E-Stop: every robot is stopped. Field staff clear it.'
        : matchEngine.isEStopped(station)
          ? 'E-stopped. Field staff clear the e-stop.'
          : null) ??
      (outOfMatchControlOff() ? 'Field staff have turned off freeplay outside matches.' : null)
    );
  }
  matchEngine.setOutOfMatchHold(outOfMatchHoldReason);

  // A team Stop, network layer: while a station is stopped from its team's
  // page out of a match, the field server drops its Driver Station's control packets
  // to the robot, so the robot stops within ~100 ms. That DS isn't under field
  // control, so nothing else would stop it (ISSUES.md: replacing this with
  // field control). The cut lasts until the team lets the robot drive again.
  // An e-stop out of a match cuts only until its DS has stopped, which the hold
  // loop's field control takes over from (MatchEngine.reviewStopWaits). Applied
  // in order per station.
  // Starts with the cuts bringUpTrunk kept, so one no longer wanted is lifted.
  const stopCuts = new StopCuts(
    {
      setCut: setStopCut,
      available: () => !!vlanInterface && !process.env.DRY_RUN,
      robotOn: s => String(radioManager.getTeamForStation(s) ?? s),
    },
    startupCuts,
  );
  matchEngine.addStateListener(state => stopCuts.update(s => stopCut(state.stationStates[s])));
  // A trunk rebuild flushed the cuts; a station still stopped needs its back.
  afterTrunkRebuild.push(() => stopCuts.flushed());

  // Before the FMS server exists: a Driver Station reconnecting after the
  // restart has to find its station already held.
  matchEngine.trackStops(savedStops, stops => stopStore.save(stops));

  // How long each team has been on the field, for the admin team list.
  matchEngine.setConnectedAtResolver(s => radioManager.getConnectedAtForStation(s));

  // Teams' Wi-Fi requests wait — parked on the pending list, not applied —
  // while a match is running, while one is set up or just over (unless the
  // match page's hold switch is off), while an admin holds them from the
  // admin page, or while other changes are already waiting. Waiting changes
  // only reach the radio when staff press "Apply now" on the match or admin
  // page. Read live.
  radioManager.setShouldHold(() => {
    const settings = setupConfigStore.get().settings;
    // A running match always holds: applying rewrites which team a station
    // holds, under a match that is using it.
    if (matchEngine.isMatchActive()) return 'match';
    if (matchEngine.getState().phase !== 'idle' && settings.holdRadioChangesForMatch !== false) return 'match';
    if (settings.holdRadioChanges) return 'admin';
    return null;
  });
  // A set-up match was cancelled (by staff, a team page clearing an empty
  // one, or its own 10-minute clock): the joins it was holding go through.
  // Releases still wait for staff, and the admin hold still holds everything.
  matchEngine.setSetupCancelledHook(() => {
    if (setupConfigStore.get().settings.holdRadioChanges) return;
    radioManager.applyPendingJoins().catch(err => {
      console.error('Error applying Wi-Fi joins after a set-up match was cancelled:', err);
    });
  });
  matchEngine.addStateListener(() => radioManager.retryHeldChanges());
  setupConfigStore.addListener(() => radioManager.retryHeldChanges());

  // When a match ends, every robot on the field is queued to leave unless it
  // plays on: joining the next match, or pressing Keep / Enable Wi-Fi,
  // withdraws its release. Nothing leaves until staff apply. The host team's
  // robots aren't queued, unless the match queue is in use (a scrimmage).
  const isHostRobot = (ssid: string) =>
    isRobotOfTeams(ssid, hostTeamsInEffect(setupConfigStore.get().settings, matchQueue.getState()));
  let phaseBeforeRelease = matchEngine.getState().phase;
  matchEngine.addStateListener(state => {
    const previous = phaseBeforeRelease;
    phaseBeforeRelease = state.phase;
    if (state.phase !== 'postMatch' || previous === 'postMatch') return;
    if (setupConfigStore.get().settings.releaseAfterMatch === false) return;
    radioManager.stageReleaseAll('postMatch', isHostRobot);
  });
  // A team in line at a full field gets the slot of a robot that has been off
  // the Wi-Fi past the admin's limit. Never during a match (set up, running
  // or just over: staff are at the match page), and never a host robot.
  radioManager.setIdleReleasePolicy(() => {
    if (matchEngine.getState().phase !== 'idle') return null;
    const minutes = idleReleaseMinutes(setupConfigStore.get().settings);
    return minutes > 0 ? { minutes, exempt: isHostRobot } : null;
  });
  matchEngine.setStationJoinHook(station => {
    const ssid = radioManager.getStationConfig(station)?.ssid;
    if (ssid) radioManager.keepRobot(ssid);
  });

  // Initialize match audio (plays FRC field sounds on phase transitions)
  const matchAudio = new MatchAudio();
  await matchAudio.init();
  matchAudio.attachToEngine(matchEngine);

  // The scoreboard on a display plugged into this computer. It runs in a
  // service of its own; this only installs it and looks after it.
  const kiosk = new Kiosk({
    host: thisComputer(),
    problems,
    port: WebSocketPort,
    speaker: () => matchAudio.getState().selectedDeviceName,
    matchRunning: () => matchEngine.isMatchActive(),
  });
  kiosk.start();

  // Initialize saved team store (server-side WiFi credential persistence)
  const savedTeamStore = new SavedTeamStore();

  // pFMS's wireless cards: one wpa_supplicant and one scan loop per card,
  // shared by the jobs below that pick it — the robot Wi-Fi scan and the
  // 6 GHz watch can run on one tri-band card or on two. Every card gets the
  // Wi-Fi country (6 GHz needs one; the kernel keeps one for the host).
  const wifiCountry = () => setupConfigStore.resolveSetting('wifiCountry', 'WIFI_COUNTRY').value || 'US';
  const wifiCardPool = new WifiCardPool(wifiCountry());
  setupConfigStore.addListener(() => wifiCardPool.setCountry(wifiCountry()));
  // Robot Wi-Fi scan: listen on a spare wireless card for robots' networks
  // (FRC-<team>[-suffix], on 2.4 GHz and 5/6 GHz where the card has them) and
  // check saved passphrases against them. Off unless an admin picks the
  // interface; switching it restarts the scan.
  let robotWifi: RobotWifiScanner | null = null;
  let broadcastRobotWifi: (state: RobotWifiScanState) => void = () => {};
  // The 6 GHz watch (below), declared here because the card list asks after it.
  let sixGhzWatch: SixGhzWatch | null = null;
  // Every wireless card on the host, for the admin page: what each is doing
  // (pFMS's jobs, the host, nothing), its bands, and staff test joins on the
  // ones pFMS may use. Test joins only associate — no address, no routes.
  let broadcastWifiCards: (state: WifiCardsState) => void = () => {};
  const wifiCards = new WifiCards({
    onChange: state => broadcastWifiCards(state),
    pfmsCards: () =>
      wifiCardPool.inUse().map(card => ({
        iface: card.iface,
        status: card.status,
        ...(card.error && { error: card.error }),
        jobs: [
          ...(robotWifi?.iface === card.iface ? (['robotScan'] as const) : []),
          ...(sixGhzWatch?.iface === card.iface ? (['sixGhzWatch'] as const) : []),
        ],
        testJoin: (r, o) => card.testJoin(r, o),
      })),
    matchRunning: () => matchEngine.isMatchActive(),
  });
  // Cards come and go (USB), and the host can take one over at any time.
  setInterval(() => wifiCards.refresh(), 10_000);
  // Robots that connected by themselves share one field reconfiguration
  // (src/autoConnectBatch.ts); the scoreboard counts it down.
  // What the scan and auto-connect did, for the CSA page.
  const robotWifiActivity = new RobotWifiActivityLog();
  const HOLD_WORDS: Record<RadioHoldReason, string> = {
    match: 'Wi-Fi changes are held during a match',
    admin: 'the field admin is holding Wi-Fi changes',
    pending: 'other changes are waiting for Apply now',
    full: 'the field is full',
  };
  const autoConnectBatch = new AutoConnectBatch({
    stillChecking: () => robotWifi?.arrivalChecks() ?? [],
    apply: robots => {
      const names = robots.map(r => r.ssid);
      appInfo(`Connecting ${names.join(', ')} to the field together`);
      radioManager
        .enableTogether(robots.map(r => ({ ssid: r.ssid, wpaKey: r.wpaKey, internetAccess: r.internetAccess })))
        .then(hold => {
          const together = names.length > 1 ? `, together with ${names.length - 1} other robot(s)` : '';
          for (const name of names)
            robotWifiActivity.add(
              name,
              hold
                ? `Waiting to go on the field: ${HOLD_WORDS[hold]}`
                : radioManager.deferredCommit
                  ? `Field Wi-Fi reconfigures for it once robots are disabled${together}`
                  : `Field Wi-Fi reconfiguring to add it${together}`,
              hold ? 'bad' : 'good',
            );
        })
        .catch(err => {
          appError(`Error connecting robots to the field: ${err.message}`);
          for (const name of names) robotWifiActivity.add(name, `Couldn't add it to the field: ${err.message}`, 'bad');
        })
        .finally(() => showRobotWifi());
    },
    onChange: () => showRobotWifi(),
  });
  const robotWifiState = (): RobotWifiScanState => ({
    ...(robotWifi?.getState() ?? { type: 'robotWifiScan', status: 'off', interfaces: [], broadcasts: [], stalls: [] }),
    interfaces: listWirelessInterfaces(),
    ...(autoConnectBatch.upcoming() && { upcoming: autoConnectBatch.upcoming() }),
    activity: robotWifiActivity.list(),
  });
  // The card faults, for the people who can pick another card. Same ids as
  // the CSA page gives them (frontend/src/utils/robotWifi.ts, sixGhzWatch.ts).
  const showCardFault = (
    id: string,
    title: string,
    breaks: string,
    why: string | undefined,
    section: 'Robot Wi-Fi scan' | '6 GHz watch',
    fix = 'Set Wireless card to Off, then pick the card again. That restarts it.',
  ) =>
    problems.set(
      id,
      why === undefined
        ? null
        : {
            severity: 'warning',
            after: 60_000,
            title,
            detail: `${breaks} ${why}`,
            steps: [
              `On the admin page, under Wi-Fi, find ${section}.`,
              fix,
              'Not using it anymore? Leave it set to Off.',
            ],
            actions: [{ kind: 'open', href: '/admin#wifi', label: 'Open Wi-Fi settings' }],
          },
    );
  const showRobotWifi = () => {
    const state = robotWifiState();
    broadcastRobotWifi(state);
    showCardFault(
      'robotWifi-scan-error',
      'The robot Wi-Fi scan has stopped',
      "pFMS can't spot a robot with the wrong network name or passphrase.",
      state.status === 'error' ? (state.error ?? 'It gave no reason.') : state.problem,
      'Robot Wi-Fi scan',
    );
  };
  // What the field is trying to connect, for spotting a robot that is taking
  // too long to join: every configured station, whether its robot is linked,
  // and since when it has been trying. Nothing while the radio isn't ACTIVE —
  // it can't link anyone then, so that wait doesn't count.
  let radioActiveSince: number | null = null;
  let linkedNow: Partial<Record<StationName, boolean>> = {};
  radioManager.addStatusListener(entry => {
    const update = entry.radioUpdate;
    if (update?.status !== 'ACTIVE') {
      radioActiveSince = null;
      return;
    }
    radioActiveSince ??= Date.now();
    linkedNow = Object.fromEntries(StationNameList.map(s => [s, update.stationStatuses[s]?.isLinked ?? false]));
  });
  const connectAttempts = (): ConnectAttempt[] => {
    if (radioActiveSince === null) return [];
    const lastLinked = radioManager.getLastLinkedTimestamps();
    return StationNameList.flatMap(station => {
      const config = radioManager.getStationConfig(station);
      if (!config?.ssid) return [];
      const since = Math.max(
        radioManager.getConnectedAtForStation(station) ?? 0,
        radioActiveSince ?? 0,
        lastLinked[station] ?? 0,
      );
      return [{ station, ssid: config.ssid, wpaKey: config.wpaKey, since, linked: linkedNow[station] ?? false }];
    });
  };
  // Robot auto-connect (plans/robot-auto-connect.md): a saved robot heard on
  // its own network, its passphrase checked on it, goes on the field by
  // itself — once per arrival, never during a match, unless the team turned
  // it off for that robot. A robot "placed" is on the field or waiting to go on.
  const robotPlaced = (ssid: string) =>
    autoConnectBatch.has(ssid) ||
    StationNameList.some(s => radioManager.getStationConfig(s)?.ssid === ssid) ||
    radioManager.getPendingChanges().some(c => c.kind === 'enable' && c.ssid === ssid);
  const enableHeardRobot = (robot: SavedRobot, why: 'arrived' | 'asked') => {
    appInfo(
      why === 'arrived'
        ? `${robot.ssid} is on and its passphrase checks out — connecting it to the field`
        : `${robot.ssid}: passphrase checked on the robot — connecting it to the field as the team asked`,
    );
    autoConnectBatch.add(robot);
  };
  // A passphrase that opens a team's robot, found among the team's others:
  // save it on the robot (every passphrase stays in the team's history). A name the
  // team never saved becomes a new robot, connecting by itself unless the
  // team turned that off. A stalled robot on the field is switched to it.
  const saveFoundKey = (f: KeyFound) => {
    const from = f.savedSsid ? savedTeamStore.getTeam(f.savedSsid) : undefined;
    const existing = savedTeamStore.getTeam(f.robotSsid);
    const team = teamOfSsid(f.robotSsid);
    const autoConnect = existing
      ? undefined
      : from
        ? from.autoConnect !== false
        : !(team !== null && savedTeamStore.robotsOfTeam(team).some(r => r.autoConnect === false));
    appInfo(
      existing
        ? `${f.robotSsid}: its saved passphrase was wrong; found the right one among the team's others and saved it`
        : `${f.robotSsid}: heard it, and one of the team's passphrases opens it — saved it as a robot of theirs`,
    );
    savedTeamStore.saveTeam(f.robotSsid, f.wpaKey, existing?.internetAccess ?? from?.internetAccess, { autoConnect });
    if (!existing) robotWifiActivity.add(f.robotSsid, `Saved as a new robot of team ${team ?? '?'}`, 'good');
    const config = f.station ? radioManager.getStationConfig(f.station) : null;
    if (f.station && config?.ssid === f.robotSsid && config.wpaKey !== f.wpaKey) {
      robotWifiActivity.add(f.robotSsid, 'Switching the field to the passphrase found for it');
      radioManager
        .configure(f.station, { ssid: f.robotSsid, wpaKey: f.wpaKey, internetAccess: config.internetAccess })
        .catch(err => appError(`Error switching ${f.robotSsid} to its found passphrase: ${err.message}`));
    }
  };
  const applyRobotWifiSetting = () => {
    const iface = setupConfigStore.resolveSetting('robotWifiInterface', 'ROBOT_WIFI_INTERFACE').value || undefined;
    if ((robotWifi?.iface ?? undefined) === iface) return;
    robotWifi?.stop();
    robotWifi = null;
    // The scan takes over the card (wpa_supplicant), a change to the host.
    if (iface && !skippedInDryRun(`start the robot Wi-Fi scan on ${iface}`)) {
      appInfo(`Robot Wi-Fi scan starting on ${iface}`);
      robotWifi = new RobotWifiScanner({
        card: wifiCardPool.get(iface),
        savedRobots: () => savedTeamStore.getTeams(),
        connectAttempts,
        teamKeys: team => savedTeamStore.keysForTeam(team),
        onKeyFound: saveFoundKey,
        placed: robotPlaced,
        canAutoConnect: () => matchEngine.getState().phase === 'idle',
        enableRobot: enableHeardRobot,
        note: (robot, text, tone) => robotWifiActivity.add(robot, text, tone),
        onChange: () => {
          showRobotWifi();
          wifiCards.refresh();
        },
      });
      void robotWifi.start();
    }
    showRobotWifi();
    wifiCards.refresh();
  };
  applyRobotWifiSetting();
  setupConfigStore.addListener(applyRobotWifiSetting);
  // A robot saved or changed: re-match what is on the air, and try a new
  // passphrase on it now rather than after the next scan.
  savedTeamStore.addListener(() => {
    showRobotWifi();
    void robotWifi?.checkNextKey();
  });
  process.on('exit', () => robotWifi?.stop());

  // Software update (src/updateManager.ts): the packaged binary installs new
  // builds when an admin asks, or on its own per the admin's policy — only
  // once the field has been idle (no match set up, running or just over).
  let fieldIdleSince: number | null = matchEngine.getState().phase === 'idle' ? Date.now() : null;
  matchEngine.addStateListener(state => {
    if (state.phase !== 'idle') fieldIdleSince = null;
    else fieldIdleSince ??= Date.now();
  });
  let broadcastSelfUpdate: (state: SelfUpdateStatus) => void = () => {};
  const updateManager = new UpdateManager({
    policy: () => setupConfigStore.get().settings.autoUpdate,
    fieldIdleForMs: () => (fieldIdleSince === null ? null : Date.now() - fieldIdleSince),
    broadcast: state => broadcastSelfUpdate(state),
    restart: exe => restartSelf(exe),
    supervised: isSupervised(),
  });
  if (!CliMode) updateManager.start();
  process.on('exit', () => updateManager.stop());
  // A policy change changes the admin page's note about when it installs.
  setupConfigStore.addListener(() => broadcastSelfUpdate(updateManager.status()));

  // 6 GHz watch: listen on a 6 GHz-capable card for other access points
  // using a team's network name — a team's own AP left on, which their robot
  // may join instead of the field. Scan only; never joins. Off unless an
  // admin picks the card, which may be the robot scan's.
  let broadcastSixGhzWatch: (state: SixGhzWatchState) => void = () => {};
  let lastRadioUpdate: RadioUpdate | undefined;
  radioManager.addStatusListener(entry => {
    lastRadioUpdate = entry.radioUpdate; // none while the AP is unreachable
  });
  const fieldRadio = (): FieldRadio | null => {
    const u = lastRadioUpdate;
    if (!u) return null;
    return {
      channel: u.channel,
      bandwidthMHz: parseInt(u.channelBandwidth, 10) || 20,
      serving: StationNameList.flatMap(station => {
        const ssid = u.stationStatuses[station]?.ssid;
        return ssid ? [{ ssid, station }] : [];
      }),
    };
  };
  const sixGhzWatchState = (): SixGhzWatchState =>
    sixGhzWatch?.getState() ?? { type: 'sixGhzWatch', status: 'off', channels: 0, networks: [], clashes: [] };
  const showSixGhzWatch = () => {
    const state = sixGhzWatchState();
    broadcastSixGhzWatch(state);
    showCardFault(
      'sixGhzWatch-error',
      'The 6 GHz watch has stopped',
      "pFMS can't warn about other access points that use a team's network name.",
      state.status === 'error' ? (state.error ?? 'It gave no reason.') : undefined,
      '6 GHz watch',
    );
    showCardFault(
      'sixGhzWatch-problem',
      "The 6 GHz watch can't hear 6 GHz",
      "pFMS can't warn about other access points that use a team's network name.",
      state.status === 'error' ? undefined : state.problem,
      '6 GHz watch',
      'Pick a wireless card that has 6 GHz, and check Wi-Fi country.',
    );
  };
  const applySixGhzWatchSetting = () => {
    const iface = setupConfigStore.resolveSetting('sixGhzWatchInterface', 'SIX_GHZ_WATCH_INTERFACE').value || undefined;
    if ((sixGhzWatch?.iface ?? undefined) === iface) return;
    sixGhzWatch?.stop();
    sixGhzWatch = null;
    if (iface && !skippedInDryRun(`start the 6 GHz watch on ${iface}`)) {
      appInfo(
        `6 GHz watch starting on ${iface}${iface === robotWifi?.iface ? ' (shared with the robot Wi-Fi scan)' : ''}`,
      );
      sixGhzWatch = new SixGhzWatch({
        card: wifiCardPool.get(iface),
        field: fieldRadio,
        savedSsids: () => savedTeamStore.getTeams().map(t => t.ssid),
        onChange: () => {
          showSixGhzWatch();
          wifiCards.refresh();
        },
      });
      void sixGhzWatch.start();
    }
    showSixGhzWatch();
    wifiCards.refresh();
  };
  applySixGhzWatchSetting();
  setupConfigStore.addListener(applySixGhzWatchSetting);
  // A robot saved or changed: re-sort what is on the air.
  savedTeamStore.addListener(() => showSixGhzWatch());
  process.on('exit', () => sixGhzWatch?.stop());

  // A stream server saved in the setup UI wins over the environment, and is
  // read per-request so it applies without a restart.
  setVideoProxyTargetResolver(() => setupConfigStore.get().settings.videoProxyTarget ?? process.env.VIDEO_PROXY_TARGET);

  // Field policy on robot control systems — read live so an admin change
  // shows up in the next robot check without a restart.
  setControllerPolicyResolver(() => setupConfigStore.get().settings.controllerPolicy);

  // Initialize scoring engine and API key store
  const ScoringAutoRegisterLimit =
    numberSetting('SCORING_AUTO_REGISTER_LIMIT', { min: 1, max: 1000, fallback: '1' }) ?? 1;
  const scoringEngine = new ScoringEngine();
  const apiKeyStore = new ApiKeyStore();
  scoringEngine.setAutoRegisterLimit(ScoringAutoRegisterLimit);

  // Wire up auto score resolver so match engine can determine auto winner from scoring data
  matchEngine.setAutoScoreResolver(() => {
    const scoreState = scoringEngine.getState();
    // The 'auto' sub-period covers the auto phase and the pause after it —
    // balls in flight at the auto buzzer count. Judged by when each ball
    // scored, so a lagging detector still lands them in auto.
    const auto = scoreState.periodBreakdown?.['auto'];
    if (auto) {
      return { red: auto.red, blue: auto.blue };
    }
    return { red: scoreState.red.total, blue: scoreState.blue.total };
  });

  // Auto-switch scoring mode based on match state
  matchEngine.addStateListener(state => scoringEngine.onMatchStateChange(state));

  // Game layers (src/game/): the built-in games plus games/*.json and
  // plugins beside setup-config.json. The `game` setting picks the one new
  // matches run; a match already set up keeps its own.
  const gameRegistry = new GameRegistry(GameRegistry.dirFor(setupConfigStore.path));
  const gameCatalog = await wireGameLayer({ registry: gameRegistry, matchEngine, scoringEngine, setupConfigStore });

  // Initialize match history (persist results across restarts)
  const matchHistoryStore = new MatchHistoryStore();
  matchHistoryStore.attach(matchEngine, scoringEngine);

  // The match queue: upcoming matches from a schedule and the fill line,
  // and "Set up next match" for the match page (src/matchSetup.ts).
  const matchQueue = new MatchQueue();
  matchQueue.attach(matchEngine);
  matchQueue.setPresenceResolver(
    team =>
      radioManager.getProjectedStationForTeam(team) !== null ||
      Object.values(matchEngine.getState().stationStates).some(s => s?.joined && s.teamNumber === team),
  );
  const setupNext = (id: string | undefined, mode: SetupMode) =>
    setupNextMatch(
      {
        queue: matchQueue,
        engine: {
          getPhase: () => matchEngine.getState().phase,
          hasJoined: () => Object.values(matchEngine.getState().stationStates).some(s => s?.joined),
          createMatch: () => matchEngine.createMatch(),
          joinStationAlliance: (station, alliance) => matchEngine.joinStationAlliance(station, alliance),
          isJoined: station => !!matchEngine.getState().stationStates[station]?.joined,
        },
        radio: {
          // Every robot goes on the pending list first, then one apply — not
          // one radio reconfigure per robot.
          stageRobots: teams =>
            radioManager.batch(async () => {
              const outcomes = new Map<number, StageOutcome>();
              for (const team of teams) {
                const saved = savedTeamStore.bestForTeam(team);
                if (!saved) {
                  outcomes.set(team, 'noCredentials');
                  continue;
                }
                const station =
                  radioManager.getProjectedStationForTeam(team) ?? radioManager.getFreeProjectedStation() ?? 'slot1';
                const r = await radioManager.configure(station, {
                  ssid: saved.ssid,
                  wpaKey: saved.wpaKey,
                  internetAccess: saved.internetAccess,
                });
                outcomes.set(team, r.result === 'kept' || r.result === 'noop' ? 'kept' : 'staged');
              }
              return outcomes;
            }),
          apply: () => radioManager.applyPendingChanges(),
          stationForTeam: team => radioManager.getProjectedStationForTeam(team),
        },
      },
      id,
      mode,
    );

  // Match video recorder. Streams saved in the admin panel win over the
  // environment seed (`MATCH_RECORDING_STREAMS="all-field=rtsp://…,…"`),
  // read per match so a change applies to the next match without a restart.
  const envRecordingStreams = parseRecordingStreamsEnv(process.env.MATCH_RECORDING_STREAMS);
  const envRetentionDays = numberSetting('MATCH_RECORDING_RETENTION_DAYS', { min: 1, max: 3650, fallback: '30 days' });
  const matchRecorder = new MatchRecorder({
    getStreams: () => setupConfigStore.get().settings.recordingStreams ?? envRecordingStreams,
    getRetentionDays: () => setupConfigStore.get().settings.recordingRetentionDays ?? envRetentionDays,
    getPracticeRetentionDays: () => setupConfigStore.get().settings.practiceRetentionDays,
    getMinFreeGb: () => setupConfigStore.get().settings.recordingMinFreeGb,
  });

  setupConfigStore.addListener(() => matchRecorder.reviewProblems());

  // Initialize field usage tracker (tracks robot connection hours per team)
  const usageTracker = new UsageTracker();
  // A host robot with no Driver Station is parked, not practicing.
  let laptopDriving = (_station: StationName): string | undefined => undefined;
  usageTracker.attach(
    radioManager,
    (team, station) =>
      hostTeamsInEffect(setupConfigStore.get().settings, matchQueue.getState()).includes(team) &&
      !laptopDriving(station) &&
      !matchEngine.getState().connectedStations[station],
  );

  // Initialize support system
  const supportStore = new SupportStore();
  const slackBridge = new SlackBridge();
  // Short of disk space (or back from it): tell the people who run the
  // field, once per change, where they will see it.
  matchRecorder.addSpaceListener(change => {
    void slackBridge.postToChannel(describeSpaceChange(change));
  });
  // A live picture of the field for whoever asks in the support channel.
  // Off until an admin switches it on.
  const slackSnapshots = new SlackSnapshots({
    isEnabled: () => setupConfigStore.get().settings.slackSnapshots === true,
    getStreams: () => setupConfigStore.get().settings.recordingStreams ?? envRecordingStreams,
    isAvailable: () => matchRecorder.isAvailable(),
    capture: url => captureSnapshot(matchRecorder.ffmpegPath, url),
    slack: slackBridge,
  });
  slackBridge.onChannelMessage = msg => void slackSnapshots.onChannelMessage(msg);
  // Announce version changes to the support channel (commit subjects since last deploy)
  announceDeploy(text => slackBridge.postToChannel(text)).catch(err => {
    console.warn('Deploy announcement failed:', (err as Error).message);
  });
  const adminAuth = new AdminAuth();
  const operatorAuth = new OperatorAuth();
  const externalAccessStore = new ExternalAccessStore();
  const staffHttp = createStaffHttpCheck({
    adminAuth,
    operatorAuth,
    externalAccessStore,
    siteNetworks: new OnLinkChecker(undefined, undefined, ON_SITE_IPV6_PREFIX),
    trustedProxyMatcher,
    isDriverStation: ip => dsClientMatch(ip, matchEngine.getState().connectedStations, {}) !== null,
  });

  // What was happening while each video ran: every score event and every
  // robot's telemetry for the window, written next to the video by both
  // recorders (metadata.json + CSVs).
  const teamForStation = (station: StationName) => radioManager.getTeamForStation(station) ?? undefined;
  const sessionMetadata = new SessionMetadataCollector({ getTeamForStation: teamForStation });
  matchRecorder.setMetadataCollector(sessionMetadata);
  scoringEngine.addEventListener(e => sessionMetadata.onScoreEvent(e));
  radioManager.addStatusListener(entry => sessionMetadata.onRadioStatus(entry));

  // "Record while enabled": practice runs outside matches, filed per team
  // with a per-day share link, and the link posted to the team's mentors.
  const practiceStore = new PracticeStore();
  // A team's extra robot running as 99xx (5940's spare as 9940) is linked to
  // its real team for the day: its runs and matches are filed under that
  // team's practice day. The network side is untouched. See
  // plans/stand-in-team-links.md.
  const teamLinkStore = new TeamLinkStore();
  practiceStore.setTeamResolver((team, day) => teamLinkStore.teamFor(team, day));
  teamLinkStore.addListener(state => practiceStore.refile(state.day));
  // A spare robot enabled with a Wi-Fi passphrase only one real team is
  // saved with is that team's: link it, unless someone unlinked it today. A
  // team with a password is linked only by a device logged in as it, so
  // never automatically. Starts once teamAuth exists, below.
  // Every passphrase each team is known by: its robots' current ones and
  // the ones it used before (savedTeamStore keeps them all).
  const knownKeys = (saved: { ssid: string }[]) => {
    const teams = new Set(saved.map(c => teamOfSsid(c.ssid)).filter((t): t is number => t !== null));
    return [...teams].flatMap(team => savedTeamStore.keysForTeam(team).map(wpaKey => ({ ssid: String(team), wpaKey })));
  };
  const autoLinkStandIns = () => {
    const saved = savedTeamStore.getTeams();
    const today = practiceDayOf(Date.now());
    for (const config of saved) {
      const robotTeam = teamOfSsid(config.ssid);
      if (robotTeam === null || !isStandInTeam(robotTeam)) continue;
      if (practiceDayOf(config.lastUsedAt) !== today || teamLinkStore.entryFor(robotTeam)) continue;
      const team = autoLinkTarget(robotTeam, knownKeys(saved));
      if (team === undefined || teamAuth.hasPassword(team)) continue;
      teamLinkStore.link(robotTeam, team, 'auto');
      console.log(`Linked spare robot ${robotTeam} to team ${team} for today: same Wi-Fi passphrase`);
    }
  };
  const practiceRecorder = new PracticeRecorder({
    directory: matchRecorder.recordingsDirectory,
    ffmpegPath: matchRecorder.ffmpegPath,
    ffprobePath: matchRecorder.ffprobePath,
    getStreams: () => setupConfigStore.get().settings.recordingStreams ?? envRecordingStreams,
    store: practiceStore,
    metadata: sessionMetadata,
    getTeamForStation: teamForStation,
    isAvailable: () => matchRecorder.isAvailable(),
    // No clips while matches are being run — a match is set up on the field,
    // or the queue is in use — since every match is recorded; and none while
    // the recordings volume is short of space.
    pauseReason: () => {
      if (matchRecorder.space() !== 'ok') return 'The field is short of disk space, so practice clips are paused.';
      if (matchEngine.getState().phase !== 'idle' || queueInUse(matchQueue.getState())) {
        return 'Matches are being run, so practice clips are off — every match is recorded instead.';
      }
      return undefined;
    },
  });
  matchEngine.addStateListener(state => practiceRecorder.onMatchState(state));
  matchRecorder.addSweepListener(() => {
    const onDisk = (id: string) => existsSync(join(matchRecorder.recordingsDirectory, id));
    practiceStore.pruneMissing(onDisk);
    matchHistoryStore.pruneMissingRecordings(onDisk);
  });
  // Long-term timelapse: a few archival frames a day, plus a fast timelapse
  // while robots are on the field. Off until an admin enables it. Assigned
  // once the FMS server exists, since that is what owns the telemetry
  // manager; before then nothing can be enabled anyway.
  let anyRobotEnabled = (): boolean => false;
  let anyRobotHeardEnabled = (): boolean => false;
  // What was on the field and when — robots, enables, matches — for the
  // timelapse viewer's timeline. Always on: it is a few kB a day.
  const fieldActivity = new FieldActivityLog({
    directory: join(matchRecorder.recordingsDirectory, '.timelapse', 'activity'),
    getTeamForStation: teamForStation,
  });
  radioManager.addStatusListener(entry => {
    const update = entry.radioUpdate;
    if (!update) return;
    for (const station of StationNameList)
      fieldActivity.onLinkState(station, update.stationStatuses[station]?.isLinked ?? false);
  });
  radioManager.addConfigChangeListener(() => fieldActivity.onConfigChanged());
  matchHistoryStore.addListener(state => fieldActivity.onMatchHistory(state.matches));
  const fieldTimelapse = new FieldTimelapse({
    directory: matchRecorder.recordingsDirectory,
    ffmpegPath: matchRecorder.ffmpegPath,
    ffprobePath: matchRecorder.ffprobePath,
    activity: fieldActivity,
    getStreams: () => setupConfigStore.get().settings.recordingStreams ?? envRecordingStreams,
    getConfig: () => setupConfigStore.get().settings.timelapse,
    isAvailable: () => matchRecorder.isAvailable(),
    isFieldBusy: () => matchEngine.isMatchActive() || anyRobotEnabled(),
  });
  matchEngine.addStateListener(state => fieldTimelapse.onMatchState(state));
  setupConfigStore.addListener(() => fieldTimelapse.onConfigChanged());
  // The live timelapse pauses for matches; each match's recording fills in.
  matchRecorder.addFinishListener(match => fieldTimelapse.onMatchRecorded(match));

  const publicUrl = () => setupConfigStore.get().settings.publicUrl ?? process.env.PUBLIC_URL;
  const practiceApi: PracticeApiDeps = {
    practiceStore,
    historyStore: matchHistoryStore,
    recorder: matchRecorder,
    publicUrl,
  };
  const practiceNotifier = new PracticeNotifier({
    practiceStore,
    historyStore: matchHistoryStore,
    slack: slackBridge,
    lastSeen: team => practiceRecorder.lastSeenForTeam(team),
    teamsFiledUnder: (team, day) => teamLinkStore.teamsFiledUnder(team, day),
    countItems: (team, day) => countPracticeDayItems(practiceApi, team, day),
    publicUrl,
    retentionDays: () => matchRecorder.effectiveRetentionDays(),
    practiceRetentionDays: () => matchRecorder.effectivePracticeRetentionDays(),
  });

  // How each team wants to hear about the queue (Slack DM, web push), and
  // the nudger that acts on it when a team is next up, on deck, or a no-show.
  const teamPrefsStore = new TeamPrefsStore();
  const pushService = new PushService(undefined, publicUrl);
  const queueNudger = new QueueNudger({
    queue: matchQueue,
    prefs: teamPrefsStore,
    slack: slackBridge,
    push: pushService,
    publicUrl,
  });

  // Optional team passwords, and the network lock that lets only a team's
  // logged-in laptops reach its robots (plans/team-password-login.md).
  const teamAuth = new TeamAuth();
  savedTeamStore.addListener(autoLinkStandIns);
  autoLinkStandIns();
  const adminPushStore = new AdminPushStore();
  const teamRequests = new TeamAccessRequests();
  // As long as the router holds a quiet laptop's address for it: the lease.
  const leaseIdleMs = () => (setupConfigStore.get().settings.guestLeaseHours ?? 24) * 3600_000;
  const portalPort = numberSetting('TEAM_PORTAL_PORT', { min: 1, max: 65535, fallback: 'port 8180' }) ?? 8180;
  // Or the field requires it of every team (/admin → Access → Team Logins).
  const teamLoginRequired = () => setupConfigStore.get().settings.teamLoginRequired ?? false;
  const robotAccess = new RobotAccess({
    auth: teamAuth,
    loginRequired: teamLoginRequired,
    ownerOf: team => teamLinkStore.teamFor(team),
  });
  let loginWasRequired = teamLoginRequired();
  setupConfigStore.addListener(() => {
    if (teamLoginRequired() === loginWasRequired) return;
    loginWasRequired = teamLoginRequired();
    appInfo(
      loginWasRequired
        ? "Every robot is now reachable only by its team's logged-in laptops"
        : 'Teams choose for themselves again whether their robots take a login',
    );
    robotAccess.refresh();
  });
  teamLinkStore.addListener(() => robotAccess.refresh());
  // /admin lists the teams on the field that still need a password.
  radioManager.addConfigChangeListener(() => robotAccess.refresh({ network: false }));
  const teamLock = new TeamLock({
    auth: teamAuth,
    access: robotAccess,
    net: networkBackend,
    teamsOnStations: () => {
      if (!vlanInterface) return {};
      const onBridges = teamsOnBridges();
      const teamOf = (s: StationName) => onBridges[s] ?? radioManager.getTeamForStation(s) ?? undefined;
      return Object.fromEntries(StationNameList.map(s => [s, teamOf(s)]));
    },
    bridgeName,
    portalPort,
    idleMs: leaseIdleMs,
  });
  robotAccess.onChange(({ network }) => {
    if (network) void teamLock.reconcile();
  });
  // A full start locks the stations' teams before their bridges come up. After
  // a graceful reload the locks are in place, and the bridges may hold other
  // teams: it waits for recoverLostCommit to read them, below, or a commit.
  if (vlanInterface && !KeepNetwork) void teamLock.activate();
  radioManager.addConfigChangeListener(() => void teamLock.reconcile());
  radioManager.addNetworkReadyListener(() => void teamLock.activate());
  teamLock.start();
  let portalStarted = false;
  const startLockPortal = () => {
    if (portalStarted) return;
    portalStarted = true;
    // Plain HTTP aimed at a locked team's robots lands here and is sent to
    // the login page, then back. LAN_URL is how laptops reach pFMS; without
    // it, the address and port they just reached this host at.
    const portal = createLockPortal({
      loginBase: req =>
        process.env.LAN_URL?.replace(/\/+$/, '') ||
        `http://${req.socket.localAddress?.replace(/^::ffff:/, '')}:${WebSocketPort}`,
      ownerOf: team => robotAccess.ownerOf(team),
    });
    const listen = () =>
      portal.listen(portalPort, () => {
        problems.clear('team-portal');
        console.log(`Team login portal listening on port ${portalPort}`);
      });
    portal.on('error', err => {
      if (portal.listening) {
        appWarn(`Team login portal on port ${portalPort}: ${err.message}`);
        return;
      }
      setTimeout(listen, 30_000).unref();
      const fix = freeThePort(err, 'TCP', portalPort, 'a web server');
      problems.raise('team-portal', {
        severity: 'warning',
        title: "Teams aren't sent to the login page",
        detail: `A laptop that opens a locked robot's page gets an error instead of the team login, because pFMS can't use port ${portalPort}: ${err.message}. Logging in on the pFMS page still works.`,
        ...fix,
        steps: [
          ...(fix.steps ?? []),
          `Or have pFMS use a port that is free. ${howToChange('TEAM_PORTAL_PORT').steps?.join(' ')}`,
        ],
        note: 'pFMS tries again every 30 seconds.',
      });
    });
    listen();
  };
  if (vlanInterface) startLockPortal();
  afterTrunkRebuild.push(startLockPortal);
  // Devices forgotten for a year go, once a day.
  setInterval(() => teamAuth.pruneDevices(), 24 * 3600_000).unref();
  const siteNetworksForTeams = new OnLinkChecker(undefined, undefined, ON_SITE_IPV6_PREFIX);
  const handleTeamAuthRequest = createTeamAuthHandler({
    auth: teamAuth,
    access: robotAccess,
    clientIp: req => normalizeIp(getRealClientIp(req.socket.remoteAddress, req.headers, trustedProxyMatcher)),
    ipv4Of: ipv4OfNeighbor,
    isOnSite: ip => isOnSite(ip, siteNetworksForTeams),
    networkSettled: () => teamLock.reconcile(),
    lockAvailable: () => !!vlanInterface,
    requests: teamRequests,
    alertRequest: request =>
      alertAccessRequest(
        {
          postToSlack: text => slackBridge.postToChannel(text),
          pushStore: adminPushStore,
          sendPush: (sub, payload) => pushService.send(sub, payload),
          adminUrl: () => {
            const base = publicUrl();
            return base ? `${base.replace(/\/+$/, '')}/admin` : undefined;
          },
        },
        request,
      ),
  });

  // The setup checks: what the wizard shows while it's open, and what is
  // wrong with the field's setup the rest of the time. Settings saved in the
  // wizard win over the env vars this process started with, so the checks
  // reflect what the operator just chose rather than the command line.
  const probeSetup = async (): Promise<SetupProbeState> => {
    const { settings, steps } = setupConfigStore.get();
    adminAuth.recheck();
    const unclaimed = !adminAuth.isConfigured();
    const probe = await runSetupProbe({
      vlanInterface: trunkSetting(),
      fieldControlInterface: fieldControlSetting(),
      trunk: { active: vlanInterface, problem: trunkProblem },
      radioUrl: radioUrl(),
      dryRun: isDryRun(),
      videoProxyTarget: settings.videoProxyTarget ?? process.env.VIDEO_PROXY_TARGET,
      audioVerified: settings.audioVerified,
      castVerified: settings.castVerified,
      wiredDisplay: kiosk.state().status === 'showing',
      deploymentMode: settings.deploymentMode,
      scoringOpen: !apiKeyStore.hasAnyActiveKeys() && !scoringRequiresKey(),
      adminConfigured: !unclaimed,
    });
    const found = problemsFromProbe(probe, {
      unclaimed,
      missingTools: await allMissingTools(),
      testerInUse: !!TestInterface,
      audioUnused: steps.audio?.status === 'skipped',
      skipAudio: () => void setupConfigStore.markStep('audio', 'skipped'),
    });
    const audioOk = (id: string) =>
      probe.steps.find(s => s.id === 'audio')?.checks.find(c => c.id === id)?.status === 'pass';
    if (audioOk('player') && audioOk('files')) await matchAudio.pickUpInstalled();
    problems.setGroup('setup:', found);
    problems.set(
      'config:TEST_INTERFACE',
      TestInterface && !isDryRun() && process.platform === 'linux' && !existsSync(`/sys/class/net/${TestInterface}`)
        ? {
            severity: 'warning',
            after: 60_000,
            title: "The robot tester's network port is gone",
            ...howToChange('TEST_INTERFACE'),
            detail: `The robot tester can't see any robot: TEST_INTERFACE is set to ${TestInterface}, and the pFMS computer has no such port.`,
            steps: [
              'If it is a plug-in adapter, plug it back in and restart pFMS.',
              `Otherwise: ${howToChange('TEST_INTERFACE').steps?.join(' ')}`,
            ],
          }
        : null,
    );
    return probe;
  };
  const checkSetup = () =>
    void probeSetup().catch(err => console.warn(`Setup checks failed: ${(err as Error).message}`));
  setTimeout(checkSetup, 5_000).unref();
  setInterval(checkSetup, 30_000).unref();
  // A setting that fixes something takes its problem away at once.
  let recheck: ReturnType<typeof setTimeout> | undefined;
  setupConfigStore.addListener(() => {
    clearTimeout(recheck);
    recheck = setTimeout(checkSetup, 1_000);
  });

  // Initialize WebSocket server (callbacks are set below after subsystems are created)
  let onRunTeamChecks: ((station: StationName) => void) | undefined;
  let onDriveAction: ((dsIp: string, station: StationName | null) => void) | undefined;
  let stationTestManager: StationTestManager | undefined;
  // Resolves guest-network device names (DS laptops) so the UI can show them
  // instead of bare IPs. `broadcast` is const-declared below; the callback only
  // fires after async resolutions, well past initialization.
  const hostnameResolver = new HostnameResolver(state => broadcast(state));
  // What became of each .local lookup the mDNS reflector saw (Network page)
  const mdnsLookupLog = new MdnsLookupLog({ file: process.env.MDNS_LOOKUP_LOG || 'mdns-lookups.jsonl' });
  // Robot camera streams, relayed for an inline view on the Network page
  const cameraRelay = new CameraRelay();
  const cameraVerdict = (station: StationName, ip: string, port: number): CameraVerdict => {
    if (!vlanInterface) return { ok: false, status: 503, error: 'The field network is not up' };
    if (radioManager.getTeamForStation(station) === null) {
      return { ok: false, status: 404, error: 'No robot on that station' };
    }
    const host = subnetScanner.getResults().stations[station]?.hosts.find(h => h.ip === ip && h.alive);
    if (!host?.services?.some(s => s.kind === 'camera' && s.port === port)) {
      return { ok: false, status: 404, error: "pFMS hasn't found a camera stream there" };
    }
    // An extra copy of a stream counts against a radio's bandwidth cap, and
    // control packets share that cap: the live stream only when the robot has
    // none, otherwise stills (one frame every few seconds).
    const key = { ifname: bridgeName(station), ip, port };
    const limited = qosEnabledFrom(latestCheckResults.get(station)?.checks);
    if (limited === false) return { ok: true, key };
    return {
      ok: true,
      key,
      stillsOnly:
        limited === undefined
          ? "pFMS hasn't read this robot's radio settings yet, so it can't tell whether live video would slow the robot down."
          : "This robot's radio limits its bandwidth (QoS BW Limit is on), so live video could slow the robot down.",
    };
  };
  // A robot camera over the scoreboard TVs, put up and taken down by staff.
  // The broadcast is bound once the WebSocket server exists.
  let broadcastMainDisplay: (msg: unknown) => void = () => {};
  const mainDisplayCamera = new MainDisplayCameraControl({
    verdict: (station, ip, port) => cameraVerdict(station, ip, port),
    teamFor: station => radioManager.getTeamForStation(station),
    broadcast: state => broadcastMainDisplay(state),
  });
  setInterval(() => mainDisplayCamera.check(), 2_000).unref();
  // A read-only look at each robot's NetworkTables (Network page): robot code
  // up, dashboards connected, match info the robot received
  const robotNtReader = new RobotNtReader(openInterfaceTcp);
  const robotNtTarget = (station: StationName): RobotNtTarget => {
    if (!vlanInterface) return { ok: false, status: 503, error: 'The field network is not up' };
    const team = radioManager.getTeamForStation(station);
    if (team === null) return { ok: false, status: 404, error: 'No robot on that station' };
    return { ok: true, team, ifname: bridgeName(station), ip: `${teamSubnet(team)}.2` };
  };
  // Driver Station laptop Wi-Fi reports: the collector script teams run, and
  // where it uploads to (see src/diagReportApi.ts). A report is tagged with
  // the team on the station whose DS spoke from the same address.
  const handleDiagRequest = createDiagReportHandler({
    scriptDir: findAssetDir(['diag']),
    reportsDir: process.env.DIAG_REPORTS_DIR ?? 'diag-reports',
    clientIp: req => getRealClientIp(req.socket.remoteAddress, req.headers, trustedProxyMatcher),
    teamForIp: ip => {
      const { connectedStations } = matchEngine.getState();
      for (const station of StationNameList) {
        if (connectedStations[station]?.ip === ip) return radioManager.getTeamForStation(station) ?? undefined;
      }
      return undefined;
    },
  });
  const { wss, broadcast, broadcastRouteState, publicConnections, onFieldClient } = setupWebSocket({
    radioManager,
    matchEngine,
    port: WebSocketPort,
    trustedProxyMatcher,
    onRunTeamChecks: station => onRunTeamChecks?.(station),
    httpHandlers: [
      (req: IncomingMessage, res: ServerResponse) =>
        handleExternalAccessAuth(req, res, externalAccessStore, { trustedProxyMatcher, onLink: onLinkChecker }),
      (req, res) => handleScoringRequest(req, res, scoringEngine, apiKeyStore, trustedProxyMatcher),
      (req, res) => handleMatchReviewRequest(req, res, matchHistoryStore, apiKeyStore, trustedProxyMatcher),
      (req, res) => handleRecordingsRequest(req, res, matchRecorder),
      (req, res) =>
        handlePublicMatchRequest(req, res, matchHistoryStore, matchRecorder, (team, at) => {
          const label = robotLabel(team, at, teamLinkStore.getState());
          return label === String(team) ? undefined : label;
        }),
      (req, res) => handlePracticeRequest(req, res, practiceApi),
      (req, res) =>
        handleTimelapseRequest(req, res, fieldTimelapse, {
          activity: fieldActivity,
          historyMatches: () => matchHistoryStore.getState().matches,
          usageSessions: () => usageTracker.getState().sessions,
          practiceRuns: () => practiceStore.getRuns(),
        }),
      handleDiagRequest,
      (req, res) => handleFirmwareRequest(req, res, firmwareStore, staffHttp),
      handleTeamAvatarRequest,
      handleManifestRequest,
      handleTeamAuthRequest,
      (req, res) => handleMdnsLookupsRequest(req, res, mdnsLookupLog, staffHttp),
      (req, res) => handleCameraRequest(req, res, cameraRelay, staffHttp, cameraVerdict),
      (req, res) => handleRobotNtRequest(req, res, robotNtReader, staffHttp, robotNtTarget),
    ],
    onFirmwareUpdate: (wpaKey, wpaKey24, skipReconfigure) => {
      if (!robotTestMonitor) return;
      // Auto-detect WPA key: active station config → saved team store
      const team = robotTestMonitor.getState().teamNumber;
      const resolvedKey =
        wpaKey ||
        (team
          ? (radioManager.getWpaKeyForTeam(team) ?? savedTeamStore.getWpaKeyForTeam(team) ?? undefined)
          : undefined);
      robotTestMonitor
        .startFirmwareUpdate(resolvedKey, wpaKey24, skipReconfigure)
        .catch(tellAsker("The radio's firmware wasn't updated"));
    },
    onRadioConfigure: (teamNumber, wpaKey6, wpaKey24, ssidSuffix) => {
      if (!robotTestMonitor) return;
      robotTestMonitor
        .configureTeamRadio(teamNumber, wpaKey6, wpaKey24, ssidSuffix)
        .catch(tellAsker("The robot's radio wasn't configured"));
    },
    savedTeamStore,
    apiKeyStore,
    scoringEngine,
    portBridgeManager,
    onDriveAction: (dsIp, station) => onDriveAction?.(dsIp, station),
    supportStore,
    slackBridge,
    adminAuth,
    operatorAuth,
    teamAuth,
    robotAccess,
    teamLinks: teamLinkStore,
    teamRequests,
    teamLockInfo: () => ({ idleMs: leaseIdleMs(), available: !!vlanInterface }),
    adminPush: { store: adminPushStore, vapidPublicKey: () => pushService.publicKey },
    externalAccessStore,
    // Station test port mode callbacks
    onStationTestMode: (station, portVlanId) => {
      stationTestManager
        ?.startTestMode(station, portVlanId)
        .catch(tellAsker(`Testing on station ${station.slice(4)} didn't start`));
    },
    onStationTestModeStop: station => {
      stationTestManager?.stopTestMode(station).catch(tellAsker(`Testing on station ${station.slice(4)} didn't stop`));
    },
    onStationRadioConfigure: (station, teamNumber, wpaKey6, wpaKey24, ssidSuffix) => {
      stationTestManager
        ?.configureRadio(station, teamNumber, wpaKey6, wpaKey24, ssidSuffix)
        .catch(tellAsker("The robot's radio wasn't configured"));
    },
    onStationFirmwareUpdate: (station, wpaKey, wpaKey24, skipReconfigure) => {
      stationTestManager
        ?.startFirmwareUpdate(station, wpaKey, wpaKey24, skipReconfigure)
        .catch(tellAsker("The radio's firmware wasn't updated"));
    },
    matchAudio,
    matchHistoryStore,
    usageTracker,
    hostnameResolver,
    games: { registry: gameRegistry, catalog: gameCatalog },
    setup: {
      configStore: setupConfigStore,
      matchRecorder,
      timelapse: fieldTimelapse,
      // "Restart pFMS" on the admin page: the same graceful path as
      // `systemctl reload` (flag file, then SIGHUP — src/restart.ts), so
      // network rules and routing survive and systemd's Restart=always brings
      // the service back. A full stop/start is the path that raced the VLAN
      // bridges and crashed on 2026-09-27.
      restart: () => restartSelf(),
      kiosk,
      robotEnabled: () => anyRobotHeardEnabled(),
      // Where this field is reachable from the internet, for the post-match
      // QR link. Setup UI value wins over PUBLIC_URL; both optional.
      publicUrl,
      queue: { store: matchQueue, setupNext },
      mainDisplay: mainDisplayCamera,
      robotWifi: {
        getState: robotWifiState,
        test: station => robotWifi?.test(station),
        listening: () => !!robotWifi?.listening,
        requestConnect: ssid => robotWifi?.requestConnect(ssid),
        cancelRequest: ssid => robotWifi?.cancelRequest(ssid),
      },
      sixGhzWatch: { getState: sixGhzWatchState },
      wifiCards,
      selfUpdate: {
        getState: () => updateManager.status(),
        check: () => updateManager.check(),
        refusal: () => updateManager.refusal(),
        apply: who => updateManager.apply(who),
      },
      teamPrefs: {
        store: teamPrefsStore,
        vapidPublicKey: () => pushService.publicKey,
        slackAvailable: () => slackBridge.isConnected(),
        testPush: team => queueNudger.test(team),
      },
      practice: {
        recorder: practiceRecorder,
        store: practiceStore,
        countItems: (team, day) => countPracticeDayItems(practiceApi, team, day),
      },
      runProbe: probeSetup,
    },
  });
  broadcastMainDisplay = broadcast;
  setBroadcast(broadcast);
  broadcastRobotWifi = broadcast;
  broadcastSixGhzWatch = broadcast;
  broadcastWifiCards = broadcast;
  broadcastSelfUpdate = broadcast;

  // Starts listening to match phases; verifies ffmpeg first and says so in
  // the log if recording can't work on this host.
  matchRecorder.start(matchEngine, matchHistoryStore).then(
    () => {
      // Once ffmpeg is known to work: matches recorded before the timelapse
      // filled them in get their chunks now.
      try {
        fieldTimelapse.fillInPastMatches(matchRecorder.finishedMatches());
      } catch (err) {
        console.error('Field timelapse: could not fill in past matches:', err);
      }
    },
    err => {
      console.error('Match recorder failed to start:', err);
      problems.raise('recording:start', {
        severity: 'warning',
        title: "Recording didn't start",
        detail: `No match or practice is recorded. The error: ${err instanceof Error ? err.message : String(err)}`,
        steps: ['Check that the disk with the recordings is there and has room, then restart pFMS.'],
        actions: [{ kind: 'restart' }],
      });
    },
  );
  practiceRecorder.start();
  practiceNotifier.start();
  queueNudger.start();
  fieldActivity.start();
  fieldActivity.onMatchHistory(matchHistoryStore.getState().matches);
  fieldTimelapse.start();

  // Broadcast score state changes to all WebSocket clients
  scoringEngine.addStateListener(broadcast);

  // Broadcast API key state changes to all WebSocket clients
  apiKeyStore.addListener(broadcast);

  // Subnet scanning for device discovery on team VLANs
  const autoConnectInFlight = new Set<string>();
  const subnetScanner = new SubnetScanner(
    s => radioManager.getTeamForStation(s),
    results => {
      latestSubnetScan = results;
      broadcast(results);

      for (const station of StationNameList) {
        const scan = results.stations[station];
        if (!scan) continue;

        // Auto-connect: when conntrack detects a guest WiFi IP communicating with a
        // team subnet, set its route preference so mDNS reflection works automatically.
        // The autoConnectInFlight guard prevents duplicate ip-rule calls when the same
        // IP appears under multiple stations or across overlapping scan cycles.
        for (const host of scan.hosts) {
          if (!host.alive || host.source !== 'conntrack') continue;
          // Guest-network host — resolve its device name for the UI
          hostnameResolver.track(host.ip);
          if (getPreference(host.ip) || autoConnectInFlight.has(host.ip)) continue;
          autoConnectInFlight.add(host.ip);
          setRoutePreference(host.ip, station, scan.team)
            .catch(err => console.error(`Auto-connect failed for ${host.ip} → ${station}:`, err))
            .finally(() => autoConnectInFlight.delete(host.ip));
        }

        // Re-trigger team checks when new devices appear on stations that had error results.
        const team = radioManager.getTeamForStation(station);
        if (!team) continue;
        const lastResults = latestCheckResults.get(station);
        if (!lastResults) continue;
        if (!lastResults.checks.some(c => c.status === 'error')) continue;

        const currentAlive = new Set(scan.hosts.filter(h => h.alive).map(h => h.ip));
        const previousAlive = checksAliveSnapshot.get(station);
        const retries = checksRetryCount.get(station) ?? 0;
        const newDevice = previousAlive != null && [...currentAlive].some(ip => !previousAlive.has(ip));
        // Errors are usually transient (e.g. the radio's HTTP API unreachable during
        // a network blip) and the alive-device set may never change when they clear,
        // so also retry on a backoff timer: 30s, 1m, 2m, 4m, then every 8m forever.
        const retryDelay = Math.min(30_000 * 2 ** retries, 480_000);
        const timedRetry = Date.now() - (checksRanAt.get(station) ?? 0) >= retryDelay;
        if ((newDevice && retries < MAX_AUTO_RETRIGGERS) || timedRetry) {
          checksRetryCount.set(station, retries + 1);
          triggerTeamChecks(station, team);
        }
      }
    },
    station => (vlanInterface ? bridgeName(station) : undefined),
    getPreference,
  );
  let latestSubnetScan: ReturnType<SubnetScanner['getResults']> | null = null;
  subnetScanner.start(10_000);

  // Team checker — runs automated checks when a DS connects
  const teamChecker = new TeamChecker(
    s => {
      const scan = subnetScanner.getResults();
      return scan.stations[s]?.hosts.filter(h => h.alive) ?? [];
    },
    station => (vlanInterface ? bridgeName(station) : undefined),
  );
  const latestCheckResults = new Map<StationName, TeamCheckResults>();
  // Snapshot of alive IPs when checks last ran, so we can re-trigger when new devices appear
  const checksAliveSnapshot = new Map<StationName, Set<string>>();
  // Guard against concurrent check runs per station
  const checksInFlight = new Set<StationName>();
  // Cap new-device re-triggers to avoid loops when devices flap
  const checksRetryCount = new Map<StationName, number>();
  const MAX_AUTO_RETRIGGERS = 5;
  // When the last check run completed, for timed retries of error results
  const checksRanAt = new Map<StationName, number>();

  /** Run team checks for a station, broadcast results, and cache them. */
  function triggerTeamChecks(station: StationName, team: number) {
    if (checksInFlight.has(station)) return;
    checksInFlight.add(station);

    teamChecker
      .runChecks(station, team)
      .then(results => {
        latestCheckResults.set(station, results);
        if (results.controller !== undefined) stationController.set(station, results.controller);
        // Snapshot AFTER checks complete so we compare against what was alive
        // when results were determined, avoiding unnecessary re-triggers
        const scan = subnetScanner.getResults();
        checksAliveSnapshot.set(
          station,
          new Set(scan.stations[station]?.hosts.filter(h => h.alive).map(h => h.ip) ?? []),
        );
        broadcast(results);
      })
      .catch(err => {
        console.error(`Team checks failed for ${station}:`, err);
      })
      .finally(() => {
        checksRanAt.set(station, Date.now());
        checksInFlight.delete(station);
      });
  }

  // Wire up the manual re-run callback
  onRunTeamChecks = (station: StationName) => {
    const team = radioManager.getTeamForStation(station);
    if (team !== null) {
      checksRetryCount.delete(station);
      triggerTeamChecks(station, team);
    }
  };

  // Firmware store — persistent cache for radio firmware files
  const firmwareStore = new FirmwareStore();
  // Broadcast firmware store changes (download progress, availability) to all clients
  firmwareStore.addListener(entries => broadcast({ type: 'firmwareStoreUpdate', entries }));
  // Start downloading known firmware files in the background (non-blocking, retries on failure)
  firmwareStore.startBackgroundDownloads();

  // Robot test monitor — CSA tool for diagnosing individual robots
  let robotTestMonitor: RobotTestMonitor | undefined;
  if (TestInterface) {
    const testNet = networkBackend();
    robotTestMonitor = new RobotTestMonitor(
      TestInterface,
      testNet,
      state => broadcast(state),
      progress => broadcast(progress),
      firmwareStore,
      !!process.env.DRY_RUN,
      () => wss.clients.size > 0,
      progress => broadcast(progress),
    );
    await robotTestMonitor.start();
  }

  // Station test port mode — per-station robot diagnostics via a bridged physical port
  if (portBridgeManager?.enabled) {
    const testNet = networkBackend();
    stationTestManager = new StationTestManager(
      portBridgeManager,
      testNet,
      firmwareStore,
      radioManager,
      state => broadcast(state),
      !!process.env.DRY_RUN,
      () => wss.clients.size > 0,
    );
  }

  // Set once the telemetry manager exists; nothing is captured before it does.
  let noteRobotStatus = (_station: StationName, _enabled: boolean): void => {};
  // Telemetry reaches clients through a per-station coalescer: packet capture
  // fires per sniffed packet (250+/s with six robots), which floods slow
  // displays and delays the score updates queued behind it. Status changes
  // still flush immediately.
  const coalesceTelemetry = createTelemetryCoalescer(update => {
    broadcast(update);
    // The same coalesced stream feeds the recording sidecars and the
    // practice recorder's enable/disable detection.
    sessionMetadata.onTelemetry(update);
    practiceRecorder.onTelemetry(update);
    fieldActivity.onTelemetry(update);
    // Any packet from any station means robots are here, which is what the
    // timelapse keys off — it does not care which station or whether enabled.
    fieldTimelapse.onTelemetry();
  });
  const broadcastTelemetry = (update: TelemetryUpdate) => {
    // Ahead of the coalescer: a sample saying enabled mustn't be lost to a later
    // one in the same window.
    if (update.dsStatus?.enabled) matchEngine.noteRobotEnabled(update.station);
    if (update.dsStatus) noteRobotStatus(update.station, update.dsStatus.enabled);
    coalesceTelemetry(update);
  };

  // Per-robot setup checks for the scoreboard (DS link, radio, comms,
  // joysticks, battery, Ready), fed by the packet capture, DS status and radio
  // status below.
  let robotPacketCapture: RobotPacketCapture | undefined;
  // Which leg of each drive session's robot link is broken, if any. Created
  // with the drive sessions below; the capture feeds it.
  let robotLinkWatch: RobotLinkWatch | undefined;
  // Sub-second dropouts between each robot and its DS, and brownouts, for
  // the team page's warning. Each one gets a journal line too: the journal
  // otherwise has nothing finer than the 5 s link checks.
  const robotDropouts = new RobotDropoutTracker((station, team, d) => appInfo(describeDropout(station, team, d)));
  // The station a laptop's traffic belongs to: the robot it drives, else the
  // one its route preference picks. Set once the drive sessions exist.
  let stationDrivenBy: (laptop: string, team: number) => StationName | undefined = () => undefined;
  const stationOfLaptop = (laptop: string, team: number): StationName | undefined => {
    const driven = stationDrivenBy(laptop, team);
    if (driven) return driven;
    const routed = getPreference(laptop);
    const ssid = routed ? radioManager.getStationConfig(routed)?.ssid : undefined;
    return routed && ssid && teamOfSsid(ssid) === team ? routed : undefined;
  };
  const isDuplicateTeam = (team: number): boolean =>
    StationNameList.filter(s => {
      const ssid = radioManager.getStationConfig(s)?.ssid;
      return ssid !== undefined && teamOfSsid(ssid) === team;
    }).length > 1;
  // Robots e-stopped in the roboRIO, which only a reboot clears, and who sent it.
  const robotEStops = new RobotEStopWatch({
    robotOn: station => radioManager.getStationConfig(station)?.ssid,
    stationDrivenBy: (laptop, team) => stationOfLaptop(laptop, team),
    hostnameOf: laptop => hostnameResolver.getState().hostnames[laptop],
    info: appInfo,
    warn: appWarn,
  });
  const stationChecks = new StationChecksTracker({
    getMatchState: () => matchEngine.getState(),
    captureActive: () => robotPacketCapture?.isRunning() ?? false,
  });
  radioManager.addStatusListener(entry => {
    if (entry.radioUpdate) stationChecks.noteRadioUpdate(entry.radioUpdate);
  });

  // Passive robot packet capture — sniff robot→DS UDP to extract battery voltage
  // and robot status without taking FMS control of the Driver Station. Runs
  // on the trunk, so it follows a trunk change.
  const startPacketCapture = () => {
    if (!vlanInterface || process.env.DRY_RUN || robotPacketCapture) return;
    robotPacketCapture = new RobotPacketCapture(
      vlanInterface,
      () => radioManager.getFieldTeamMappings(),
      update => {
        stationChecks.noteRobotPacket(update.station, update.batteryVoltage);
        broadcastTelemetry(update);
      },
      false, // dryRun
      // Resolve station from VLAN ID for disambiguating duplicate teams
      (vlanId: number) => {
        for (const [station, vid] of Object.entries(vlanMap)) {
          if (vid === vlanId) return station as StationName;
        }
        return undefined;
      },
      (station, count) => stationChecks.noteJoysticks(station, count),
      hop => robotLinkWatch?.hop(hop),
      robotDropouts,
      // SystemCore robots' packets, kept until their layout can be decoded
      // (plans/systemcore-robot-capture.md).
      new RawPacketLog({ directory: 'systemcore-captures', prefix: 'systemcore' }),
      robotEStops,
      stationOfLaptop,
      isDuplicateTeam,
      (station, enabled) => matchEngine.noteDsControl(station, enabled),
    );
    robotPacketCapture.start();
  };
  const stopPacketCapture = () => {
    robotPacketCapture?.stop();
    robotPacketCapture = undefined;
  };
  startPacketCapture();

  // Broadcast the setup checks when they change (at most twice a second —
  // they're for people watching a TV, not for control).
  let latestStationChecks = JSON.stringify(stationChecks.snapshot());
  setInterval(() => {
    const snapshot = stationChecks.snapshot();
    const json = JSON.stringify(snapshot);
    if (json === latestStationChecks) return;
    latestStationChecks = json;
    broadcast(snapshot);
  }, 500);

  // Dropouts are finalized a few seconds after they end; broadcast when the
  // history changes.
  let robotDropoutsVersion = robotDropouts.getVersion();
  let robotEStopsVersion = robotEStops.getVersion();
  setInterval(() => {
    robotDropouts.tick(Date.now());
    robotEStops.tick(Date.now());
    matchEngine.reviewRobotsThroughStops();
    const version = robotDropouts.getVersion();
    if (version !== robotDropoutsVersion) {
      robotDropoutsVersion = version;
      broadcast(robotDropouts.snapshot());
    }
    const eStopsVersion = robotEStops.getVersion();
    if (eStopsVersion !== robotEStopsVersion) {
      robotEStopsVersion = eStopsVersion;
      broadcast(robotEStops.snapshot());
    }
  }, 1_000);

  // Public connections (/ws/scores) only receive score state and the
  // scoreboard's setup checks — all other initial data is private (subnet
  // scans, robot test state, firmware, etc.)
  wss.on('connection', ws => {
    if (!publicConnections.has(ws)) return;
    ws.send(JSON.stringify(scoringEngine.getState()));
    ws.send(latestStationChecks);
  });

  onFieldClient(ws => {
    ws.send(JSON.stringify(scoringEngine.getState()));
    ws.send(latestStationChecks);
    ws.send(JSON.stringify(robotDropouts.snapshot()));
    ws.send(JSON.stringify(robotEStops.snapshot()));

    if (latestSubnetScan) ws.send(JSON.stringify(latestSubnetScan));
    for (const results of latestCheckResults.values()) {
      ws.send(JSON.stringify(results));
    }
    if (robotTestMonitor) ws.send(JSON.stringify(robotTestMonitor.getState()));
    if (stationTestManager) {
      for (const state of stationTestManager.getAllStates()) {
        ws.send(JSON.stringify(state));
      }
    }
    ws.send(JSON.stringify({ type: 'firmwareStoreUpdate', entries: firmwareStore.getEntries() }));
  });

  // Auto-save team configs to the saved team store when radio config changes
  radioManager.addConfigChangeListener(() => {
    for (const station of StationNameList) {
      const config = radioManager.getStationConfig(station);
      if (config?.ssid && config?.wpaKey) {
        savedTeamStore.saveTeam(config.ssid, config.wpaKey, config.internetAccess);
      }
    }
  });

  // Clean up state and broadcast updates when station configs change
  radioManager.addConfigChangeListener(() => {
    broadcast(matchEngine.getState());
    for (const station of StationNameList) {
      if (radioManager.getTeamForStation(station) === null) {
        latestCheckResults.delete(station);
        checksAliveSnapshot.delete(station);
        checksInFlight.delete(station);
        checksRetryCount.delete(station);
        checksRanAt.delete(station);
        subnetScanner.clearStation(station);
        // Unbind any physical ports from this station's bridge
        portBridgeManager?.unbridgeAllFromStation(station).catch(err => {
          console.error(`Failed to unbind ports from ${station}:`, err);
        });
      }
    }
    broadcast(subnetScanner.getResults());
    // Clear stale routing preferences then push updated state to all clients
    onRouteConfigChange(s => radioManager.getTeamForStation(s)).then(() => broadcastRouteState());
  });

  // mDNS reflector — bridges .local queries between main network and team VLANs
  let mdnsReflector: MdnsReflector | undefined;
  const startMdnsReflector = () => {
    if (!StartMdnsReflector || mdnsReflector) return;
    if (!vlanInterface) {
      console.log('MDNS_REFLECTOR=true but no trunk interface is set up, skipping mDNS reflector');
      return;
    }
    if (skippedInDryRun('start the mDNS reflector')) return;
    const reflector = new MdnsReflector(
      s => radioManager.getTeamForStation(s),
      ip => getPreference(ip),
      bridgeName,
      process.env.MDNS_EXCLUDE_REQUESTERS,
      process.env.MDNS_LISTEN_INTERFACES?.split(/[,\s]+/).filter(Boolean) ?? [],
      undefined,
      mdnsLookupLog,
    );
    reflector.start();
    mdnsLookupLog.start();
    mdnsReflector = reflector;
  };
  const stopMdnsReflector = () => {
    mdnsReflector?.stop();
    mdnsReflector = undefined;
    mdnsLookupLog.stop();
  };
  // Refresh after commit — VLAN interfaces only exist after configureNetwork completes
  radioManager.addCommitCompleteListener(() => mdnsReflector?.refreshMemberships());
  startMdnsReflector();

  // Initialize scheduled configuration clearing
  if (RadioClearSchedule) {
    startConfigurationScheduler(radioManager, RadioClearSchedule, RadioClearTimezone, matchEngine, isHostRobot);
  } else {
    console.log('RADIO_CLEAR_SCHEDULE environment variable is not set. Skipping scheduled configuration clearing.');
  }

  if (StartSyslog) {
    void (async () => {
      let syslogServer = await runSyslogServer(FIELD_CONTROL_ADDRESS);
      while (!syslogServer) {
        await new Promise(done => setTimeout(done, 30_000).unref());
        syslogServer = await runSyslogServer(FIELD_CONTROL_ADDRESS);
      }

      syslogServer.on('message', msg => {
        broadcast(msg);
      });

      radioManager.setSyslogIP(FIELD_CONTROL_ADDRESS).catch(err => {
        console.error('Failed to set Syslog IP:', err);
      });
    })();
  }

  // The FMS server (DS handshakes on TCP 1750, status and control on UDP
  // 1160) follows field control: it binds 10.0.100.5, which exists while the
  // field network is up. startFms/stopFms are set below; the trunk rebuild
  // calls them. Telemetry, drive sessions and the Wi-Fi commit deferral
  // don't depend on it and always run. (FMS_ENDPOINT used to gate all of
  // this; it's gone — there's no reason to run a field without it.)
  let startFms = async (): Promise<void> => {};
  let stopFms = async (): Promise<void> => {};
  {
    const telemetryManager = new TelemetryManager(
      () => radioManager.getFieldTeamMappings(),
      update => {
        broadcastTelemetry(update);
        // When a robot transitions to disabled, check if we can flush a deferred commit
        // (outside the coalescer — this reacts to the transition itself)
        if (update.dsStatus && !update.dsStatus.enabled) {
          radioManager.retryDeferredCommit();
        }
      },
      // Two robots of one team: the station of the robot this laptop drives.
      (teamNumber, address) =>
        radioManager.isTeamDuplicated(teamNumber) ? driveSessions.stationDrivenBy(address, teamNumber) : undefined,
      undefined,
      address => matchEngine.dsProtocolOf(address) === 'ds2027',
    );

    // Defer radio configuration while robots are enabled or a match is running
    radioManager.setShouldDefer(
      () => matchEngine.isMatchActive() || telemetryManager.robotsMayBeEnabled(radioManager.stationsOnField()),
    );
    noteRobotStatus = (station, enabled) => telemetryManager.noteRobotStatus(station, enabled);
    // The timelapse asks much the same before it touches the lights.
    anyRobotEnabled = () => telemetryManager.anyRobotEnabled();
    anyRobotHeardEnabled = () => telemetryManager.anyRobotHeardEnabled();

    // Also retry deferred commits when match state changes (e.g., match ends)
    matchEngine.addStateListener(() => {
      radioManager.retryDeferredCommit();
    });
    // And on a timer: an enabled DS that goes quiet (unplugged mid-enable)
    // never sends the disabled report that would trigger a retry above —
    // its report just ages out of anyRobotEnabled().
    setInterval(() => radioManager.retryDeferredCommit(), 5_000);

    /**
     * Compute the gateway (MASQUERADE source) IP on a team's VLAN.
     * Robot sees this as the source of forwarded DS packets, and sends
     * return traffic here — which the DNAT rule rewrites to the real DS IP.
     */
    function teamGatewayIp(team: number): string {
      return `${teamSubnet(team)}.${VlanHostOctet}`;
    }

    /** Check if an IP routes through a team bridge interface. Uses `ip route get`
     *  to ask the kernel — if the route goes via br-slot*, the source is a
     *  robot-network device, not a Driver Station. */
    const teamVlanRouteCache = new Map<string, boolean>();
    async function isTeamSubnetAddress(ip: string): Promise<boolean> {
      const cached = teamVlanRouteCache.get(ip);
      if (cached !== undefined) return cached;
      try {
        const { stdout } = await execFile('ip', ['route', 'get', ip]);
        // e.g. "10.1.15.202 dev br-slot2 src 10.1.15.254 ..."
        const match = stdout.match(/dev\s+(\S+)/);
        const iface = match?.[1] ?? '';
        const isTeamVlan = /^br-slot\d$/.test(iface);
        teamVlanRouteCache.set(ip, isTeamVlan);
        // Expire cache after 60s (team config may change)
        setTimeout(() => teamVlanRouteCache.delete(ip), 60_000);
        return isTeamVlan;
      } catch {
        return false;
      }
    }

    // Which laptop drives which robot — keyed by robot and laptop, never by
    // slot (see src/driveSessions.ts). The slot is looked up here only to
    // build a kernel rule on that slot's bridge.
    const dnatComment = (station: StationName) => `${IPTABLES_COMMENT_PREFIX}dnat-${station}`;
    const blockComment = (station: StationName) => `${IPTABLES_COMMENT_PREFIX}block-dup-ds-${station}`;
    const dnatOptions = (rule: DnatRule) => ({
      table: 'nat' as const,
      chain: 'PREROUTING',
      inInterface: bridgeName(rule.station),
      protocol: 'udp' as const,
      destination: teamGatewayIp(rule.team),
      jump: 'DNAT',
      toDestination: rule.dsIp,
      comment: dnatComment(rule.station),
    });
    const blockOptions = (rule: BlockRule) => duplicateDsBlock(rule.station, rule.dsIp, blockComment(rule.station));

    const driveSessions = new DriveSessions({
      robotOn: station => radioManager.getStationConfig(station)?.ssid || null,
      mayReach: (robot, dsIp) => {
        const team = teamOfSsid(robot);
        return team === null || robotAccess.mayReach(team, dsIp);
      },
      async addDnat(rule) {
        if (!vlanInterface) return;
        await networkBackend().iptables({ action: '-A', ...dnatOptions(rule) });
        // Flush any stale conntrack entries for UDP traffic to the gateway IP.
        // Without this, packets that arrived before the DNAT rule was inserted get
        // cached as local-delivery flows, and subsequent packets bypass the nat table entirely.
        const gatewayIp = teamGatewayIp(rule.team);
        if (skippedInDryRun(`flush conntrack entries for UDP to ${gatewayIp}`)) return;
        try {
          const { stdout } = await execFile('conntrack', ['-D', '-p', 'udp', '-d', gatewayIp]);
          console.log(`conntrack flush: ${stdout.trim()}`);
        } catch (err: unknown) {
          const { code } = err as { code?: number | string };
          if (code === 1) {
            // No entries matched — the race didn't happen this time. Nothing to flush.
          } else if (code === 'ENOENT') {
            console.error('conntrack binary not found — install with: sudo apt install conntrack');
          } else {
            console.error(`conntrack flush failed (code ${code}):`, (err as Error).message);
          }
        }
      },
      async removeDnat(rule, copies) {
        if (!vlanInterface) return;
        // The backend deletes one matching rule per call.
        for (let i = 0; i < copies; i++) await networkBackend().iptables({ action: '-D', ...dnatOptions(rule) });
      },
      async addBlock(rule) {
        if (!vlanInterface) return;
        await networkBackend().iptables({ action: '-I', ...blockOptions(rule) });
        startBlockedDsControlLoop();
      },
      async removeBlock(rule) {
        if (!vlanInterface) return;
        await networkBackend().iptables({ action: '-D', ...blockOptions(rule) });
      },
      routeOf: dsIp => getPreference(dsIp),
      setRoute: (dsIp, station, team) => setRoutePreference(dsIp, station, team),
      clearRoute: dsIp => clearRoutePreference(dsIp),
      engineSetDs: (station, dsIp) => matchEngine.setDSAddress(station, dsIp),
      engineClearDs: station => matchEngine.clearDSAddress(station),
      changed: () => {
        broadcastDriveSessionState();
        broadcastRouteState();
      },
      info: appInfo,
      warn: appWarn,
      error: (message, err) => console.error(`${message}:`, err),
      now: Date.now,
    });

    // A trunk rebuild flushed the DNAT and duplicate-DS rules: put them back.
    afterTrunkRebuild.push(() => driveSessions.kernelFlushed());

    // After a graceful restart the kernel still holds the previous process's
    // rules. Hand them to the drive sessions: DNAT rules that still match the
    // robot on their slot become sessions again (robots stay connected across
    // a reload); everything else is removed.
    if (KeepNetwork) {
      const dnat: DnatRule[] = [];
      const blocks: BlockRule[] = [];
      try {
        const { stdout } = await execFile('iptables', ['-t', 'nat', '-S', 'PREROUTING']);
        for (const line of stdout.split('\n')) {
          const comment = line.match(/--comment\s+"?([^"\s]+)"?/)?.[1];
          if (!comment?.startsWith(`${IPTABLES_COMMENT_PREFIX}dnat-`)) continue;
          const station = comment.slice(`${IPTABLES_COMMENT_PREFIX}dnat-`.length) as StationName;
          const gateway = line.match(/-d\s+10\.(\d+)\.(\d+)\.\d+/);
          const dsIp = line.match(/--to-destination\s+(\S+)/)?.[1];
          if (!StationNameList.includes(station) || !gateway || !dsIp) {
            console.warn(`Failed to parse DNAT rule for restoration: ${line.trim()}`);
            continue;
          }
          dnat.push({ station, team: Number(gateway[1]) * 100 + Number(gateway[2]), dsIp });
        }
      } catch (err) {
        console.warn('Failed to read DNAT rules from kernel:', (err as Error).message);
      }
      try {
        const { stdout } = await execFile('iptables', ['-S', 'FORWARD']);
        for (const line of stdout.split('\n')) {
          const comment = line.match(/--comment\s+"?([^"\s]+)"?/)?.[1];
          if (!comment?.startsWith(`${IPTABLES_COMMENT_PREFIX}block-dup-ds-`)) continue;
          const station = comment.slice(`${IPTABLES_COMMENT_PREFIX}block-dup-ds-`.length) as StationName;
          const dsIp = line.match(/-s\s+([\d.]+)/)?.[1];
          if (StationNameList.includes(station) && dsIp) blocks.push({ station, dsIp });
        }
      } catch (err) {
        console.warn('Failed to read duplicate-DS blocks from kernel:', (err as Error).message);
      }
      driveSessions.restore(dnat, blocks);
      console.log(`Restored ${dnat.length} DNAT rule(s) and ${blocks.length} duplicate-DS block(s) from the kernel`);
    }

    laptopDriving = station => driveSessions.laptopOn(station);

    /** Drive sessions as the pages get them: keyed by station, computed fresh
     *  from where each robot is now. */
    function driveSessionState(): DriveSessionState {
      const sessions = driveSessions.sessionsByStation();
      const blockedDs = driveSessions.blockedByStation();
      const notLoggedInDs = driveSessions.shutOutByStation();
      // Resolve device names for every DS the UI is about to show — blocked
      // DSes especially, since "Multiple DSes Detected" should name the laptop.
      for (const session of Object.values(sessions)) hostnameResolver.track(session.dsIp);
      for (const ips of [...Object.values(blockedDs), ...Object.values(notLoggedInDs)]) {
        ips.forEach(ip => hostnameResolver.track(ip));
      }
      return { type: 'driveSessionState', sessions, blockedDs, notLoggedInDs };
    }
    function broadcastDriveSessionState() {
      broadcast(driveSessionState());
    }
    onFieldClient(ws => ws.send(JSON.stringify(driveSessionState())));

    let blockedDsControlTimer: NodeJS.Timeout | null = null;

    /** Send periodic disabled+game data packets to all blocked DSes so they show the warning. */
    function startBlockedDsControlLoop() {
      if (blockedDsControlTimer) return;
      blockedDsControlTimer = setInterval(() => {
        let anyBlocked = false;
        for (const [station, ips] of Object.entries(driveSessions.blockedByStation()) as [StationName, string[]][]) {
          for (const ip of ips) {
            anyBlocked = true;
            matchEngine.sendRawControlPacket(ip, station, [
              { type: 'gameData', data: 'Multiple DSes Detected. Close Others.' },
            ]);
          }
        }
        if (!anyBlocked) {
          clearInterval(blockedDsControlTimer!);
          blockedDsControlTimer = null;
        }
      }, 500);
    }

    // Robots arriving, leaving or moving: sessions follow the robot.
    radioManager.addConfigChangeListener(() => driveSessions.configChanged());
    // A laptop logged in or out, or a robot was locked or unlocked.
    robotAccess.onChange(({ network }) => {
      if (network) driveSessions.accessChanged();
    });

    // Wire up the drive action callback from WebSocket clients
    onDriveAction = (dsIp, station) => driveSessions.drive(dsIp, station);

    const tcpReplyAll = FmsTcpReplyStations.trim() === 'all';
    const tcpReplyOptIn = new Set(
      FmsTcpReplyStations.split(/[,\s]+/).filter((s): s is StationName => StationNameRegex.test(s)),
    );

    /**
     * The station a Driver Station speaks for. Normally its team's only
     * station. With two robots of one team, the station of the robot this
     * laptop drives (its drive session), or none until it presses Drive: the
     * team number alone can't say which. Taking the team's first station
     * here assigned the second laptop to the first robot, which another
     * laptop drives, so it got no assignment and its station could never be
     * readied, and its disable and e-stop were credited to the other station
     * (1967, 2026-10-12).
     */
    const stationOfDs = (teamNumber: number, address: string): StationName | undefined =>
      radioManager.isTeamDuplicated(teamNumber)
        ? driveSessions.stationDrivenBy(address, teamNumber)
        : radioManager.getStationForTeam(teamNumber);

    const fmsOptions: Parameters<typeof runFMS>[0] = {
      // Station-assignment reply (0x19/0x1f): only for a station the field is
      // controlling. Joined stations get their slot. A station the field holds
      // out of a match — policy block, e-stop, or freeplay switched off by
      // staff — is assigned a slot too, so the DS stays under field control,
      // and the hold loop below keeps it disabled. Every other DS gets NO
      // reply and keeps its own Enable/Disable. (2026-09-15 to 10-04 a status-2
      // "not in match" reply was sent instead; it hid Enable on every DS 26.0 —
      // plans/csa-fms-control-status.md.) A duplicate laptop for a robot
      // another laptop is driving gets no reply either: it is held off the
      // robot's network anyway, and an assignment would lock it.
      // FMS_TCP_REPLY_STATIONS assigns a real slot for testing.
      resolveTeamSlot: (teamNumber, address) => {
        const station = stationOfDs(teamNumber, address);
        if (!station) return undefined;
        if (driveSessions.isDuplicateOn(station, address)) return undefined;
        // Nor does a laptop that isn't logged in to a robot that takes a login.
        if (driveSessions.isShutOut(address, teamNumber)) return undefined;
        const state = matchEngine.getState();
        const joined = state.stationStates[station]?.joined ?? false;
        if (!joined && !tcpReplyAll && !tcpReplyOptIn.has(station)) {
          // Held: do NOT hand local control back. Assign the station so the DS
          // stays under field control; the hold loop's disabled packets are
          // what actually refuse the enable while the team is out of a match.
          if (outOfMatchHoldReason(station)) return matchEngine.slotForStation(station);
          // Not in a match and not held: no reply, local control.
          return undefined;
        }
        // Alliance-aware slot so a blue-alliance DS is assigned a blue station
        // (which side of the field it shows), not the physical-port default,
        // even before the match starts and portToSlot is populated.
        return matchEngine.slotForStation(station);
      },
    };

    // `fms` outlives any one server: commands sent to it reach the running
    // server (if any), and the running server's events come out of it, so
    // everything below is wired once, not per server.
    const fms = new EventEmitter<FmsEvents>();
    let fmsServer: FmsServer | undefined;
    fms.on('disconnectDS', arg => fmsServer?.emit('disconnectDS', arg));
    fms.on('disconnectTeam', arg => fmsServer?.emit('disconnectTeam', arg));
    startFms = async () => {
      if (fmsServer) return;
      const server = await runFMS(fmsOptions);
      if (!server || fmsServer) {
        void server?.close();
        // No field control yet is normal (the trunk starts it again); anything
        // else is a port someone else holds, which may come free.
        if (!server && problems.has('fms-server')) setTimeout(() => void startFms(), 30_000).unref();
        return;
      }
      fmsServer = server;
      server.on('message', arg => fms.emit('message', arg));
      server.on('dsConnected', arg => fms.emit('dsConnected', arg));
      server.on('dsDisconnected', arg => fms.emit('dsDisconnected', arg));
      matchEngine.setUdpSocket(server.udpSocket);
    };
    stopFms = async () => {
      const server = fmsServer;
      if (!server) return;
      fmsServer = undefined;
      // The match engine sends from the FMS socket; give it its own back.
      matchEngine.setUdpSocket(dgram.createSocket('udp4'));
      await server.close();
      console.log('FMS server stopped');
    };
    void startFms();
    afterTrunkRebuild.push(() => void startFms());

    {
      // Robots the field holds out of a match — a blocked control system, an
      // e-stop, or the admin out-of-match switch turned off — stay under field
      // control: resolveTeamSlot above assigns them (so the DS cannot enable
      // locally) and this keeps a steady stream of disabled packets going,
      // which is what actually refuses the enable while they are out of a
      // match. The packet's game data tells the driver why on the DS itself.
      // In a match, matchEngine's enable gate handles policy blocks and
      // e-stops; the admin switch never applies to a joined station.
      // A flip in held state re-handshakes the DS so it picks up the new
      // answer (held vs local control) straight away.
      //
      // Self-heal: a DS that keeps streaming status to the field while the
      // field isn't controlling it still believes it is under FMS control
      // (Enable hidden). Drop its connection so it reconnects, gets no reply,
      // and returns to local control.
      const wasHeld = new Map<StationName, boolean>();
      const localSince = new Map<StationName, number>();
      const lastHeal = new Map<StationName, number>();
      setInterval(() => {
        const state = matchEngine.getState();
        const now = Date.now();
        for (const station of StationNameList) {
          const joined = state.stationStates[station]?.joined ?? false;
          const blocked = policyBlockReason(station) !== null;
          const eStopped = matchEngine.isEStopped(station);
          const held = blocked || eStopped || outOfMatchControlOff();
          const dsIp = driveSessions.laptopOn(station) ?? state.connectedStations[station]?.ip;
          if (held !== (wasHeld.get(station) ?? false)) {
            wasHeld.set(station, held);
            // A joined station's answer is its slot either way — don't bounce
            // its TCP session (possibly mid-match) for nothing.
            if (dsIp && !joined) {
              const why = blocked
                ? 'control system blocked'
                : eStopped
                  ? 'e-stopped, taking the DS under field control'
                  : held
                    ? 'freeplay held by staff'
                    : 'freeplay allowed';
              appInfo(`${station}: ${why} — re-handshaking DS ${dsIp}`);
              fms.emit('disconnectDS', { address: dsIp });
            }
          }
          if (held && !joined && dsIp) {
            // What the DS shows in its game data field. The 2027 DS reads at
            // most 8 characters, so it gets a shorter spelling.
            const ds2027 = matchEngine.dsProtocolFor(dsIp) === 'ds2027';
            const gameData = blocked
              ? 'Blocked'
              : eStopped
                ? matchEngine.isFieldEStopped()
                  ? ds2027
                    ? 'FieldES'
                    : 'Field E-Stop'
                  : 'E-Stop'
                : ds2027
                  ? 'AdminOff'
                  : 'Admin disabled';
            matchEngine.sendRawControlPacket(dsIp, station, [{ type: 'gameData', data: gameData }]);
          }
          const local = !joined && !held && !tcpReplyAll && !tcpReplyOptIn.has(station);
          if (!local) {
            localSince.delete(station);
            continue;
          }
          if (!localSince.has(station)) localSince.set(station, now);
          // Give a just-released DS time to notice its forced reconnect, then
          // look for a steady status stream (~2/s), not one stray packet.
          if (
            dsIp &&
            now - localSince.get(station)! > 6_000 &&
            now - (lastHeal.get(station) ?? 0) > 15_000 &&
            matchEngine.dsStatusCount(station, 3_000, now) >= 4
          ) {
            lastHeal.set(station, now);
            appWarn(
              `${station}: DS ${dsIp} still reports to the field while not in a match — ` +
                'dropping its connection so it returns to local control',
            );
            fms.emit('disconnectDS', { address: dsIp });
          }
        }
      }, 500).unref();

      // Joining a match hands the DS to the FMS: the 0x19 station-assignment
      // reply locks out local enable, and the join heartbeat keeps the robot
      // disabled until the match starts. Leaving reverses it — the next
      // handshake gets no reply and local control returns. But the DS only
      // handshakes when its TCP connection (re)opens, which can be minutes
      // away on a long-lived connection, so force a reconnect the moment a
      // station joins or leaves (also covers kick and post-match release).
      const prevJoined = new Map<StationName, boolean>();
      // Track alliance too: switching red<->blue while staying joined does not
      // change `joined`, but the DS must re-handshake to pick up the new
      // station colour promptly (else the 2027 DS can hold the old field side
      // until its next reconnect).
      const prevAlliance = new Map<StationName, string | null>();
      matchEngine.addStateListener(state => {
        for (const station of StationNameList) {
          const joined = state.stationStates[station]?.joined ?? false;
          const prev = prevJoined.get(station) ?? false;
          const alliance = state.stationStates[station]?.alliance ?? null;
          const prevAll = prevAlliance.get(station) ?? null;
          const joinedChanged = joined !== prev;
          // A colour change on an already-joined station (no join/leave edge).
          const allianceChanged = joined && prev && alliance !== prevAll;
          prevJoined.set(station, joined);
          prevAlliance.set(station, alliance);
          if (!joinedChanged && !allianceChanged) continue;
          const dsIp = driveSessions.laptopOn(station) ?? state.connectedStations[station]?.ip;
          const edge = joinedChanged ? (joined ? 'joined' : 'left') : `changed to ${alliance}`;
          if (dsIp) {
            appInfo(
              joinedChanged
                ? joined
                  ? `${station} joined — handing DS ${dsIp} to FMS control (disabled until match start)`
                  : `${station} left — releasing DS ${dsIp} back to local control`
                : `${station} changed to ${alliance} — re-handshaking DS ${dsIp} so it gets the new field side`,
            );
            fms.emit('disconnectDS', { address: dsIp });
          }
          // The station may have no DS address on record (the team was just
          // moved here, or its drive session was cleared) while the DS still
          // holds a session with an old assignment — so also close by team
          // number. A no-op for the socket disconnectDS just closed. Not for
          // a team on two stations whose DS is known: that would also kick
          // the laptop driving the team's other robot.
          const team = state.stationStates[station]?.teamNumber;
          if (team && !(dsIp && radioManager.isTeamDuplicated(team))) {
            fms.emit('disconnectTeam', { teamNumber: team, reason: `${station} ${edge}` });
          }
        }
      });

      // A team moved to another station (or released from one) keeps its DS
      // session, and with it the old station's assignment, until the TCP
      // connection drops. Close it so the next handshake resolves against
      // the new config — 4159 sat out match 64 (2026-09-27) on a stale one.
      const stationByTeam = () => {
        const map = new Map<number, StationName>();
        for (const station of StationNameList) {
          const team = radioManager.getTeamForStation(station);
          if (team !== null) map.set(team, station);
        }
        return map;
      };
      let prevStationByTeam = stationByTeam();
      radioManager.addConfigChangeListener(() => {
        const now = stationByTeam();
        for (const [team, was] of prevStationByTeam) {
          const is = now.get(team);
          if (is === was) continue;
          fms.emit('disconnectTeam', {
            teamNumber: team,
            reason: is ? `team moved from ${was} to ${is}` : `team released from ${was}`,
          });
        }
        prevStationByTeam = now;
      });

      fms.on('dsConnected', ({ address }) => driveSessions.heard(address));
      // Sessions and duplicate blocks survive a TCP drop (the DS flaps every
      // ~6 s out of a match); both end when the laptop goes quiet.
      fms.on('dsDisconnected', ({ address }) => driveSessions.disconnected(address));

      // End sessions whose laptop went quiet (DS_STALE_TIMEOUT_MS), re-sync the
      // kernel rules, and keep the UI's timeout countdown fresh. A laptop swap
      // needs no button: close the old DS, and the new one takes over ~20 s later.
      stationDrivenBy = (laptop, team) => driveSessions.stationDrivenBy(laptop, team);
      robotLinkWatch = new RobotLinkWatch({
        laptopOn: station => driveSessions.laptopOn(station),
        capturing: () => robotPacketCapture?.isRunning() ?? false,
        info: appInfo,
        warn: appWarn,
        now: () => Date.now(),
      });

      setInterval(() => {
        driveSessions.sweep();
        broadcastDriveSessionState();
        robotLinkWatch?.check();
      }, 5_000);

      // Track which stations have already had checks triggered this session,
      // so we don't re-run on every DS UDP heartbeat.
      const checksTriggered = new Set<StationName>();
      // Track radio link state per station — trigger checks when a robot links
      const wasLinked = new Map<StationName, boolean>();

      radioManager.addStatusListener(entry => {
        if (!entry.radioUpdate) return;
        for (const station of StationNameList) {
          const details = entry.radioUpdate.stationStatuses[station];
          const linked = details?.isLinked ?? false;
          const prev = wasLinked.get(station) ?? false;
          wasLinked.set(station, linked);
          if (linked && !prev && !checksTriggered.has(station)) {
            const team = radioManager.getTeamForStation(station);
            if (team) {
              checksTriggered.add(station);
              checksRetryCount.delete(station);
              // Small delay — let the robot finish connecting
              setTimeout(() => triggerTeamChecks(station, team), 3000);
            }
          }
        }
      });

      radioManager.addConfigChangeListener(() => {
        for (const station of StationNameList) {
          if (radioManager.getTeamForStation(station) === null) {
            checksTriggered.delete(station);
            wasLinked.delete(station);
          }
        }
      });

      fms.on('message', msg => {
        // A laptop that may not reach the robot knows nothing about it: what
        // it reports would stand in for the robot's own. Its stops still count,
        // as they do from any page.
        const shutOut = driveSessions.isShutOut(
          msg.address.replace(/^::ffff:/, ''),
          'teamNumber' in msg.data ? msg.data.teamNumber : undefined,
        );

        // Route telemetry to stations via WebSocket
        if (!shutOut) telemetryManager.processFmsEvent(msg);

        // Respect DS disable/e-stop from UDP heartbeats.
        // The team must always be able to disable their robot.
        if ('BatteryVoltage' in msg.data) {
          const udp = msg.data as import('./fmsServer.js').UdpMessage;
          const station = stationOfDs(udp.teamNumber, msg.address.replace(/^::ffff:/, ''));
          if (station && (!shutOut || udp.status.EStop || udp.status.AStop)) {
            matchEngine.dsReportedStatus(
              station,
              udp.status.enabled,
              udp.status.EStop,
              udp.status.AStop,
              udp.rawStatus,
              udp.status.robotComms,
            );
            if (!shutOut) stationChecks.noteDsStatus(station, udp.status.robotComms, udp.BatteryVoltage);
          }
        }

        // Telemetry-only TCP messages (e.g. 0x16 log data) carry no team
        // number but still prove the DS is alive. Without this, a DS that
        // holds one long TCP connection (0x18 is only sent at connect) gets
        // stale-swept after 20s and the field silently stops sending it
        // match control packets (2026-07-17: 5940's auto never enabled).
        if (!('teamNumber' in msg.data)) driveSessions.heard(msg.address.replace(/^::ffff:/, ''));

        // Auto-discover DS addresses and set up drive sessions.
        // Match on any message carrying teamNumber — TCP 0x18/0x1e and UDP all do.
        if ('teamNumber' in msg.data) {
          const { teamNumber } = msg.data;
          // TCP remoteAddress may be IPv6-mapped (::ffff:10.x.x.x) — normalize to plain IPv4
          const address = msg.address.replace(/^::ffff:/, '');

          // Learn where to send control packets: the 2027 DS (SystemCore) names
          // its own UDP port in every handshake; the legacy NI DS uses 1121.
          if ('type' in msg.data) {
            if (msg.data.type === 0x1e) matchEngine.setDsEndpoint(address, 'ds2027', msg.data.udpPort);
            else if (msg.data.type === 0x18) matchEngine.setDsEndpoint(address, 'legacy', UdpSendPort);
          }

          // Ignore connections from team subnets — these are devices on the robot
          // network (roboRIO, coprocessors), not Driver Stations. A laptop drives
          // its team's robot wherever that robot is; two robots of one team wait
          // for the Drive button.
          isTeamSubnetAddress(address)
            .then(isRobotNetwork => {
              if (!isRobotNetwork) driveSessions.heard(address, teamNumber);
            })
            .catch(err => console.error('DS processing error:', err));
        }
      });

      // Drive sessions persist across DS TCP reconnects (the DS flaps every ~6s
      // when no match is running) and end when the laptop goes quiet or its
      // robot leaves the field.
    }
  }

  // Broadcast iptables forwarding counters and mDNS activity to all clients every 5 seconds
  {
    let latestNetworkStats: Awaited<ReturnType<typeof buildNetworkStats>> | null = null;
    let latestMdnsActivity: ReturnType<MdnsReflector['getActivity']> | null = null;

    async function refreshNetworkStats() {
      try {
        if (vlanInterface) {
          latestNetworkStats = await buildNetworkStats(networkBackend(), IPTABLES_COMMENT_PREFIX);
          broadcast(latestNetworkStats);
        }
      } catch (err) {
        console.error('Error polling network stats:', err);
      }
      if (mdnsReflector) {
        latestMdnsActivity = mdnsReflector.getActivity();
        // mDNS requesters are guest-network hosts — resolve their names too
        for (const activity of Object.values(latestMdnsActivity.stations)) {
          for (const entry of activity.recentNames) {
            if (entry.requester) hostnameResolver.track(entry.requester);
          }
        }
        broadcast(latestMdnsActivity);
      }
    }

    // Send cached stats immediately when a new client connects (not public)
    onFieldClient(ws => {
      if (latestNetworkStats) ws.send(JSON.stringify(latestNetworkStats));
      if (latestMdnsActivity) ws.send(JSON.stringify(latestMdnsActivity));
    });

    // Fetch immediately so first clients don't wait 5s
    refreshNetworkStats();
    setInterval(refreshNetworkStats, 5000);
  }

  // ── Trunk interface changes (setup wizard) ─────────────────────────
  //
  // Saving a different trunk interface rebuilds the field network in place:
  // stop what runs on the trunk, tear the old one down, bring the new one
  // up, start everything again and re-commit the stations. Every robot's
  // network drops while that happens, so it never runs during a match — it
  // waits for the match to end. One rebuild at a time.

  /** The settings the field network was last built for (whether or not that
   *  worked — trunkProblem says). */
  type TrunkTarget = { trunk: string | undefined; fieldControl: string | undefined };
  let trunkTarget: TrunkTarget = { trunk: startupTrunk, fieldControl: startupFieldControl };
  const sameTarget = (a: TrunkTarget, b: TrunkTarget) => a.trunk === b.trunk && a.fieldControl === b.fieldControl;
  let trunkRebuild: Promise<void> = Promise.resolve();
  let trunkWaitingForMatch = false;

  const rebuildTrunk = async ({ trunk: next, fieldControl }: TrunkTarget) => {
    const previous = vlanInterface;
    if (previous !== next) {
      appInfo(`Trunk interface: ${previous ?? 'none'} → ${next ?? 'none'} — rebuilding the field network`);
    } else if (fieldControlInterface !== fieldControl) {
      appInfo(
        `Field-control interface: ${fieldControlInterface ?? previous ?? 'none'} → ${fieldControl ?? next ?? 'none'} — rebuilding the field network`,
      );
    }
    stopPacketCapture();
    stopMdnsReflector();
    if (previous) {
      // 10.0.100.5 is about to go; the server comes back with the new trunk.
      await stopFms();
      await portBridgeManager?.cleanupPortInterfaces();
      await tearDownTrunk(previous, { fieldControl: fieldControlInterface });
    }
    fieldControlInterface = undefined;
    vlanInterface = undefined;
    radioManager.setManagementInterface(undefined);
    portBridgeManager?.setPhysicalInterface(undefined);
    if (!next) {
      trunkProblem = null;
      appInfo('Field network stopped: no trunk interface is set');
      return;
    }
    const result = await bringUpTrunk(next, { keepNetwork: false, fieldControl });
    // Whatever bringUpTrunk got to, the next teardown cleans it up.
    fieldControlInterface = fieldControl;
    if (!result.ok) {
      // Said once per distinct reason; the retry below keeps trying quietly.
      if (result.reason !== trunkProblem) appError(`Field network not started on ${next}: ${result.reason}`);
      trunkProblem = result.reason;
      return;
    }
    trunkProblem = null;
    vlanInterface = next;
    radioManager.setManagementInterface(next);
    portBridgeManager?.setPhysicalInterface(next);
    startPacketCapture();
    startMdnsReflector();
    for (const fn of afterTrunkRebuild) fn();
    appInfo(`Field network running on ${next}`);
    // Put the stations back on the new trunk. A radio that won't take the
    // push is a radio problem, not a trunk one — the config sync check keeps
    // retrying it.
    await radioManager.commitConfiguration().catch(err => {
      appError(
        `Field network is up on ${next}, but pushing the stations to the radio failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  };

  const queueTrunkRebuild = (next: TrunkTarget) => {
    trunkTarget = next;
    trunkRebuild = trunkRebuild
      .then(() => rebuildTrunk(next))
      .catch(err => {
        trunkProblem = err instanceof Error ? err.message : String(err);
        appError(`Rebuilding the field network failed: ${trunkProblem}`);
      });
  };

  /** The settings changed (any of them): rebuild if the trunk or the
   *  field-control interface is different. */
  const applyTrunkSetting = () => {
    const next: TrunkTarget = { trunk: trunkSetting(), fieldControl: fieldControlSetting() };
    if (sameTarget(next, trunkTarget) && !trunkWaitingForMatch) return;
    if (matchEngine.isMatchActive()) {
      if (!trunkWaitingForMatch) appWarn('The field network change waits until the match ends');
      trunkWaitingForMatch = true;
      return;
    }
    trunkWaitingForMatch = false;
    if (!sameTarget(next, trunkTarget)) queueTrunkRebuild(next);
  };
  setupConfigStore.addListener(applyTrunkSetting);
  matchEngine.addStateListener(() => {
    if (trunkWaitingForMatch && !matchEngine.isMatchActive()) applyTrunkSetting();
  });
  // A trunk that couldn't come up (a tool missing, the NIC not there yet)
  // comes up on its own once the problem is fixed — no restart, no re-save.
  setInterval(() => {
    if (trunkProblem && trunkTarget.trunk && !vlanInterface && !matchEngine.isMatchActive()) {
      queueTrunkRebuild(trunkTarget);
    }
  }, 30_000);

  // Shutdown signal handlers
  {
    const fullCleanup = () => {
      cameraRelay.stop();
      mdnsLookupLog.stop();
      robotTestMonitor?.stop();
      stationTestManager?.stopAll();
      robotPacketCapture?.stop();
      stopAllDHCP();
      if (!vlanInterface) process.exit(0);
      console.log('Cleaning up network rules...');
      teamLock.stop();
      Promise.all([flushManagedNetworkState(), cleanupAllPreferences()]).then(
        () => process.exit(0),
        err => {
          console.error('Error during cleanup:', err);
          process.exit(1);
        },
      );
    };

    // SIGHUP (systemctl reload): exit without touching network state. systemd will
    // write /run/pfms-keep-network before sending SIGHUP, so the next startup skips
    // the iptables flush and restores routing preferences from the kernel.
    const gracefulExit = () => {
      robotTestMonitor?.stop();
      stationTestManager?.stopAll();
      robotPacketCapture?.stop();
      stopAllDHCP();
      console.log('Graceful exit: network rules preserved.');
      process.exit(0);
    };

    process.on('SIGTERM', fullCleanup);
    process.on('SIGINT', fullCleanup);
    process.on('SIGHUP', gracefulExit);
  }

  // After a graceful restart, restore in-memory state from the kernel so it
  // stays in sync with rules that were left in place.
  if (vlanInterface && KeepNetwork) {
    // Tell networkManager which teams are already configured so future config
    // changes properly tear down old routes and iptables rules, and put right
    // a bridge that doesn't match the config.
    radioManager
      .recoverLostCommit()
      .catch(err => appWarn(`Could not check the bridges: ${(err as Error).message}`))
      .finally(() => void teamLock.activate());
    // Rules written by an older pFMS: bring the bridges' NAT up to date.
    void migrateAllBridgeNat(s => radioManager.getTeamForStation(s));
    radioManager
      .removeStaleInternetRules()
      .catch(err => appWarn(`Could not check the internet rules: ${(err as Error).message}`));
  }
})();
