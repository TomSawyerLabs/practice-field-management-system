import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Container from '@mui/material/Container';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import Chip from '@mui/material/Chip';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WifiIcon from '@mui/icons-material/Wifi';
import { alpha } from '@mui/material/styles';
import { TeamAvatar } from './TeamAvatar';
import {
  useLatest,
  useQueueState,
  useSetupConfig,
  useMatchState,
  useDriveSessionState,
  useSavedTeams,
  sendNewConfig,
  sendSaveTeam,
  sendEnableSavedRobot,
  sendSetRobotAutoConnect,
  sendInternetToggle,
  useLatestTelemetry,
  useNetworkStats,
  useSubnetScan,
  useMdnsActivity,
  usePendingCommitState,
  sendCancelStationChange,
  sendLeaveWifiLine,
  sendDrive,
  sendRoutePreference,
  useMyDriveStation,
  useRoutePreferenceState,
  useTeamAuthStatus,
  usePortBridgeState,
  sendPortBridge,
  useRobotWifiScan,
  useTeamCheckResults,
  sendRobotWifiTest,
  useSixGhzWatch,
  useRobotDropouts,
  getServerTime,
  sendStationClearEmptyMatch,
  serverToBrowserTime,
  useTeamsFiledTogether,
  useTimelineBackfill,
} from '../hooks/useBackend';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import { holdReasonText, fullFieldText, DEFERRED_TEXT_TEAM, teamOfSsid } from './PendingRadioChanges';
import {
  broadcastsForTeam,
  describeNameForTeam,
  describeStallForTeam,
  robotRowWifi,
  type RobotRowWifi,
  stallsForTeam,
  suffixOf,
} from '../utils/robotWifi';
import { clashesForTeam, describeClashForTeam, isSixGhzWatching } from '../utils/sixGhzWatch';
import { describeDropoutRow, describeDropoutsForTeam } from '../utils/robotDropouts';
import { FreeplayControl, FreeplayStopButton, MatchPanelForControl } from './MatchPanel';
import { TeamLinkCard } from './TeamLinkCard';
import { QueueBanner } from './QueueBanner';
import { RobotEStopBanner, StopPressNotes, TeamEStopBanner } from './FieldEStop';
import { NudgeSettings } from './NudgeSettings';
import { TeamLoginBanner, TeamLoginChip, TeamPasswordCard } from './TeamLogin';
import { MatchVideoCard } from './MatchVideoCard';
import { LaptopWifiCheck } from './LaptopWifiCheck';
import { TeamChecksTab, teamChecksDotColor } from './TeamChecksTab';
import { StationNetworkCard } from './StationNetworkCard';
import { HostDisplay } from './HostDisplay';
import { useReconfigProgress } from '../hooks/useReconfigProgress';
import { StationName, StationNameList, SavedTeamClientConfig, PortConfig, isStandInTeam } from '../../../src/types';
import { createHash } from './cryptoUtils';
import { TimelineChart } from './TimelineChart';
import { startLiveTimeline } from '../timeline/live';
import { CopyToClipboard } from './CopyToClipboard';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import PublicIcon from '@mui/icons-material/Public';
import PublicOffIcon from '@mui/icons-material/PublicOff';
import InputAdornment from '@mui/material/InputAdornment';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import TableHead from '@mui/material/TableHead';
import Alert from '@mui/material/Alert';
import {
  formatBytes,
  describeIp,
  formatAge,
  hostTeamsInEffect,
  idleReleaseMinutes,
  robotNameOf,
} from '../../../src/utils';
import { parkedHostStations } from '../utils/fieldIssues';

// Helper function to format numbers with thin space as thousands separator
function formatNumberWithThinSpace(num: number | undefined): string {
  if (num === undefined) return '';
  return num.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

/** What a station will hold once everything waiting has gone through. A
 *  held request (applied when the match is over or staff apply it) or a
 *  change waiting for robots to be disabled beats what the radio reports
 *  right now. `ssid` null = the station is, or is about to be, empty. */
type ProjectedStation = {
  ssid: string | null;
  pending: 'held' | 'deferred' | null;
  /** A robot queued to leave because the match ended. The station counts
   *  as free for newcomers, but it is still this robot's team's until staff
   *  apply — joining the next match keeps it. */
  leaving?: string;
};

function useProjectedStations(): Record<StationName, ProjectedStation> {
  const latest = useLatest();
  const pending = usePendingCommitState();

  return useMemo(() => {
    const radio = latest?.radioUpdate?.stationStatuses;
    const result = {} as Record<StationName, ProjectedStation>;
    for (const station of StationNameList) {
      const held = pending.stagedChanges?.[station];
      const deferred = pending.deferredChanges?.[station];
      if (held !== undefined) {
        const onRadio = radio?.[station]?.ssid || undefined;
        const leaving =
          held === null &&
          onRadio &&
          pending.changes?.some(c => c.kind === 'release' && c.reason === 'postMatch' && c.ssid === onRadio)
            ? onRadio
            : undefined;
        result[station] = { ssid: held?.ssid ?? null, pending: 'held', leaving };
      } else if (deferred !== undefined) result[station] = { ssid: deferred?.ssid ?? null, pending: 'deferred' };
      else result[station] = { ssid: radio?.[station]?.ssid || null, pending: null };
    }
    return result;
  }, [latest, pending]);
}

/**
 * Every SSID that is on the field, or on its way there, across ALL stations.
 * Returns a Map of ssid → stationName so callers can find which station owns an SSID.
 */
function useAllActiveSSIDs(): Map<string, StationName> {
  const projected = useProjectedStations();

  return useMemo(() => {
    const ssids = new Map<string, StationName>();
    for (const station of StationNameList) {
      const { ssid } = projected[station];
      if (ssid) ssids.set(ssid, station);
    }
    return ssids;
  }, [projected]);
}

/**
 * Every station that belongs (or is about to belong) to a team's robots.
 * Returns a Map of ssid → stationName. A station whose robot is on its way
 * off the field is not included.
 */
function useStationsForTeam(teamNumber: number): Map<string, StationName> {
  const projected = useProjectedStations();

  return useMemo(() => {
    const result = new Map<string, StationName>();
    for (const station of StationNameList) {
      const { ssid, leaving } = projected[station];
      const own = ssid ?? leaving; // a robot the match end queued to leave is still the team's to keep
      if (own && teamOfSsid(own) === teamNumber) result.set(own, station);
    }
    return result;
  }, [projected, teamNumber]);
}

/** The first station that is empty, or about to be, once everything waiting
 *  has gone through. Null when the field is full. */
function useFindAvailableStation(): StationName | null {
  const projected = useProjectedStations();

  return useMemo(() => {
    for (const station of StationNameList) {
      if (projected[station].ssid === null) return station;
    }
    return null;
  }, [projected]);
}

/** What a team sees when the field is full. Teams never pick whose robot to
 *  bump: Enable Robot puts theirs in line, and it joins when a robot leaves —
 *  its team releases it, staff do, or pFMS releases one that has been off the
 *  Wi-Fi too long (idleReleaseMinutes). Parked host robots are named, since a
 *  full field otherwise looks like that many teams practicing. */
function FieldFullAlert() {
  const latest = useLatest();
  const setupConfig = useSetupConfig();
  const queue = useQueueState();
  const settings = setupConfig?.config.settings ?? {};
  const parked = parkedHostStations(latest, hostTeamsInEffect(settings, queue)).length;
  const minutes = idleReleaseMinutes(settings);
  return (
    <Alert severity="warning" sx={{ mb: 2 }}>
      The field is full ({StationNameList.length} robots
      {parked > 0 && `, ${parked} of them the host team's, parked and not running`}). Press Enable Robot to get in line:
      your robot joins as soon as one leaves
      {minutes > 0 && `, and pFMS makes room by releasing a robot that has been off the field Wi-Fi for ${minutes} min`}
      . Field staff can also make room.
    </Alert>
  );
}

/** This team's robots that pFMS took off the field in the last hour to make
 *  room for a waiting team: said once, so the team isn't left wondering
 *  where its Wi-Fi went. */
function IdleReleaseNotice({ teamNumber, activeSsids }: { teamNumber: number; activeSsids: Set<string> }) {
  const pending = usePendingCommitState();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const mine = (pending.idleReleases ?? []).filter(
    r => teamOfSsid(r.ssid) === teamNumber && !activeSsids.has(r.ssid) && !dismissed.has(`${r.ssid}@${r.at}`),
  );
  if (mine.length === 0) return null;
  return (
    <>
      {mine.map(r => (
        <Alert
          key={`${r.ssid}@${r.at}`}
          severity="info"
          sx={{ mb: 2 }}
          onClose={() => setDismissed(prev => new Set(prev).add(`${r.ssid}@${r.at}`))}
        >
          {r.ssid} was taken off the field at{' '}
          {new Date(serverToBrowserTime(r.at)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: it had
          been off the field Wi-Fi for {Math.round(r.offlineMs / 60_000)} min and another team was waiting for a slot.
          Press Enable Robot to bring it back.
        </Alert>
      ))}
    </>
  );
}

type RobotPending =
  | {
      kind: 'held-enable' | 'held-release' | 'deferred-enable' | 'deferred-release';
      station: StationName;
    }
  | { kind: 'in-line'; station: null }
  | null;

/** Whether this robot has a request in flight, and which way it is going:
 *  held (a match exists / staff hold), deferred (robots are enabled), or in
 *  line for a full field. */
function useRobotPending(ssid: string): RobotPending {
  const latest = useLatest();
  const pending = usePendingCommitState();

  return useMemo(() => {
    if (pending.changes?.some(c => c.kind === 'enable' && c.ssid === ssid && c.station === null)) {
      return { kind: 'in-line', station: null };
    }
    const radio = latest?.radioUpdate?.stationStatuses;
    for (const station of StationNameList) {
      const onRadio = radio?.[station]?.ssid === ssid;
      const held = pending.stagedChanges?.[station];
      if (held !== undefined) {
        if (held?.ssid === ssid) return { kind: 'held-enable', station };
        if (held === null && onRadio) return { kind: 'held-release', station };
        continue;
      }
      const deferred = pending.deferredChanges?.[station];
      if (deferred !== undefined) {
        if (deferred?.ssid === ssid && !onRadio) return { kind: 'deferred-enable', station };
        if (deferred === null && onRadio) return { kind: 'deferred-release', station };
      }
    }
    return null;
  }, [latest, pending, ssid]);
}

/** The team page's tabs, in display order. The id is also the URL hash. */
const CONTROL_TABS = [
  { id: 'robots', label: 'Robots', needsRobot: false },
  { id: 'radio', label: 'Radio', needsRobot: true },
  { id: 'equipment', label: 'Equipment', needsRobot: true },
  // Open without a robot too: it holds the laptop's own Wi-Fi check
  { id: 'network', label: 'Network', needsRobot: false },
  { id: 'video', label: 'Video', needsRobot: false },
] as const;
type ControlTab = (typeof CONTROL_TABS)[number]['id'];

function tabFromHash(): ControlTab | null {
  const hash = window.location.hash.slice(1);
  return CONTROL_TABS.find(t => t.id === hash)?.id ?? null;
}

/**
 * The main control page component.
 * URL: /<ssid>#<tab>
 *
 * Shows a robot management dashboard for a single team. Alerts and the match
 * panel (with its stop buttons) are always on screen; everything else is split
 * into tabs:
 * - Robots: saved robot configs, enable/release, add robot, verify passphrase
 * - Radio: the selected robot's radio status, charts or tables
 * - Equipment: the selected robot's equipment check results
 * - Network: port bridging and network diagnostics, and the laptop Wi-Fi check
 * - Video: match and practice recordings
 *
 * Each DS laptop opens /<ssid> for the specific robot it drives.
 * Selecting a different robot or tab updates the URL via replaceState.
 */
export function ControlPage({ teamNumber, selectedSsid }: { teamNumber: number; selectedSsid: string }) {
  const [currentSsid, setCurrentSsid] = useState(selectedSsid);
  // Whose login this page's settings need: a linked spare's team's.
  const loginTeam = useTeamsFiledTogether(teamNumber)[0] ?? teamNumber;
  const latest = useLatest();

  // Collect chart data from the page root, so the chart is already full
  // when the Radio tab is opened — starting from what the server kept of the
  // team's robots before this page was.
  useEffect(startLiveTimeline, []);
  useTimelineBackfill(teamNumber);

  // Radio card toggles live here so they survive switching tabs.
  const [chartMode, setChartMode] = useState(true);
  const [internetAccess, setInternetAccess] = useState<Partial<Record<StationName, boolean>>>({});

  // All active stations for this team
  const activeStations = useStationsForTeam(teamNumber);
  const availableStation = useFindAvailableStation();

  // Server-side saved team configs: the server sends only this team's
  const savedTeams = useSavedTeams({ team: teamNumber });
  const teamConfigs = useMemo(() => {
    if (!savedTeams) return [];
    return savedTeams.teams.filter(t => {
      const num = parseInt(t.ssid.split('-', 2)[0]);
      return num === teamNumber;
    });
  }, [savedTeams, teamNumber]);

  // Which robot the page shows (and the URL names).
  const showRobot = useCallback((ssid: string) => {
    setCurrentSsid(ssid);
    window.history.replaceState(null, '', `/${encodeURIComponent(ssid)}${window.location.hash}`);
  }, []);

  // Select: picking a robot also puts this device on that robot's network
  // (its traffic to the team subnet and its .local lookups go there; see the
  // effect below). It does not drive: Drive is for a Driver Station laptop.
  // Disconnect turns Select's routing off until a robot is picked again.
  const [selectRoutes, setSelectRoutes] = useState(true);
  const handleSelectRobot = useCallback(
    (ssid: string) => {
      setSelectRoutes(true);
      showRobot(ssid);
    },
    [showRobot],
  );

  // Auto-select: if the current SSID is not active but another robot for this team is,
  // switch to the first active one.
  useEffect(() => {
    if (activeStations.has(currentSsid)) return;
    if (activeStations.size > 0) {
      const firstSsid = activeStations.keys().next().value as string;
      showRobot(firstSsid);
    }
  }, [activeStations, currentSsid, showRobot]);

  const selectedStation = activeStations.get(currentSsid) ?? null;
  // The team's other robot on the field, for the Radio tab's chart to lay
  // over the selected one.
  const otherRobot = useMemo(() => {
    for (const [ssid, station] of activeStations) {
      if (ssid !== currentSsid) return { station, name: robotNameOf(ssid) };
    }
    return null;
  }, [activeStations, currentSsid]);

  // Route preference: which robot this device's traffic (and .local lookups)
  // goes to. Driving is separate — a drive session for this laptop, which
  // also brings the robot's replies back to it. Only that is "Driving".
  const routeState = useRoutePreferenceState();
  const routePreference = routeState?.preference ?? null;
  /** Its traffic would go there, but only the team's logged-in laptops get in. */
  const routeShutOut = !!routePreference && !!routeState?.shutOut?.includes(routePreference);
  const drivenStation = useMyDriveStation();
  const isMultiRobot = activeStations.size >= 2;

  const ssidOn = useCallback(
    (station: StationName | null) => {
      if (!station) return null;
      for (const [ssid, s] of activeStations) if (s === station) return ssid;
      return null;
    },
    [activeStations],
  );
  const drivenSsid = useMemo(() => ssidOn(drivenStation), [ssidOn, drivenStation]);
  const routedSsid = useMemo(() => ssidOn(routePreference), [ssidOn, routePreference]);

  // Select: route this device to the selected robot, so a laptop that isn't
  // a Driver Station (programming laptop, phone) reaches that robot and its
  // .local names. Not while it drives a robot: Drive routes it to that one.
  // Asked once per selection, so a route the server doesn't take isn't
  // re-sent on every update.
  const selectRequested = useRef<StationName | null>(null);
  useEffect(() => {
    if (!selectRoutes || routeState === null || !selectedStation || drivenStation) return;
    if (routePreference === selectedStation) {
      selectRequested.current = selectedStation;
      return;
    }
    if (selectRequested.current === selectedStation) return;
    selectRequested.current = selectedStation;
    sendRoutePreference(selectedStation);
  }, [selectRoutes, routeState, routePreference, selectedStation, drivenStation]);
  const disconnect = () => {
    setSelectRoutes(false);
    selectRequested.current = null;
    sendRoutePreference(null);
  };

  // Tab: the URL hash if it names one, else picked once the field state first
  // arrives — Radio when a robot is already on the field, Robots otherwise.
  // Picked once, not live, so enabling a robot doesn't yank the team off the
  // Robots tab while its Wi-Fi is still coming up.
  const [tabChoice, setTabChoice] = useState<ControlTab | null>(tabFromHash);
  useEffect(() => {
    if (tabChoice || !latest) return;
    setTabChoice(activeStations.size > 0 ? 'radio' : 'robots');
  }, [tabChoice, latest, activeStations]);
  const selectTab = (tab: ControlTab) => {
    setTabChoice(tab);
    window.history.replaceState(null, '', `#${tab}`);
  };
  // Radio and Network describe the selected robot — without one on the field
  // they're disabled, so fall back to Robots.
  const tab: ControlTab =
    tabChoice && !(CONTROL_TABS.find(t => t.id === tabChoice)!.needsRobot && !selectedStation) ? tabChoice : 'robots';
  const selectedLinked = selectedStation ? !!latest?.radioUpdate?.stationStatuses[selectedStation]?.isLinked : false;
  const checkResults = useTeamCheckResults(selectedStation);

  // While the radio reconfigures every robot drops off. Point the team at
  // the Radio tab's dot, which turns green when theirs is back.
  const { isConfiguring } = useReconfigProgress();
  const radioCallout = isConfiguring && !!selectedStation;

  // Status dots on the tabs, so a dropped link or an equipment problem shows from any tab
  const tabDot = (id: ControlTab): string | null => {
    if (!selectedStation) return null;
    if (id === 'radio') return selectedLinked ? 'success.main' : 'warning.main';
    if (id === 'equipment') return teamChecksDotColor(checkResults);
    return null;
  };

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 2 }}>
        <TeamAvatar teamNumber={teamNumber} size={40} />
        <Typography variant="h4" sx={{ fontWeight: 700 }}>
          Team {teamNumber}
        </Typography>
        <TeamLoginChip team={loginTeam} />
        {selectedStation && (
          <Box sx={{ ml: 'auto' }}>
            <FreeplayStopButton station={selectedStation} />
          </Box>
        )}
      </Box>

      {/* E-STOPPED, and why: the field E-Stop (shown to every team) or this
          robot's own e-stop. Above everything, so it can't be missed. */}
      <TeamEStopBanner station={selectedStation ?? undefined} />
      {selectedStation && <StopPressNotes station={selectedStation} />}
      {[...activeStations]
        .filter(([, station]) => station !== selectedStation)
        .map(([ssid, station]) => (
          <RobotEStopBanner key={ssid} station={station} robot={ssid} />
        ))}

      {/* A spare robot running as 99xx: which team it's for today */}
      <TeamLinkCard teamNumber={teamNumber} />

      {/* Where this team stands in the match queue, or "Play next" when the line is open */}
      <QueueBanner teamNumber={teamNumber} />

      {/* A team with a password: its settings need this device logged in.
          A 99xx spare linked today uses its team's login. */}
      <TeamLoginBanner team={loginTeam} />

      {/* What this laptop drives, or which robot its traffic goes to */}
      {drivenSsid ? (
        <Alert
          severity={drivenSsid === currentSsid ? 'success' : 'warning'}
          sx={{ mb: 2, '& .MuiAlert-message': { width: '100%' } }}
          action={
            <Button color="inherit" size="small" onClick={() => sendDrive(null)}>
              Stop driving
            </Button>
          }
        >
          This laptop drives <strong>{drivenSsid}</strong>.
          {drivenSsid !== currentSsid && ` To drive ${currentSsid} instead, click its Drive button below.`}
        </Alert>
      ) : (
        routePreference &&
        !routeShutOut &&
        activeStations.size > 0 && (
          <Alert
            severity={isMultiRobot ? 'info' : 'success'}
            sx={{ mb: 2, '& .MuiAlert-message': { width: '100%' } }}
            action={
              <Button color="inherit" size="small" onClick={disconnect}>
                Disconnect
              </Button>
            }
          >
            This device is on <strong>{routedSsid ?? routePreference}</strong>&apos;s network.
            {isMultiRobot &&
              ' Select another robot below to switch. A Driver Station laptop uses Drive on the robot it runs instead.'}
          </Alert>
        )
      )}

      {/* Always on screen, whatever the tab: alerts, and the match panel with
          its stop buttons (which also keeps the match pop-out window alive). */}
      {selectedStation && (
        <>
          <StationAlerts station={selectedStation} loginTeam={loginTeam} />
          <FreeplayControl station={selectedStation} />
          <MatchPanelForControl station={selectedStation} ssid={currentSsid} />
        </>
      )}

      <Tabs
        value={tab}
        onChange={(_, v: ControlTab) => selectTab(v)}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        {CONTROL_TABS.map(t => (
          <Tab
            key={t.id}
            value={t.id}
            label={
              t.id === 'radio' ? (
                <Tooltip
                  open={radioCallout}
                  arrow
                  placement="top"
                  slotProps={{ popper: { sx: { zIndex: 'appBar' } } }}
                  title={
                    <Box onClick={() => selectTab('radio')} sx={{ cursor: 'pointer', fontSize: '0.8rem', p: 0.25 }}>
                      👀 Watch here: this dot turns green when your robot is on the field Wi-Fi
                    </Box>
                  }
                >
                  <span>{t.label}</span>
                </Tooltip>
              ) : (
                t.label
              )
            }
            disabled={t.needsRobot && !selectedStation}
            icon={(() => {
              const dot = tabDot(t.id);
              return dot ? (
                <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: dot }} />
              ) : undefined;
            })()}
            iconPosition="end"
            sx={{ minHeight: 48, flexGrow: 1 }}
          />
        ))}
      </Tabs>

      {tab === 'robots' && (
        <>
          <RobotList
            teamNumber={teamNumber}
            teamConfigs={teamConfigs}
            activeStations={activeStations}
            availableStation={availableStation}
            selectedSsid={currentSsid}
            onSelectRobot={handleSelectRobot}
            drivenStation={drivenStation}
            routedStation={routeShutOut ? null : routePreference}
            isMultiRobot={isMultiRobot}
          />
          {activeStations.size === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
              No robots on the field yet. Enable a robot&apos;s Wi-Fi to see its radio and network status.
            </Typography>
          )}
          <NudgeSettings teamNumber={teamNumber} />
        </>
      )}

      {tab === 'radio' && selectedStation && (
        <>
          <Typography variant="h6" sx={{ fontFamily: 'monospace', mb: 1 }}>
            {currentSsid}
          </Typography>
          <RadioStatusCard
            station={selectedStation}
            robotName={robotNameOf(currentSsid)}
            otherRobot={otherRobot}
            chartMode={chartMode}
            onChartModeChange={setChartMode}
            internetAccess={internetAccess[selectedStation] ?? false}
            onInternetAccessChange={on => {
              setInternetAccess(prev => ({ ...prev, [selectedStation]: on }));
              sendInternetToggle(selectedStation, on);
            }}
          />
        </>
      )}

      {tab === 'equipment' && selectedStation && <TeamChecksTab station={selectedStation} results={checkResults} />}

      {tab === 'network' &&
        selectedStation &&
        // Selected robot first, with its port selector; the team's other robots after
        Array.from(activeStations.entries())
          .sort(([a], [b]) => (a === currentSsid ? -1 : b === currentSsid ? 1 : 0))
          .map(([ssid, station]) => (
            <Box key={ssid} sx={{ mb: 2 }}>
              <Typography variant="h6" sx={{ fontFamily: 'monospace', mb: 1 }}>
                {ssid}
              </Typography>
              {ssid === currentSsid && <PortSelector station={station} ssid={ssid} />}
              <StationNetwork station={station} />
            </Box>
          ))}

      {tab === 'network' && <LaptopWifiCheck />}
      {/* A 99xx spare can't have a password: it joins its team's instead. */}
      {tab === 'network' && !isStandInTeam(teamNumber) && <TeamPasswordCard team={teamNumber} />}

      {tab === 'video' && (
        <MatchVideoCard
          teamNumber={teamNumber}
          emptyText="Recording isn't set up on this field, and there are no videos of your team yet."
        />
      )}
    </Container>
  );
}

/**
 * List of saved robot configs for this team + add-robot form.
 * Includes inline passphrase verification: a "Verify" button expands into a text field,
 * and a matching passphrase puts a checkmark on the corresponding robot row.
 */
function RobotList({
  teamNumber,
  teamConfigs,
  activeStations,
  availableStation,
  selectedSsid,
  onSelectRobot,
  drivenStation,
  routedStation,
  isMultiRobot,
}: {
  teamNumber: number;
  teamConfigs: SavedTeamClientConfig[];
  activeStations: Map<string, StationName>;
  availableStation: StationName | null;
  selectedSsid: string;
  onSelectRobot: (ssid: string) => void;
  /** The station this laptop drives (its drive session), if any */
  drivenStation: StationName | null;
  /** The station this device's traffic is routed to (Select or Drive) */
  routedStation: StationName | null;
  isMultiRobot: boolean;
}) {
  const [showAddForm, setShowAddForm] = useState(false);
  const pendingState = usePendingCommitState();
  const teamInLine = !!pendingState.changes?.some(
    c => c.kind === 'enable' && c.station === null && teamOfSsid(c.ssid) === teamNumber,
  );
  const [addSuffix, setAddSuffix] = useState('');
  /** The add form is open to re-enter a saved robot's passphrase */
  const [fixing, setFixing] = useState(false);
  const openAddForm = (suffix: string, fix = false) => {
    setAddSuffix(suffix);
    setFixing(fix);
    setShowAddForm(true);
  };

  // What the robot Wi-Fi scan hears, marked on each robot's own row. When a
  // robot off the field is on the air, the other rows' Enable steps back.
  const scan = useRobotWifiScan();
  const rowWifi = new Map(
    teamConfigs.map(c => [c.ssid, robotRowWifi(scan, c.ssid, activeStations.get(c.ssid) ?? null)]),
  );
  const anyOnAir = [...rowWifi.values()].some(w => w?.onAir);
  // Robots connect by themselves only while pFMS can hear them.
  const listening = scan?.status === 'running' && !scan.problem;

  // Passphrase verification state
  const [showVerifyField, setShowVerifyField] = useState(false);
  const [verifyValue, setVerifyValue] = useState('');
  const [verifiedSsid, setVerifiedSsid] = useState<string | null>(null);
  const hasHashes = teamConfigs.some(c => c.wpaKeyHash);

  const handleVerifyInput = useCallback(
    (value: string) => {
      setVerifyValue(value);
      if (value.length < 8) {
        setVerifiedSsid(null);
        return;
      }
      for (const config of teamConfigs) {
        if (!config.wpaKeyHash) continue;
        // Hash is SHA-256(ssid + passphrase) — ssid acts as salt (contains team number + robot name)
        const hash = createHash(config.ssid + value);
        if (hash === config.wpaKeyHash) {
          setVerifiedSsid(config.ssid);
          return;
        }
      }
      setVerifiedSsid(null);
    },
    [teamConfigs],
  );

  const closeVerify = () => {
    setShowVerifyField(false);
    setVerifyValue('');
    setVerifiedSsid(null);
  };

  return (
    <Card sx={{ mb: 2 }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h6">Robots</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {/* Verify button — only visible when robots with hashes exist */}
            {teamConfigs.length > 0 &&
              hasHashes &&
              (showVerifyField ? (
                <TextField
                  size="small"
                  placeholder="Enter passphrase"
                  value={verifyValue}
                  onChange={e => handleVerifyInput(e.target.value)}
                  autoFocus
                  error={verifyValue.length >= 8 && !verifiedSsid}
                  sx={{ width: 200 }}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton size="small" onClick={closeVerify} edge="end">
                          <CloseIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              ) : (
                <Button size="small" onClick={() => setShowVerifyField(true)}>
                  Verify Passphrase
                </Button>
              ))}
            <Button
              size="small"
              startIcon={<AddIcon />}
              onClick={() => {
                if (showAddForm) setShowAddForm(false);
                else openAddForm('');
              }}
            >
              Add Robot
            </Button>
          </Box>
        </Box>

        <IdleReleaseNotice teamNumber={teamNumber} activeSsids={new Set(activeStations.keys())} />
        {/* Once a robot of theirs is in line, its row says the same thing. */}
        {!availableStation && !teamInLine && <FieldFullAlert />}

        <RobotWifiHeard
          teamNumber={teamNumber}
          hasRobotOnField={activeStations.size > 0}
          onAdd={suffix => openAddForm(suffix)}
        />

        <SixGhzClashAlerts teamNumber={teamNumber} />

        {showAddForm && (
          <AddRobotForm
            key={`${addSuffix}\n${fixing}`}
            initialSuffix={addSuffix}
            fixing={fixing}
            teamNumber={teamNumber}
            availableStation={availableStation}
            onDone={() => setShowAddForm(false)}
            onSelectRobot={onSelectRobot}
          />
        )}

        {teamConfigs.length === 0 && !showAddForm ? (
          <Typography variant="body2" color="text.secondary">
            No saved robots for this team. Click "Add Robot" to configure one.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {teamConfigs.map(config => (
              <RobotRow
                key={config.ssid}
                config={config}
                isActive={activeStations.has(config.ssid)}
                isSelected={config.ssid === selectedSsid}
                activeStation={activeStations.get(config.ssid) ?? null}
                availableStation={availableStation}
                onSelect={() => onSelectRobot(config.ssid)}
                drivenStation={drivenStation}
                routedStation={routedStation}
                isMultiRobot={isMultiRobot}
                isVerified={config.ssid === verifiedSsid}
                wifi={rowWifi.get(config.ssid) ?? null}
                quietEnable={anyOnAir && !rowWifi.get(config.ssid)?.onAir}
                onFixPassphrase={() => openAddForm(suffixOf(config.ssid), true)}
                listening={listening}
              />
            ))}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * A single row in the robot list showing a saved config.
 * Clickable to select — the selected robot's experience is shown below the list.
 */
/** What the match on the field is doing, as far as a held Wi-Fi request is
 *  concerned. null: no match (the hold is something else). */
type MatchHold =
  | { kind: 'empty'; expiresAt: number | undefined }
  | { kind: 'setup'; joined: number }
  | { kind: 'running' }
  | { kind: 'over' };

function useMatchHold(): MatchHold | null {
  const matchState = useMatchState();
  if (!matchState) return null;
  const { phase } = matchState;
  if (phase === 'idle') return null;
  if (phase === 'created') {
    const joined = Object.values(matchState.stationStates).filter(s => s?.joined).length;
    return joined === 0 ? { kind: 'empty', expiresAt: matchState.setupExpiresAt } : { kind: 'setup', joined };
  }
  if (phase === 'postMatch') return { kind: 'over' };
  return { kind: 'running' };
}

/** Why a match is holding this team's robot, and — when the match is set up
 *  with nobody in it — a button to clear it so the robot goes on now.
 *  2026-10-10: team 6036 re-tapped Enable seven times and waited half an hour
 *  behind an empty set-up match, with only a "Waiting" chip to go on. */
function MatchHoldNotice({
  hold,
  team,
  variant,
}: {
  hold: MatchHold;
  team: number | undefined;
  variant: 'caption' | 'body2';
}) {
  const [clearing, setClearing] = useState(false);
  // A refused or slow clear must not leave the button dead.
  useEffect(() => {
    if (!clearing) return;
    const t = setTimeout(() => setClearing(false), 3000);
    return () => clearTimeout(t);
  }, [clearing]);

  const text =
    hold.kind === 'empty'
      ? 'A match has been set up on the field, but no team has joined it. Your robot goes on the field as soon as that match is cleared' +
        (hold.expiresAt !== undefined
          ? ` — it clears itself at ${new Date(serverToBrowserTime(hold.expiresAt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
          : '.')
      : hold.kind === 'setup'
        ? `A match is being set up on the field (${hold.joined} ${hold.joined === 1 ? 'team has' : 'teams have'} joined). Your robot goes on the field when field staff apply Wi-Fi changes after it.`
        : hold.kind === 'running'
          ? 'A match is running on the field. Your robot goes on the field when field staff apply Wi-Fi changes after it — changing the Wi-Fi now would cut off the robots playing.'
          : 'A match just finished on the field. Your robot goes on the field when field staff apply Wi-Fi changes.';

  return (
    <Box onClick={e => e.stopPropagation()}>
      <Typography variant={variant} sx={{ display: 'block', color: 'warning.main' }}>
        {text}
      </Typography>
      {hold.kind === 'empty' && (
        <Button
          size="small"
          variant="contained"
          color="warning"
          sx={{ mt: 0.5 }}
          disabled={clearing}
          onClick={() => {
            setClearing(true);
            sendStationClearEmptyMatch(team);
          }}
        >
          Clear the empty match
        </Button>
      )}
    </Box>
  );
}

function RobotRow({
  config,
  isActive,
  isSelected,
  activeStation,
  availableStation,
  onSelect,
  drivenStation,
  routedStation,
  isMultiRobot,
  isVerified,
  wifi,
  quietEnable,
  onFixPassphrase,
  listening,
}: {
  config: SavedTeamClientConfig;
  isActive: boolean;
  isSelected: boolean;
  activeStation: StationName | null;
  availableStation: StationName | null;
  onSelect: () => void;
  /** The station this laptop drives (its drive session), if any */
  drivenStation: StationName | null;
  /** The station this device's traffic is routed to (Select or Drive) */
  routedStation: StationName | null;
  isMultiRobot: boolean;
  isVerified: boolean;
  /** What the robot Wi-Fi scan hears of this robot */
  wifi: RobotRowWifi | null;
  /** Another of the team's robots is on the air and this one isn't */
  quietEnable: boolean;
  /** Open the form to re-enter this robot's passphrase */
  onFixPassphrase: () => void;
  /** The robot Wi-Fi scan is listening, so robots connect by themselves */
  listening: boolean;
}) {
  const [pendingDrive, setPendingDrive] = useState(false);
  const [showEnableHint, setShowEnableHint] = useState(false);
  const [configCooldown, setConfigCooldown] = useState(false);
  const suffix = config.ssid.includes('-') ? config.ssid.split('-').slice(1).join('-') : null;
  const robotPending = useRobotPending(config.ssid);
  const pendingState = usePendingCommitState();
  // "Active" means the radio has it and nothing is waiting to change that.
  const isLive = isActive && !robotPending;

  const drivingThis = activeStation !== null && drivenStation === activeStation;
  // Clear pending state once the server confirms (or the situation changes).
  // It may never confirm — another laptop already drives this robot, so this
  // one is held off as a duplicate — so give up after a few seconds.
  useEffect(() => {
    if (drivingThis || !isMultiRobot) setPendingDrive(false);
  }, [drivingThis, isMultiRobot]);
  useEffect(() => {
    if (!pendingDrive) return;
    const timer = setTimeout(() => setPendingDrive(false), 8_000);
    return () => clearTimeout(timer);
  }, [pendingDrive]);

  // Clear the enable hint once the robot becomes active
  useEffect(() => {
    if (isActive) setShowEnableHint(false);
  }, [isActive]);

  const startCooldown = () => {
    setConfigCooldown(true);
    setTimeout(() => setConfigCooldown(false), 2000);
  };

  const handleEnable = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (configCooldown) return;
    startCooldown();
    // With the field full the station is only a preference: the robot goes
    // in line and takes whichever station frees first.
    sendEnableSavedRobot(availableStation ?? StationNameList[0], config.ssid);
    onSelect(); // Auto-select the robot being enabled
  };

  const handleRelease = (e: React.MouseEvent) => {
    e.stopPropagation();
    const station = robotPending?.station ?? activeStation;
    if (!station || configCooldown) return;
    startCooldown();
    sendNewConfig(station, '', '');
  };

  /** Withdraw a request that is still waiting: an enable is cancelled, a
   *  release is kept off. */
  const handleWithdraw = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!robotPending || configCooldown) return;
    startCooldown();
    if (robotPending.kind === 'in-line') {
      sendLeaveWifiLine(config.ssid);
    } else if (robotPending.kind === 'deferred-release') {
      // Already off pFMS's books — put it back (the radio never changed).
      sendEnableSavedRobot(robotPending.station, config.ssid);
    } else {
      sendCancelStationChange(robotPending.station);
    }
  };

  const setupConfig = useSetupConfig();
  const idleMinutes = idleReleaseMinutes(setupConfig?.config.settings ?? {});
  const pendingChip =
    robotPending?.kind === 'in-line'
      ? { label: 'In line', color: 'warning' as const }
      : robotPending?.kind === 'held-enable'
        ? { label: 'Waiting', color: 'warning' as const }
        : robotPending?.kind === 'deferred-enable'
          ? { label: 'Connecting…', color: 'info' as const }
          : robotPending
            ? { label: 'Leaving', color: 'warning' as const }
            : null;
  const pendingReason = !robotPending
    ? null
    : robotPending.kind === 'in-line'
      ? fullFieldText('team', idleMinutes)
      : robotPending.kind.startsWith('held')
        ? holdReasonText(pendingState.hold, 'team')
        : DEFERRED_TEXT_TEAM;
  // A held enable behind a match gets the match-aware notice instead of the
  // generic line (and, for an empty set-up match, a button to clear it).
  const matchHold = useMatchHold();
  const heldByMatch =
    robotPending?.kind === 'held-enable' && pendingState.hold === 'match' && matchHold ? matchHold : null;
  const team = teamOfSsid(config.ssid) ?? undefined;

  // This robot's entry on the pending list, if any. A new entry opens a
  // dialog once — the match admin has to apply it, which is not obvious from
  // a "Waiting" chip — and stays dismissed until the entry changes.
  const myChange = pendingState.changes?.find(c => c.ssid === config.ssid);
  const [dismissedChangeId, setDismissedChangeId] = useState<string | null>(null);
  const inLine = robotPending?.kind === 'in-line';
  const waitingDialogOpen =
    !!myChange &&
    !!robotPending &&
    (robotPending.kind.startsWith('held') || inLine) &&
    myChange.id !== dismissedChangeId;
  const dismissWaiting = () => setDismissedChangeId(myChange?.id ?? null);
  const leavingAfterMatch = myChange?.kind === 'release' && myChange.reason === 'postMatch';

  return (
    <>
      <Dialog open={waitingDialogOpen} onClose={dismissWaiting} maxWidth="xs" fullWidth>
        <DialogTitle>
          {inLine
            ? 'The field is full — your robot is in line'
            : leavingAfterMatch
              ? 'The match is over — your robot is queued to leave'
              : myChange?.kind === 'release'
                ? 'Your robot is queued to leave the field'
                : heldByMatch
                  ? 'A match on the field is holding your robot'
                  : 'Waiting for the match admin'}
        </DialogTitle>
        <DialogContent>
          {inLine ? (
            <Typography variant="body2">{pendingReason}</Typography>
          ) : heldByMatch ? (
            <MatchHoldNotice hold={heldByMatch} team={team} variant="body2" />
          ) : (
            <>
              <Typography variant="body2" sx={{ mb: 1 }}>
                {leavingAfterMatch
                  ? 'When a match ends, every robot on the field is queued to leave so the next match starts clean. Nothing changes until the match admin presses Apply now. Playing again? Press Keep — joining the next match keeps it too.'
                  : myChange?.kind === 'release'
                    ? 'Your release is on the list for the match admin to apply. Until then the robot stays on Wi-Fi. Changed your mind? Press Keep.'
                    : 'Your Wi-Fi request is on the list. Nothing reaches the radio until the match admin presses Apply now on the match page — every change goes out together, between matches, so no robot is cut off mid-drive.'}
              </Typography>
              {pendingReason && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {pendingReason}
                </Typography>
              )}
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={e => {
              handleWithdraw(e);
              dismissWaiting();
            }}
            variant={myChange?.kind === 'release' ? 'contained' : 'text'}
            disabled={configCooldown}
          >
            {myChange?.kind === 'release' ? 'Keep my robot on the field' : inLine ? 'Leave the line' : 'Cancel request'}
          </Button>
          <Button onClick={dismissWaiting} variant={myChange?.kind === 'release' ? 'text' : 'contained'}>
            OK
          </Button>
        </DialogActions>
      </Dialog>
      <Box
        onClick={isActive ? onSelect : () => setShowEnableHint(true)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          py: 1,
          borderRadius: 1,
          cursor: 'pointer',
          backgroundColor: isSelected
            ? 'action.selected'
            : wifi?.onAir
              ? theme => alpha(theme.palette.success.main, 0.08)
              : 'transparent',
          borderLeft: isSelected || wifi?.onAir ? 3 : 0,
          borderColor: isSelected ? 'primary.main' : 'success.main',
          '&:hover': { backgroundColor: isSelected ? 'action.selected' : 'action.hover' },
          transition: 'background-color 0.15s',
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body1" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
              {suffix ?? config.ssid}
            </Typography>
            {isVerified && (
              <Chip
                icon={<CheckCircleIcon />}
                label="Passphrase matches"
                color="success"
                size="small"
                variant="outlined"
                sx={{ height: 20, fontSize: '0.7rem' }}
              />
            )}
            {wifi?.chips.map(c => (
              <Chip
                key={c.text}
                icon={c.text === 'Radio on' ? <WifiIcon /> : undefined}
                label={c.text}
                color={c.severity}
                size="small"
                variant={c.severity === 'error' ? 'filled' : 'outlined'}
                sx={{ height: 20, fontSize: '0.7rem' }}
              />
            ))}
            {isLive && <Chip label="Active" color="success" size="small" sx={{ height: 20, fontSize: '0.7rem' }} />}
            {pendingChip && (
              <Chip
                label={pendingChip.label}
                color={pendingChip.color}
                size="small"
                variant="outlined"
                sx={{ height: 20, fontSize: '0.7rem' }}
              />
            )}
            {isLive && isMultiRobot && !drivenStation && !pendingDrive && routedStation === activeStation && (
              <Chip
                label="Selected"
                color="info"
                variant="outlined"
                size="small"
                sx={{ height: 20, fontSize: '0.7rem' }}
              />
            )}
            {isLive && isMultiRobot && (drivingThis || pendingDrive) && (
              <Chip
                label="Driving"
                color={drivingThis ? 'info' : 'default'}
                size="small"
                sx={{ height: 20, fontSize: '0.7rem', fontWeight: 700 }}
                onDelete={e => {
                  e.stopPropagation();
                  setPendingDrive(false);
                  sendDrive(null);
                }}
              />
            )}
          </Box>
          <Typography variant="caption" color="text.secondary">
            Last used {formatAge(config.lastUsedAt)}
            {listening && (
              <>
                {' · '}
                {config.autoConnect === false ? "Doesn't connect by itself" : 'Connects by itself when turned on'}
                {' · '}
                <Link
                  component="button"
                  variant="caption"
                  sx={{ verticalAlign: 'baseline' }}
                  onClick={e => {
                    e.stopPropagation();
                    sendSetRobotAutoConnect(config.ssid, config.autoConnect === false);
                  }}
                >
                  {config.autoConnect === false ? 'Turn on' : 'Turn off'}
                </Link>
              </>
            )}
          </Typography>
          {wifi?.line && (
            <Typography variant="caption" sx={{ display: 'block', color: `${wifi.line.severity}.main` }}>
              {wifi.line.text}
            </Typography>
          )}
          {heldByMatch ? (
            <MatchHoldNotice hold={heldByMatch} team={team} variant="caption" />
          ) : (
            pendingReason && (
              <Typography variant="caption" sx={{ display: 'block', color: 'warning.main' }}>
                {pendingReason}
              </Typography>
            )
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {robotPending ? (
            robotPending.kind === 'deferred-enable' ? (
              <Button
                size="small"
                variant="outlined"
                color="warning"
                disabled={configCooldown}
                onClick={e => handleRelease(e)}
              >
                Release
              </Button>
            ) : (
              <Button size="small" variant="outlined" disabled={configCooldown} onClick={e => handleWithdraw(e)}>
                {robotPending.kind === 'held-enable' || robotPending.kind === 'in-line' ? 'Cancel' : 'Keep'}
              </Button>
            )
          ) : isActive ? (
            <>
              {isMultiRobot && !drivingThis && !pendingDrive && (
                <Button
                  size="small"
                  variant="contained"
                  onClick={e => {
                    e.stopPropagation();
                    setPendingDrive(true);
                    sendDrive(activeStation!);
                    onSelect();
                  }}
                >
                  Drive
                </Button>
              )}
              <Button
                size="small"
                variant="outlined"
                color="warning"
                disabled={configCooldown}
                onClick={e => handleRelease(e)}
              >
                Release
              </Button>
            </>
          ) : wifi?.passphraseWrong ? (
            // Fix it here rather than spend a field reconfiguration finding out.
            // Enable anyway: a robot whose 2.4 GHz network has its own
            // passphrase fails this check but still joins the field.
            <>
              <Button
                size="small"
                variant="contained"
                color="error"
                onClick={e => {
                  e.stopPropagation();
                  onFixPassphrase();
                }}
              >
                Fix passphrase
              </Button>
              <Button size="small" variant="outlined" disabled={configCooldown} onClick={e => handleEnable(e)}>
                Enable anyway
              </Button>
            </>
          ) : (
            // With the field full this puts the robot in line (see FieldFullAlert).
            // Waiting for its passphrase check: enabling skips the check.
            <Button
              size="small"
              variant={quietEnable || wifi?.awaiting ? 'outlined' : 'contained'}
              disabled={configCooldown}
              onClick={e => handleEnable(e)}
            >
              {wifi?.awaiting ? 'Enable anyway' : 'Enable Robot'}
            </Button>
          )}
        </Box>
      </Box>

      {showEnableHint && !isActive && (
        <Alert severity="info" sx={{ mx: 2, mb: 0.5 }} onClose={() => setShowEnableHint(false)}>
          Enable this robot first to see its status.
        </Alert>
      )}
    </>
  );
}

/**
 * What pFMS hears of this team's robots on 2.4 GHz (`FRC-<team>[-suffix]`),
 * matched against their saved robots: the fastest way to spot a name typed
 * with the wrong capitals. When a robot is taking too long to join the
 * field, says so and offers "Test connection" — the field's passphrase,
 * tried on the robot's network (pFMS also tries it once by itself when the
 * names match). Renders nothing unless the robot Wi-Fi scan is on.
 */
function RobotWifiHeard({
  teamNumber,
  hasRobotOnField,
  onAdd,
}: {
  teamNumber: number;
  hasRobotOnField: boolean;
  onAdd: (suffix: string) => void;
}) {
  const scan = useRobotWifiScan();
  const sixGhzWatching = isSixGhzWatching(useSixGhzWatch());
  if (scan?.status !== 'running') return null;
  const stalls = stallsForTeam(scan, teamNumber);
  const mine = broadcastsForTeam(scan, teamNumber);
  // A robot a stall already talks about isn't described twice, and one that
  // matches a saved robot is marked on that robot's row instead.
  const heard = mine.filter(b => b.match.kind !== 'exact' && !stalls.some(st => st.broadcast.ssid === b.ssid));
  const now = getServerTime();

  if (mine.length === 0 && stalls.length === 0) {
    // Only worth saying while they are still trying to get a robot on.
    if (hasRobotOnField) return null;
    return (
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        The field listens for your robot&apos;s own Wi-Fi (FRC-{teamNumber}…) to help spot typos. None heard right now —
        is the robot powered on?
      </Typography>
    );
  }
  if (heard.length === 0 && stalls.length === 0) return null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 2 }}>
      {stalls.map(st => {
        const { severity, lines } = describeStallForTeam(st, now, { sixGhzWatching });
        const checking = st.keyCheck?.result === 'checking';
        return (
          <Alert key={st.station} severity={severity}>
            {lines.map(line => (
              <Typography key={line} variant="body2">
                {line}
              </Typography>
            ))}
            <Box sx={{ display: 'flex', gap: 1, mt: 1, flexWrap: 'wrap' }}>
              <Button size="small" variant="outlined" disabled={checking} onClick={() => sendRobotWifiTest(st.station)}>
                {checking ? 'Testing…' : st.keyCheck ? 'Test again' : 'Test connection'}
              </Button>
              {st.broadcast.match !== 'exact' && (
                <Button size="small" variant="contained" onClick={() => onAdd(suffixOf(st.broadcast.robotSsid))}>
                  Add as {st.broadcast.robotSsid}
                </Button>
              )}
            </Box>
          </Alert>
        );
      })}
      {heard.map(b => {
        const name = describeNameForTeam(b);
        return (
          <Alert key={b.ssid} severity={name.severity}>
            <Typography variant="body2">{name.text}</Typography>
            {b.match.kind !== 'exact' && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1, flexWrap: 'wrap' }}>
                <Button size="small" variant="contained" onClick={() => onAdd(suffixOf(b.robotSsid))}>
                  Add as {b.robotSsid}
                </Button>
              </Box>
            )}
          </Alert>
        );
      })}
    </Box>
  );
}

/**
 * Another access point broadcasting one of the team's network names on
 * 6 GHz — usually their own AP or spare radio left on, which the robot may
 * join instead of the field. Renders nothing unless the 6 GHz watch is on
 * and hears one.
 */
function SixGhzClashAlerts({ teamNumber }: { teamNumber: number }) {
  const clashes = clashesForTeam(useSixGhzWatch(), teamNumber);
  if (clashes.length === 0) return null;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 2 }}>
      {clashes.map(c => {
        const { severity, text } = describeClashForTeam(c);
        return (
          <Alert key={c.ssid} severity={severity}>
            <Typography variant="body2">{text}</Typography>
          </Alert>
        );
      })}
    </Box>
  );
}

/**
 * Form for adding a new robot (suffix + passphrase).
 */
function AddRobotForm({
  teamNumber,
  availableStation,
  initialSuffix = '',
  fixing = false,
  onDone,
  onSelectRobot,
}: {
  teamNumber: number;
  availableStation: StationName | null;
  /** Prefilled from the robot's own broadcast name ("Add as 1234-Comp"). */
  initialSuffix?: string;
  /** Re-entering a saved robot's passphrase: the name is fixed, and Save
   *  lets pFMS check the new passphrase on the robot before it is enabled. */
  fixing?: boolean;
  onDone: () => void;
  onSelectRobot: (ssid: string) => void;
}) {
  const [suffix, setSuffix] = useState(initialSuffix);
  const [passphrase, setPassphrase] = useState('');
  const allActiveSSIDs = useAllActiveSSIDs();
  const scan = useRobotWifiScan();
  const checksFirst = scan?.status === 'running' && !scan.problem;

  const ssid = suffix ? `${teamNumber}-${suffix}` : `${teamNumber}`;
  const passphraseRegex = /^[a-zA-Z0-9]{8,16}$/;
  const isValid = passphraseRegex.test(passphrase);
  const duplicateStation = allActiveSSIDs.get(ssid) ?? null;

  const handleSubmit = () => {
    if (!isValid || !availableStation) return;
    sendNewConfig(availableStation, ssid, passphrase);
    onSelectRobot(ssid); // Auto-select the newly added robot
    onDone();
  };

  const handleReplace = () => {
    if (!isValid || !duplicateStation) return;
    sendNewConfig(duplicateStation, ssid, passphrase);
    onSelectRobot(ssid);
    onDone();
  };

  /** Save without enabling: the field is full (Enable Robot is one tap once
   *  room opens), or a fixed passphrase gets checked on the robot first. */
  const handleAdd = () => {
    if (!isValid) return;
    sendSaveTeam(ssid, passphrase);
    onSelectRobot(ssid);
    onDone();
  };

  return (
    <Card variant="outlined" sx={{ mb: 2, p: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {fixing ? 'Fix passphrase' : 'New Robot'}
      </Typography>
      <Typography variant="body2" color={duplicateStation ? 'warning.main' : 'text.secondary'} sx={{ mb: 1 }}>
        SSID: <strong>{ssid}</strong>
        {duplicateStation && ' — already on the field; saving replaces its passphrase'}
      </Typography>
      <TextField
        label="Suffix (optional)"
        value={suffix}
        onChange={e => setSuffix(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 10))}
        disabled={fixing}
        fullWidth
        size="small"
        helperText="Exactly as set on the radio. Capitals matter: Comp and comp are different robots."
        sx={{ mb: 1 }}
        InputProps={
          suffix
            ? {
                startAdornment: (
                  <InputAdornment position="start">
                    <Typography sx={{ fontFamily: 'monospace' }}>{teamNumber}-</Typography>
                  </InputAdornment>
                ),
              }
            : undefined
        }
      />
      <TextField
        label="Passphrase"
        value={passphrase}
        onChange={e => setPassphrase(e.target.value)}
        fullWidth
        size="small"
        helperText={
          passphrase && !isValid
            ? 'Must be 8-16 letters and numbers.'
            : 'The 6 GHz passphrase set on the radio. Capitals matter.'
        }
        error={!!passphrase && !isValid}
        sx={{ mb: 2 }}
      />
      {fixing ? (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Save, and pFMS tries it on your robot within a few seconds — its row says whether it works.
        </Typography>
      ) : (
        checksFirst &&
        !duplicateStation && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            pFMS checks the passphrase on your robot first and connects it as soon as it works, so turn the robot on.
            Next time, it connects by itself when you turn it on.
          </Typography>
        )
      )}
      <Box sx={{ display: 'flex', gap: 1 }}>
        {fixing && !duplicateStation ? (
          <>
            <Button variant="contained" size="small" disabled={!isValid} onClick={handleAdd}>
              Save
            </Button>
            {availableStation && (
              <Button variant="outlined" size="small" disabled={!isValid} onClick={handleSubmit}>
                Save and enable
              </Button>
            )}
          </>
        ) : duplicateStation ? (
          <Button variant="contained" size="small" color="warning" disabled={!isValid} onClick={handleReplace}>
            Replace
          </Button>
        ) : availableStation ? (
          <Button variant="contained" size="small" disabled={!isValid} onClick={handleSubmit}>
            Enable Robot
          </Button>
        ) : (
          // Field full: save it, and Enable Robot on its row puts it in line.
          <Button variant="contained" size="small" disabled={!isValid} onClick={handleAdd}>
            Add robot
          </Button>
        )}
        <Button size="small" onClick={onDone}>
          Cancel
        </Button>
      </Box>
    </Card>
  );
}

/**
 * Debounce the "multiple DS" warning so it doesn't flicker when DS TCP flaps (~6s cycle).
 * Holds the warning for `holdMs` after the blocked-DS list clears, then releases.
 */
type DebouncedDsInfo = { acceptedIp: string; blockedIps: string[] } | null;

function useDebouncedMultipleDsWarning(station: StationName, holdMs = 10_000): DebouncedDsInfo {
  // Read from driveSessionState — the authoritative broadcast built from the
  // backend's accepted-DS/blocked-DS maps — NOT from matchState, whose per-station
  // DS entry expires after 20s idle and silently dropped block info (2026-07-12).
  const driveSession = useDriveSessionState();
  const liveBlockedIps = driveSession?.blockedDs?.[station];
  const liveAcceptedIp = driveSession?.sessions?.[station]?.dsIp;
  const hasBlocked = liveBlockedIps && liveBlockedIps.length > 0;

  const [displayed, setDisplayed] = useState<DebouncedDsInfo>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastNonEmptyRef = useRef<DebouncedDsInfo>(null);

  useEffect(() => {
    if (hasBlocked && liveAcceptedIp) {
      // Blocked IPs present — show immediately and cancel any pending clear
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      const info: DebouncedDsInfo = { acceptedIp: liveAcceptedIp, blockedIps: [...liveBlockedIps] };
      lastNonEmptyRef.current = info;
      setDisplayed(info);
    } else if (lastNonEmptyRef.current) {
      // Blocked IPs just cleared — hold the previous value for holdMs
      if (!holdTimerRef.current) {
        holdTimerRef.current = setTimeout(() => {
          setDisplayed(null);
          lastNonEmptyRef.current = null;
          holdTimerRef.current = null;
        }, holdMs);
      }
    }
  }, [hasBlocked, liveAcceptedIp, liveBlockedIps, holdMs]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  return displayed;
}

/**
 * Alerts for the selected robot that must show whatever tab is open: the
 * warnings about Driver Stations that can't drive it. (The team checks sit in
 * the page header.)
 */
function StationAlerts({ station, loginTeam }: { station: StationName; loginTeam: number }) {
  const multipleDsWarning = useDebouncedMultipleDsWarning(station);
  // With no password to log in with, the login banner says all there is to say.
  const canLogIn = !!useTeamAuthStatus()[loginTeam]?.passwordSet;
  const shutOut = useDriveSessionState()?.notLoggedInDs?.[station] ?? [];
  const notLoggedIn = canLogIn ? shutOut : [];
  const several = notLoggedIn.length > 1;
  const yourIp = useRoutePreferenceState()?.yourIp;

  return (
    <>
      {/* DS connection alerts — shows all DS IPs (accepted + blocked) with debounced hold */}
      {multipleDsWarning && (
        <Alert
          severity="error"
          sx={{ mb: 1, fontWeight: 700, fontSize: '1.1rem', '& .MuiAlert-icon': { fontSize: '1.5rem' } }}
        >
          MULTIPLE DRIVER STATIONS DETECTED
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, fontSize: '0.9rem', fontWeight: 400 }}>
            <li>
              <strong>
                <HostDisplay ip={multipleDsWarning.acceptedIp} />
              </strong>
              {multipleDsWarning.acceptedIp === yourIp && (
                <Chip label="YOU" size="small" color="info" sx={{ ml: 0.5, height: 18, fontSize: '0.65rem' }} />
              )}
              {' — active'}
            </li>
            {multipleDsWarning.blockedIps.map(ip => (
              <li key={ip}>
                <strong>
                  <HostDisplay ip={ip} />
                </strong>
                {ip === yourIp && (
                  <Chip label="YOU" size="small" color="error" sx={{ ml: 0.5, height: 18, fontSize: '0.65rem' }} />
                )}
                {' — blocked'}
              </li>
            ))}
          </Box>
          <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 400 }}>
            Close the extra Driver Station{multipleDsWarning.blockedIps.length > 1 ? 's' : ''}.
          </Typography>
        </Alert>
      )}
      {notLoggedIn.length > 0 && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          {several
            ? "Driver Stations with your team number aren't logged in, so they can't drive this robot: "
            : "A Driver Station with your team number isn't logged in, so it can't drive this robot: "}
          {notLoggedIn.map((ip, i) => (
            <span key={ip}>
              {i > 0 && ', '}
              <strong>
                <HostDisplay ip={ip} />
              </strong>
              {ip === yourIp && ' (this laptop)'}
            </span>
          ))}
          .{' '}
          {several
            ? "On each one that's yours, open this page and log in. The others can't reach your robot."
            : "If it's yours, open this page on that laptop and log in. If it isn't, it can't reach your robot."}
        </Alert>
      )}
      <DropoutAlert station={station} />
    </>
  );
}

/**
 * The robot's short connection dropouts and brownouts this visit. They last
 * about a second, far too short to catch on the live status chips, and they
 * are what drops NetworkTables and dashboards (src/robotDropouts.ts).
 */
function DropoutAlert({ station }: { station: StationName }) {
  const dropouts = useRobotDropouts();
  // Re-render as dropouts age out of the "last 15 minutes" window.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  const advice = describeDropoutsForTeam(dropouts?.stations[station], getServerTime());
  if (!advice) return null;
  const clock = (at: number) =>
    new Date(serverToBrowserTime(at)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return (
    <Alert severity={advice.severity} sx={{ mb: 1, '& .MuiAlert-message': { width: '100%' } }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {advice.title}
      </Typography>
      {advice.lines.map(line => (
        <Typography key={line} variant="body2" sx={{ mt: 0.5 }}>
          {line}
        </Typography>
      ))}
      {advice.recent.length > 0 && (
        <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
          {advice.recent.map(d => (
            <Typography component="li" variant="caption" key={d.startedAt} sx={{ display: 'list-item' }}>
              {clock(d.startedAt)}: {describeDropoutRow(d)}
            </Typography>
          ))}
          {advice.earlier > 0 && (
            <Typography component="li" variant="caption" sx={{ display: 'list-item' }} color="text.secondary">
              and {advice.earlier} earlier this visit
            </Typography>
          )}
        </Box>
      )}
    </Alert>
  );
}

/** A robot's network diagnostics card (DS, forwarding, subnet scan, mDNS). */
function StationNetwork({ station }: { station: StationName }) {
  const matchState = useMatchState();
  const networkStats = useNetworkStats();
  const subnetScan = useSubnetScan();
  const mdnsActivity = useMdnsActivity();
  const yourIp = useRoutePreferenceState()?.yourIp;

  return (
    <StationNetworkCard
      station={station}
      stats={networkStats?.stations[station]}
      scan={subnetScan?.stations[station]}
      mdns={mdnsActivity?.stations[station]}
      dsInfo={matchState?.connectedStations[station]}
      hideStationLabel
      yourIp={yourIp}
    />
  );
}

/**
 * The selected robot's radio status: live charts, or tables of radio,
 * forwarding, telemetry, subnet scan and mDNS figures. The toggles are held
 * by the page so they survive switching tabs.
 */
function RadioStatusCard({
  station,
  robotName,
  otherRobot,
  chartMode,
  onChartModeChange,
  internetAccess,
  onInternetAccessChange,
}: {
  station: StationName;
  robotName: string;
  otherRobot: { station: StationName; name: string } | null;
  chartMode: boolean;
  onChartModeChange: (chartMode: boolean) => void;
  internetAccess: boolean;
  onInternetAccessChange: (on: boolean) => void;
}) {
  const latest = useLatest();
  const telemetry = useLatestTelemetry(station);
  const networkStats = useNetworkStats();
  const subnetScan = useSubnetScan();
  const mdnsActivity = useMdnsActivity();

  const stationStatus = latest?.radioUpdate?.stationStatuses[station];
  const {
    ssid: stationSsid,
    isLinked,
    macAddress,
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
    dataAgeMs,
  } = stationStatus || {};

  return (
    <Card sx={{ mb: 2 }}>
      <CardContent sx={{ display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="h6">Radio Status</Typography>
            {isLinked ? (
              <Chip label="Linked" color="success" size="small" />
            ) : stationSsid ? (
              <Chip label="Not Linked" color="warning" size="small" variant="outlined" />
            ) : null}
          </Box>
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {/* Internet access toggle */}
            {stationSsid && (
              <Tooltip title={internetAccess ? 'Disable internet access' : 'Enable internet access'}>
                <IconButton
                  onClick={() => onInternetAccessChange(!internetAccess)}
                  size="small"
                  sx={{
                    color: internetAccess ? 'success.main' : 'text.secondary',
                    '&:hover': {
                      color: internetAccess ? 'success.dark' : 'success.main',
                      backgroundColor: 'action.hover',
                    },
                  }}
                >
                  {internetAccess ? <PublicIcon /> : <PublicOffIcon />}
                </IconButton>
              </Tooltip>
            )}
            {/* Chart/table toggle */}
            <Tooltip title={chartMode ? 'Show table view' : 'Show live charts'}>
              <IconButton
                onClick={() => onChartModeChange(!chartMode)}
                size="small"
                sx={{
                  color: chartMode ? 'primary.main' : 'text.secondary',
                  backgroundColor: chartMode ? 'primary.light' : 'transparent',
                  '&:hover': {
                    backgroundColor: chartMode ? 'primary.main' : 'action.hover',
                    color: chartMode ? 'primary.contrastText' : 'text.primary',
                  },
                }}
              >
                <ShowChartIcon />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {isLinked && macAddress && (
          <CopyToClipboard text={macAddress} tooltipText="Click to copy MAC address">
            <Typography
              variant="body2"
              sx={{
                fontFamily: 'monospace',
                fontSize: '0.75rem',
                color: 'text.secondary',
                mb: 1,
                cursor: 'pointer',
                '&:hover': { color: 'text.primary', backgroundColor: 'action.hover' },
                borderRadius: 0.5,
                px: 0.5,
                py: 0.25,
                transition: 'all 0.2s',
                width: 'fit-content',
              }}
            >
              {macAddress}
            </Typography>
          </CopyToClipboard>
        )}

        {chartMode && stationSsid ? (
          <TimelineChart station={station} name={robotName} other={otherRobot} />
        ) : stationSsid && isLinked ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {/* Signal Levels */}
            <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ textAlign: 'right' }}>Signal</TableCell>
                  <TableCell sx={{ textAlign: 'right' }}>Noise</TableCell>
                  <TableCell sx={{ textAlign: 'right' }}>SNR</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'success.light', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(signalDbm)} dBm
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'error.light', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(noiseDbm)} dBm
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'info.light', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(signalNoiseRatio)} dB
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            {/* Connection Quality, Bandwidth, and Data Age */}
            <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Quality</TableCell>
                  <TableCell sx={{ textAlign: 'right' }}>Used</TableCell>
                  <TableCell sx={{ textAlign: 'right' }}>of Available</TableCell>
                  <TableCell sx={{ textAlign: 'right' }}>Data Age</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell
                    sx={{
                      color:
                        connectionQuality === 'excellent'
                          ? 'success.main'
                          : connectionQuality === 'good'
                            ? 'success.light'
                            : connectionQuality === 'caution'
                              ? 'warning.main'
                              : connectionQuality === 'warning'
                                ? 'error.main'
                                : 'text.disabled',
                    }}
                  >
                    {connectionQuality}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'info.light', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(bandwidthUsedMbps)} Mbps
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'info.light', textAlign: 'right' }}>
                    {rxRateMbps && txRateMbps
                      ? `${formatNumberWithThinSpace((bandwidthUsedMbps! / Math.min(rxRateMbps, txRateMbps)) * 100)}%`
                      : '—'}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'warning.light', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(dataAgeMs)} ms
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            {/* TX/RX */}
            <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
              <TableHead>
                <TableRow>
                  <TableCell></TableCell>
                  <Tooltip title="To robot">
                    <TableCell sx={{ textAlign: 'right' }}>TX</TableCell>
                  </Tooltip>
                  <Tooltip title="From robot">
                    <TableCell sx={{ textAlign: 'right' }}>RX</TableCell>
                  </Tooltip>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell>Rate</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'success.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(txRateMbps)} Mbps
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'error.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(rxRateMbps)} Mbps
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Packets</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'success.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(txPackets)}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'error.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(rxPackets)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Bytes</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'success.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(txBytes)}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'error.main', textAlign: 'right' }}>
                    {formatNumberWithThinSpace(rxBytes)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            {/* IP Forwarding Counters */}
            {networkStats?.stations[station] &&
              (() => {
                const fwd = networkStats.stations[station]!;
                return (
                  <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>IP Forwarding</TableCell>
                        <Tooltip title="Packet count">
                          <TableCell sx={{ textAlign: 'right' }}>Packets</TableCell>
                        </Tooltip>
                        <Tooltip title="Byte count">
                          <TableCell sx={{ textAlign: 'right' }}>Bytes</TableCell>
                        </Tooltip>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      <TableRow>
                        <TableCell>From robot</TableCell>
                        <TableCell
                          sx={{
                            whiteSpace: 'nowrap',
                            color: 'error.main',
                            textAlign: 'right',
                            fontFamily: 'monospace',
                          }}
                        >
                          {fwd.rxPackets.toLocaleString()}
                        </TableCell>
                        <TableCell
                          sx={{
                            whiteSpace: 'nowrap',
                            color: 'error.main',
                            textAlign: 'right',
                            fontFamily: 'monospace',
                          }}
                        >
                          {formatBytes(fwd.rxBytes)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>To robot</TableCell>
                        <TableCell
                          sx={{
                            whiteSpace: 'nowrap',
                            color: 'success.main',
                            textAlign: 'right',
                            fontFamily: 'monospace',
                          }}
                        >
                          {fwd.txPackets.toLocaleString()}
                        </TableCell>
                        <TableCell
                          sx={{
                            whiteSpace: 'nowrap',
                            color: 'success.main',
                            textAlign: 'right',
                            fontFamily: 'monospace',
                          }}
                        >
                          {formatBytes(fwd.txBytes)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                );
              })()}

            {/* Robot Telemetry */}
            {telemetry && (
              <>
                <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ textAlign: 'right' }}>Battery</TableCell>
                      <TableCell sx={{ textAlign: 'right' }}>RTT</TableCell>
                      <TableCell sx={{ textAlign: 'right' }}>Lost Pkts</TableCell>
                      <TableCell sx={{ textAlign: 'right' }}>CAN</TableCell>
                      <TableCell sx={{ textAlign: 'right' }}>DS CPU</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    <TableRow>
                      <TableCell sx={{ whiteSpace: 'nowrap', color: 'success.main', textAlign: 'right' }}>
                        {telemetry.batteryVoltage !== undefined ? `${telemetry.batteryVoltage.toFixed(1)} V` : '—'}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {telemetry.rttMs !== undefined ? `${telemetry.rttMs} ms` : '—'}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {telemetry.lostPackets !== undefined ? telemetry.lostPackets : '—'}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {telemetry.canUtil !== undefined ? `${telemetry.canUtil}%` : '—'}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', color: 'info.light', textAlign: 'right' }}>
                        {telemetry.dsCpuPercent !== undefined ? `${telemetry.dsCpuPercent}%` : '—'}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                {/* Status Chips */}
                {telemetry.dsStatus && (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                    <Chip
                      label={
                        telemetry.dsStatus.mode === 'teleOp'
                          ? 'TeleOp'
                          : telemetry.dsStatus.mode === 'auto'
                            ? 'Auto'
                            : telemetry.dsStatus.mode === 'util'
                              ? 'Util'
                              : 'Test'
                      }
                      size="small"
                      sx={{
                        backgroundColor:
                          telemetry.dsStatus.mode === 'teleOp'
                            ? 'info.main'
                            : telemetry.dsStatus.mode === 'auto'
                              ? 'success.main'
                              : 'warning.main',
                        color: '#fff',
                        fontSize: '0.7rem',
                        height: 20,
                      }}
                    />
                    <Chip
                      label={telemetry.dsStatus.robotComms ? 'Comms' : 'No Comms'}
                      size="small"
                      sx={{
                        backgroundColor: telemetry.dsStatus.robotComms ? 'success.main' : 'error.main',
                        color: '#fff',
                        fontSize: '0.7rem',
                        height: 20,
                      }}
                    />
                    <Chip
                      label={telemetry.dsStatus.radioPing ? 'Radio' : 'No Radio'}
                      size="small"
                      sx={{
                        backgroundColor: telemetry.dsStatus.radioPing ? 'info.main' : 'error.main',
                        color: '#fff',
                        fontSize: '0.7rem',
                        height: 20,
                      }}
                    />
                    <Chip
                      label={telemetry.dsStatus.rioPing ? 'RIO' : 'No RIO'}
                      size="small"
                      sx={{
                        backgroundColor: telemetry.dsStatus.rioPing ? 'info.main' : 'error.main',
                        color: '#fff',
                        fontSize: '0.7rem',
                        height: 20,
                      }}
                    />
                    {telemetry.dsStatus.eStop && (
                      <Chip
                        label="E-STOP"
                        size="small"
                        sx={{
                          backgroundColor: 'error.main',
                          color: '#fff',
                          fontSize: '0.7rem',
                          height: 20,
                          fontWeight: 'bold',
                        }}
                      />
                    )}
                    {telemetry.dsStatus.aStop && (
                      <Chip
                        label="A-STOP"
                        size="small"
                        sx={{
                          backgroundColor: 'warning.main',
                          color: '#fff',
                          fontSize: '0.7rem',
                          height: 20,
                          fontWeight: 'bold',
                        }}
                      />
                    )}
                    {telemetry.brownout && (
                      <Chip
                        label="BROWNOUT"
                        size="small"
                        sx={{
                          backgroundColor: 'warning.main',
                          color: '#fff',
                          fontSize: '0.7rem',
                          height: 20,
                          fontWeight: 'bold',
                        }}
                      />
                    )}
                  </Box>
                )}
              </>
            )}

            {/* Subnet Scan */}
            {(() => {
              const scan = subnetScan?.stations[station];
              if (!scan || scan.hosts.length === 0) return null;
              const aliveCount = scan.hosts.filter(h => h.alive).length;
              return (
                <Box sx={{ mt: 0.5 }}>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      px: 1,
                      mb: 0.25,
                    }}
                  >
                    <Typography variant="caption" color="text.secondary">
                      Subnet {scan.subnet}
                    </Typography>
                    <Chip
                      label={`${aliveCount} / ${scan.hosts.length}`}
                      size="small"
                      color={aliveCount > 0 ? 'success' : 'default'}
                      sx={{ height: 18, fontSize: '0.7rem' }}
                    />
                  </Box>
                  <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Host</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>Device</TableCell>
                        <TableCell>Last Seen</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {scan.hosts.map(host => (
                        <TableRow key={host.ip} sx={{ opacity: host.alive ? 1 : 0.5 }}>
                          <TableCell sx={{ fontFamily: 'monospace' }}>
                            <HostDisplay ip={host.ip} />
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={host.alive ? 'UP' : 'DOWN'}
                              size="small"
                              color={host.alive ? 'success' : 'error'}
                              variant={host.alive ? 'filled' : 'outlined'}
                              sx={{ height: 18, fontSize: '0.7rem' }}
                            />
                          </TableCell>
                          <TableCell>{describeIp(host) ?? ''}</TableCell>
                          <TableCell>{formatAge(host.lastSeen)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              );
            })()}

            {/* mDNS Activity */}
            {(() => {
              const mdns = mdnsActivity?.stations[station];
              if (!mdns) return null;
              return (
                <Box sx={{ mt: 0.5 }}>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      px: 1,
                      mb: 0.25,
                    }}
                  >
                    <Typography variant="caption" color="text.secondary">
                      mDNS Reflector
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                      {mdns.queriesForwarded}q / {mdns.responsesForwarded}r
                    </Typography>
                  </Box>
                  {mdns.recentNames.length > 0 && (
                    <Table size="small" sx={{ '& .MuiTableCell-root': { padding: '2px 8px', fontSize: '0.875rem' } }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>Name</TableCell>
                          <TableCell>IP</TableCell>
                          <TableCell>Requester</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {mdns.recentNames.map(entry => (
                          <TableRow key={entry.name}>
                            <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                              {entry.services && entry.services.length > 0 ? (
                                <Tooltip title={entry.services.join(', ')} arrow placement="right">
                                  <span style={{ cursor: 'help', textDecoration: 'underline dotted' }}>
                                    {entry.name}
                                  </span>
                                </Tooltip>
                              ) : (
                                entry.name
                              )}
                            </TableCell>
                            <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                              {entry.resolvedIp ?? '—'}
                            </TableCell>
                            <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                              {entry.requester ?? '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </Box>
              );
            })()}
          </Box>
        ) : stationSsid ? (
          <Typography variant="body2" color="warning.main" sx={{ fontStyle: 'italic', mt: 1 }}>
            Radio not linked — waiting for connection...
          </Typography>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Port selector — lets a team bridge a physical Ethernet port to their station.
 * Only rendered when FIELD_PORTS is configured on the server.
 *
 * Shows a row of buttons, one per port:
 * - Bridged to THIS station: active/selected, clickable to disconnect
 * - Bridged to another station: disabled, shows the other team's SSID
 * - Free: clickable to bridge to this station
 */
function PortSelector({ station, ssid }: { station: StationName; ssid: string }) {
  const portState = usePortBridgeState();
  const latest = useLatest();

  // Don't render if port bridging is not configured
  if (!portState || portState.ports.length === 0) return null;

  const stationStatuses = latest?.radioUpdate?.stationStatuses;

  return (
    <Card sx={{ mb: 1 }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary', flexShrink: 0, fontSize: '0.8rem' }}>
            Connect to:
          </Typography>
          {portState.ports.map(port => {
            const bridgedToStation = portState.activeBridges[port.vlanId] ?? null;
            const isMine = bridgedToStation === station;
            const isOther = bridgedToStation !== null && !isMine;

            // Find the SSID on the other station using this port
            const otherSsid = isOther ? (stationStatuses?.[bridgedToStation!]?.ssid ?? bridgedToStation) : null;

            const handleClick = () => {
              if (isMine) {
                // Toggle off — disconnect this port
                sendPortBridge(station, null);
              } else if (!isOther) {
                // Free port — connect it
                sendPortBridge(station, port.vlanId);
              }
              // isOther: disabled, no action
            };

            return (
              <Tooltip
                key={port.vlanId}
                title={
                  isMine
                    ? `Disconnect ${port.name}`
                    : isOther
                      ? `${port.name} — in use by ${otherSsid}`
                      : `Connect ${port.name} to ${ssid}`
                }
              >
                <span style={{ flex: 1, display: 'flex' }}>
                  <Button
                    size="small"
                    variant={isMine ? 'contained' : 'outlined'}
                    color={isMine ? 'success' : 'primary'}
                    disabled={isOther}
                    onClick={handleClick}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      px: 1,
                      fontSize: '0.75rem',
                      textTransform: 'none',
                      fontWeight: isMine ? 700 : 400,
                    }}
                  >
                    {isOther ? (otherSsid ?? port.name) : port.name}
                  </Button>
                </span>
              </Tooltip>
            );
          })}
        </Box>
      </CardContent>
    </Card>
  );
}
