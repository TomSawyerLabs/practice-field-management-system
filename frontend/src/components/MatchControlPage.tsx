import { teamLabelAmong } from '../../../src/utils';
import { useEffect, useMemo, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import { QRCodeSVG } from 'qrcode.react';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import CancelIcon from '@mui/icons-material/Cancel';
import DangerousIcon from '@mui/icons-material/Dangerous';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import RateReviewIcon from '@mui/icons-material/RateReview';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import { TeamAvatar } from './TeamAvatar';
import { TeamNumber } from './TeamNumber';
import {
  Alliance,
  MatchPhase,
  MatchState,
  MatchHistoryEntry,
  StationName,
  StationNameList,
  StationControlState,
  EStopSource,
  StaffRole,
  StaffRoleList,
  StaffRoleLabels,
  MatchHistoryTeam,
  challengeScore,
  isCountUpTiming,
  type LeaderboardScope,
} from '../../../src/types';
import {
  useMatchState,
  useMatchHistory,
  useChallengeLeaderboard,
  sendChallengeLeaderboardOnTv,
  sendChallengeLeaderboardScope,
  sendMatchCreate,
  sendMatchCancel,
  sendMatchAbortCountdown,
  sendMatchClear,
  sendMatchSwapStation,
  sendMatchKickStation,
  sendMatchForceStationReady,
  sendMatchSetAutoWinner,
  sendMatchRequestReady,
  sendMatchStaffIgnore,
  sendPlayGetReady,
  onPlayGetReady,
  sendStationStartMatch,
  sendStationPauseMatch,
  sendStationResumeMatch,
  sendAdminStationDisable,
  sendAdminStationEnable,
  sendAdminStationEStop,
  sendAdminStopMatch,
  sendAdminClearEStop,
  sendClearMatchHistory,
  useMatchRecordingState,
  usePublicUrl,
  matchSummaryUrl,
  serverToBrowserTime,
  useSetupConfig,
  sendMatchHoldWifi,
  useOperatorLocked,
  useSpareLabel,
} from '../hooks/useBackend';
import { MatchTimeline } from './MatchTimeline';
import { QueueNextUp } from './QueueNextUp';
import { PendingRadioChangesPanel } from './PendingRadioChanges';
import { ChallengeTallyPanel } from './ChallengeTallyPanel';
import { ChallengeLeaderboard } from './ChallengeLeaderboard';
import { RecordingButtons, RecordingIconButtons } from './MatchVideoCard';
import { CopyToClipboard } from './CopyToClipboard';
import { useDsClientStation, DsClientBlock } from './DsClientGuard';
import { OperatorBar, OperatorOnly } from './OperatorAccess';
import {
  FieldEStopControl,
  RobotsEnabledThroughStop,
  StopBlindSpotNote,
  StopPressNotes,
  stopWaitReason,
} from './FieldEStop';
import { MatchTimer, PHASE_HEX, getActiveColor } from './MatchTimer';
import { gameOf, inactiveGoalNow, teleopBoundaries } from '../utils/game';
import { teamColumn } from '../utils/teamNumber';
import { phaseLabel, formatName, isChallengeConfig, CHALLENGE_COLOR, challengeElapsed } from '../utils/matchFormat';

// ── Phase display helpers ───────────────────────────────────────────

// Muted versions for the page background
const PHASE_BG: Record<MatchPhase, string> = {
  idle: 'transparent',
  created: 'rgba(66,165,245,0.10)',
  countdown: 'rgba(255,167,38,0.12)',
  auto: 'rgba(102,187,106,0.12)',
  autoPause: 'rgba(158,158,158,0.08)',
  paused: 'rgba(255,167,38,0.12)',
  teleop: 'rgba(102,187,106,0.10)',
  endgame: 'rgba(255,167,38,0.12)',
  postMatch: 'transparent',
};

/** Muted page background; while a goal is off, tint by the scoring alliance. */
function getPageBg(matchState: MatchState): string {
  const { phase } = matchState;

  if (phase === 'teleop' || phase === 'endgame') {
    const inactive = inactiveGoalNow(matchState);
    if (inactive === 'red') return 'rgba(66,165,245,0.10)';
    if (inactive === 'blue') return 'rgba(239,83,80,0.10)';
  }

  return PHASE_BG[phase];
}

// ── Station label — uses team number, never exposes slot/radio ids ──

/** The station's team, with the robot's name when the team has another
 *  robot on the field (`all`: every station's state). */
function teamLabel(
  state: StationControlState | undefined,
  all: Partial<Record<StationName, StationControlState>> | undefined,
  spare?: (team: number) => string | undefined,
): string {
  return (state && teamLabelAmong(state, Object.values(all ?? {}), spare)) ?? '(no team)';
}

// ── Progress computation ────────────────────────────────────────────

function computeBarProgress(
  totalMatchTime: number,
  config: { autoDuration: number; pauseDuration: number; teleopDuration: number; skipAuto?: boolean },
): number {
  const countdownDuration = 3;
  // The bar always shows auto + pause + teleop (even when skipped, they're greyed not hidden)
  const barTotal = config.autoDuration + config.pauseDuration + config.teleopDuration;
  if (barTotal <= 0) return 0;
  const elapsed = Math.max(0, totalMatchTime - countdownDuration);
  if (config.skipAuto) {
    // Auto/pause are skipped in real time but still shown in bar — offset progress past them
    const skipOffset = config.autoDuration + config.pauseDuration;
    return Math.min(1, (skipOffset + elapsed) / barTotal);
  }
  return Math.min(1, elapsed / barTotal);
}

// ── Root component ──────────────────────────────────────────────────

/**
 * The dedicated match controller page at /match.
 *
 * Manages the full match lifecycle: create → setup → start → control → post-match.
 * Only this page has access to start/pause/resume/cancel/e-stop/disable controls.
 */
// ── Hold-to-start ───────────────────────────────────────────────────
// The start button must be held for the whole 3-2-1 countdown. Releasing
// before the robots enable (still in `countdown`) aborts the start with a
// fault; releasing during/after the start horn (auto onward) does nothing.
//
// The countdown replaces CreatedView with the active view, so the button
// unmounts mid-hold. Release is therefore watched at the window level from a
// module-scoped handler that outlives the button — and we defeat the implicit
// pointer capture on press so the pointerup still reaches the window on touch
// (iOS) after the button is gone.
//
// On phones, that swap left the held finger over whatever the Active view put
// there — often text. The long press then started a text selection or the
// long-press menu, the browser cancelled the pointer, and that read as a
// release: the start aborted with the finger still down. So while the start
// is held a full-screen overlay sits under the finger (nothing selectable,
// nothing reflowing), and the long-press menu and text selection are
// cancelled window-wide.
//
// Once a countdown is cancelled the server refuses a restart for a few
// seconds (MatchState.restartCooldown); the overlay says so and counts it
// down, and the button stays disabled until it runs out.
let holdArmed = false;
/** Set when the pointer is released before robots enabled — cancels the start
 *  even if it's still in flight (a quick tap releases while the phase is still
 *  locally `created`, so we also abort the moment `countdown` shows up).
 *  Expires: a start still in flight lands within a round trip, and a stale
 *  wish must never abort a later start, ours or another operator's. */
let holdAbortWantedUntil = 0;
const HOLD_ABORT_WINDOW_MS = 3000;
let holdLatestPhase: MatchPhase = 'idle';

function holdAbortWanted(): boolean {
  return Date.now() < holdAbortWantedUntil;
}

/** Robots are enabled from auto onward — once there, releasing is a no-op. */
function robotsEnabled(phase: MatchPhase): boolean {
  return phase !== 'idle' && phase !== 'created' && phase !== 'countdown';
}

/** What the hold overlay shows: nothing, the held countdown, or — after an
 *  early release — that the start was cancelled. */
type HoldOverlay = 'none' | 'holding' | 'released';
let holdOverlay: HoldOverlay = 'none';
let holdOverlayTimer: ReturnType<typeof setTimeout> | undefined;
const holdOverlayListeners = new Set<() => void>();

function setHoldOverlay(next: HoldOverlay) {
  clearTimeout(holdOverlayTimer);
  // After an early release the overlay stays up until the abort lands and the
  // page is back to setup, so the countdown view doesn't flash up and vanish
  // underneath. Bounded, for a start that never reached the countdown at all.
  if (next === 'released') holdOverlayTimer = setTimeout(() => setHoldOverlay('none'), 2500);
  if (holdOverlay === next) return;
  holdOverlay = next;
  holdOverlayListeners.forEach(listener => listener());
}

function useHoldOverlay(): HoldOverlay {
  return useSyncExternalStore(
    listener => {
      holdOverlayListeners.add(listener);
      return () => holdOverlayListeners.delete(listener);
    },
    () => holdOverlay,
  );
}

const cancelEvent = (e: Event) => e.preventDefault();

function setHoldLatestPhase(phase: MatchPhase) {
  holdLatestPhase = phase;
  // Robots are live: clear the overlay off E-Stop and the match controls, even
  // with the finger still down (letting go now does nothing).
  if (robotsEnabled(phase)) setHoldOverlay('none');
  if (!holdAbortWanted()) return;
  // A start we let go of early has now reached the countdown — abort it.
  if (phase === 'countdown') sendMatchAbortCountdown();
  // Abort took effect (back to setup, where the restart cooldown takes over
  // the overlay) or the start slipped through to enabled — either way stop
  // chasing it.
  if (phase === 'created' || robotsEnabled(phase)) {
    holdAbortWantedUntil = 0;
    setHoldOverlay('none');
  }
}

function endHold() {
  if (!holdArmed) return;
  holdArmed = false;
  window.removeEventListener('pointerup', endHold);
  window.removeEventListener('pointercancel', endHold);
  window.removeEventListener('contextmenu', cancelEvent, true);
  window.removeEventListener('selectstart', cancelEvent, true);
  // Released before robots enabled → abandon the start. Abort now if we're
  // already counting down; if the start is still in flight (phase 'created'),
  // arm the abort so setHoldLatestPhase fires it the instant countdown begins.
  if (!robotsEnabled(holdLatestPhase)) {
    holdAbortWantedUntil = Date.now() + HOLD_ABORT_WINDOW_MS;
    setHoldOverlay('released');
    if (holdLatestPhase === 'countdown') sendMatchAbortCountdown();
  } else {
    setHoldOverlay('none');
  }
}

function beginHold() {
  if (holdArmed) return;
  holdArmed = true;
  holdAbortWantedUntil = 0;
  window.addEventListener('pointerup', endHold);
  window.addEventListener('pointercancel', endHold);
  // A long press must not open the context menu or select text: either makes
  // the browser cancel the pointer, which would abort the start.
  window.addEventListener('contextmenu', cancelEvent, true);
  window.addEventListener('selectstart', cancelEvent, true);
  setHoldOverlay('holding');
  sendStationStartMatch();
}

/** Milliseconds left of the restart cooldown after a cancelled countdown
 *  (0 when there is none), ticking down on the browser clock. */
function useRestartCooldownLeft(matchState: MatchState | null): number {
  const until = matchState?.phase === 'created' ? matchState.restartCooldown?.until : undefined;
  // Fixed per cooldown, so the clock-offset smoothing can't restart the ticker
  const deadline = useMemo(() => (until === undefined ? 0 : serverToBrowserTime(until)), [until]);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setNow(Date.now());
    if (deadline <= Date.now()) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= deadline) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [deadline]);

  return Math.max(0, deadline - now);
}

/** Full-screen cover while the start is held: the 3-2-1, big, under the
 *  finger, and nothing underneath can move or be selected. Gone the moment
 *  robots enable. After a cancelled countdown it says so and counts down the
 *  restart cooldown — on every /match screen, whoever cancelled. */
function HoldToStartOverlay({
  phase,
  remainingTime,
  cooldownLeftMs,
  cancelledByLabel,
}: {
  phase: MatchPhase;
  remainingTime: number;
  cooldownLeftMs: number;
  /** The team that backed out of the countdown, or null when this page cancelled it. */
  cancelledByLabel: string | null;
}) {
  const overlay = useHoldOverlay();
  const coolingDown = cooldownLeftMs > 0;
  if (overlay === 'none' && !coolingDown) return null;
  // The cooldown wins over a hold: if a team backs out while the start is
  // still held, the countdown is gone and there is nothing left to hold for.
  const cancelled = overlay === 'released' || coolingDown;

  return (
    <Box
      onContextMenu={e => e.preventDefault()}
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: theme => theme.zIndex.modal + 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        p: 3,
        textAlign: 'center',
        color: '#fff',
        backgroundColor: 'rgba(0, 0, 0, 0.9)',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
    >
      {cancelled ? (
        <>
          <Typography variant="h4" sx={{ fontWeight: 800, color: '#ef5350' }}>
            Start cancelled
          </Typography>
          <Typography variant="h6">
            {cancelledByLabel
              ? `${cancelledByLabel} backed out of the countdown.`
              : 'The start was let go before the horn.'}
          </Typography>
          {coolingDown ? (
            <>
              <Typography variant="h6" sx={{ mt: 3 }}>
                You can start again in
              </Typography>
              <Typography
                sx={{
                  fontSize: '7rem',
                  fontWeight: 800,
                  lineHeight: 1,
                  color: '#ffa726',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {Math.ceil(cooldownLeftMs / 1000)}
              </Typography>
            </>
          ) : (
            <Typography variant="h6" sx={{ mt: 3, opacity: 0.8 }}>
              Back to setup…
            </Typography>
          )}
        </>
      ) : (
        <>
          <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: 2, textTransform: 'uppercase' }}>
            Keep holding
          </Typography>
          <Typography
            sx={{
              fontSize: '9rem',
              fontWeight: 800,
              lineHeight: 1,
              color: '#ffa726',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {phase === 'countdown' ? Math.max(1, Math.ceil(remainingTime)) : '…'}
          </Typography>
          <Typography variant="h6">Let go before the horn to abort.</Typography>
        </>
      )}
    </Box>
  );
}

/** Press-and-hold start control. Fires the countdown on press; a release before
 *  the robots enable aborts it. While held, HoldToStartOverlay covers the page. */
function HoldToStartButton({ canStart, holdDisabledReason }: { canStart: boolean; holdDisabledReason?: string }) {
  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!canStart) return;
    // Defeat implicit pointer capture so the window pointerup still fires after
    // this button unmounts at the countdown (crucial on touch / iOS).
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // No capture to release — fine.
    }
    beginHold();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.5 }}>
      {/* The label never changes: a wider one re-wrapped this row and moved
          the button out from under the finger. */}
      <Button
        variant="contained"
        color="success"
        size="large"
        disabled={!canStart}
        onPointerDown={onPointerDown}
        onContextMenu={e => e.preventDefault()}
        sx={{
          px: 6,
          py: 1.5,
          fontWeight: 'bold',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
      >
        Hold to Start
      </Button>
      {canStart ? (
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
          Hold through the 3-2-1 — let go before the horn to abort.
        </Typography>
      ) : (
        <Typography variant="body2" sx={{ textAlign: 'center', color: 'warning.main', fontWeight: 600, maxWidth: 360 }}>
          {holdDisabledReason ?? 'Not ready to start'}
        </Typography>
      )}
    </Box>
  );
}

export function MatchControlPage() {
  const spare = useSpareLabel();
  const matchState = useMatchState();
  const matchHistory = useMatchHistory();
  const leaderboard = useChallengeLeaderboard();
  const dsStation = useDsClientStation();

  // Keep the module-level hold watcher's view of the phase current so a release
  // mid-countdown makes the right call even after the button unmounts.
  useEffect(() => {
    if (matchState) setHoldLatestPhase(matchState.phase);
  }, [matchState?.phase]);
  const cooldownLeftMs = useRestartCooldownLeft(matchState);

  if (dsStation) return <DsClientBlock station={dsStation} roleNoun="the match operator" />;

  if (!matchState) {
    return (
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Typography variant="h4" sx={{ mb: 2, fontWeight: 700 }}>
          Match Control
        </Typography>
        <Typography color="text.secondary">Connecting...</Typography>
      </Container>
    );
  }

  const { phase } = matchState;
  const activeColor = getActiveColor(matchState);
  const pageBg = getPageBg(matchState);
  const showHistory = (phase === 'idle' || phase === 'postMatch') && matchHistory && matchHistory.matches.length > 0;

  return (
    <Box sx={{ minHeight: '100dvh', backgroundColor: pageBg, transition: 'background-color 1s ease' }}>
      <HoldToStartOverlay
        phase={phase}
        remainingTime={matchState.remainingTime}
        cooldownLeftMs={cooldownLeftMs}
        cancelledByLabel={
          matchState.restartCooldown?.cancelledBy
            ? teamLabel(
                matchState.stationStates[matchState.restartCooldown.cancelledBy],
                matchState.stationStates,
                spare,
              )
            : null
        }
      />
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h4" sx={{ fontWeight: 700 }}>
            Match Control
          </Typography>
          <Chip
            label={phaseLabel(phase, matchState.config)}
            sx={{
              fontWeight: 'bold',
              color: activeColor,
              borderColor: activeColor,
              transition: 'color 1s ease, border-color 1s ease',
            }}
            variant="outlined"
          />
        </Box>

        {/* The field E-Stop latch: in every phase, so once pressed its Clear
            is always on screen. */}
        <FieldEStopControl />
        <RobotsEnabledThroughStop />
        <StopBlindSpotNote />
        <EStopsOutsideMatch stationStates={matchState.stationStates} />
        <OperatorBar />

        <OperatorOnly>
          {/* Teams' Wi-Fi requests wait while a match exists; this is where the
              match manager sees them and applies them between matches. */}
          <PendingRadioChangesPanel />
          <WifiHoldSwitch />

          {/* The queue's next match, with "Set up next match" (Wi-Fi batch +
              create + join). Nothing when the queue is not in use. */}
          <QueueNextUp linkToQueue />

          {phase === 'idle' && <IdleView />}
          {phase === 'created' && <CreatedView matchState={matchState} cooldownLeftMs={cooldownLeftMs} />}
          {phase === 'postMatch' && <PostMatchView matchState={matchState} />}
        </OperatorOnly>
        {/* Not locked as a whole: its stops have to work with no login. */}
        {phase !== 'idle' && phase !== 'created' && phase !== 'postMatch' && (
          <ActiveMatchView matchState={matchState} activeColor={activeColor} />
        )}

        {showHistory && leaderboard.anyRuns && (
          <ChallengeLeaderboard
            tables={leaderboard.tables}
            emptyText="No speed challenge runs today yet."
            action={
              <>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={leaderboard.scope}
                  onChange={(_, scope: LeaderboardScope | null) => scope && sendChallengeLeaderboardScope(scope)}
                  sx={{ mb: 1 }}
                >
                  <ToggleButton value="today">Today</ToggleButton>
                  <ToggleButton value="all">All time</ToggleButton>
                </ToggleButtonGroup>
                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
                  {leaderboard.scope === 'today'
                    ? 'Ranks runs since midnight, here and on the TVs. Back to Today when pFMS restarts.'
                    : 'Ranks every run in match history, past events included, here and on the TVs. Back to Today when pFMS restarts.'}
                </Typography>
                <FormControlLabel
                  control={
                    <Switch checked={leaderboard.onTv} onChange={e => sendChallengeLeaderboardOnTv(e.target.checked)} />
                  }
                  label="Show on the scoreboard TVs"
                />
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {leaderboard.onTv
                    ? 'The TVs show the top 5 between runs. Turn this off when the speed challenge is over — it also turns off by itself when pFMS restarts.'
                    : 'For a speed challenge day: the TVs show the top 5 between runs.'}
                </Typography>
              </>
            }
          />
        )}
        {showHistory && <MatchHistorySection matches={matchHistory.matches} />}
      </Container>
    </Box>
  );
}

// ── Wi-Fi hold switch ───────────────────────────────────────────────

/** Whether teams' Wi-Fi requests wait for Apply now while a match is set up
 *  or just over. Lives here, not only in admin, because the person running
 *  matches is the one who knows whether a robot may join right now — and has
 *  no admin login. A running match holds requests whatever this says. */
function WifiHoldSwitch() {
  const setupConfig = useSetupConfig();
  if (!setupConfig) return null;
  const hold = setupConfig.config.settings.holdRadioChangesForMatch !== false;
  return (
    <Card sx={{ mb: 2 }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <FormControlLabel
          control={<Switch checked={hold} onChange={e => sendMatchHoldWifi(e.target.checked)} />}
          label="Hold teams' Wi-Fi requests while a match is set up"
        />
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {hold
            ? 'A team asking for Wi-Fi while a match is set up or just over waits for you to press Apply now, so every change goes out together between matches.'
            : 'A team asking for Wi-Fi while a match is set up or just over gets it straight away. The radio reconfigures for about 30 seconds and drops every robot’s Wi-Fi while it does. Requests still wait while a match is running.'}
        </Typography>
      </CardContent>
    </Card>
  );
}

// ── Idle view ───────────────────────────────────────────────────────

function IdleView() {
  return (
    <Card>
      <CardContent sx={{ textAlign: 'center', py: 4 }}>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
          No match in progress. Create a match to allow teams to join.
        </Typography>
        <Button
          variant="contained"
          color="primary"
          size="large"
          onClick={sendMatchCreate}
          sx={{ px: 6, py: 1.5, fontSize: '1.2rem', fontWeight: 'bold' }}
        >
          Create Match
        </Button>
      </CardContent>
    </Card>
  );
}

// ── Created view — pre-match setup ──────────────────────────────────

function CreatedView({
  matchState,
  cooldownLeftMs,
}: {
  matchState: NonNullable<ReturnType<typeof useMatchState>>;
  /** Restart cooldown left after a cancelled countdown; starting is refused until 0. */
  cooldownLeftMs: number;
}) {
  const spare = useSpareLabel();
  const { config, stationStates, readyRequested, staffStates } = matchState;

  const joinedStations = (Object.entries(stationStates) as [StationName, StationControlState | undefined][])
    .filter(([, s]) => s?.joined)
    .map(([name]) => name);

  const redStations = joinedStations.filter(s => stationStates[s]?.alliance === 'red');
  const blueStations = joinedStations.filter(s => stationStates[s]?.alliance === 'blue');

  // Start gate: ready check opened, ≥1 team joined and all joined teams ready,
  // and every non-ignored staff role ready.
  const requiredStaff = StaffRoleList.filter(r => !staffStates[r].ignored);
  const staffAllReady = requiredStaff.every(r => staffStates[r].ready);
  const stationsAllReady = joinedStations.length > 0 && joinedStations.every(s => stationStates[s]?.ready);
  const allReady = readyRequested && stationsAllReady && staffAllReady;

  const notReadyStaff = requiredStaff.filter(r => !staffStates[r].ready).map(r => StaffRoleLabels[r]);
  // Name the stations the field can't hear: their Ready button is greyed on
  // the team page, so "press Ready" alone would send staff to the wrong place.
  const notReadyTeams = joinedStations
    .filter(s => !stationStates[s]?.ready)
    .map(
      s =>
        `${teamLabel(stationStates[s], stationStates, spare)}${stationStates[s]?.dsAttached === false ? ' (DS offline)' : ''}`,
    );
  // Spell out exactly who or what is holding the start, right under the button.
  const holdDisabledReason = !readyRequested
    ? 'Ask for Ready first — nobody can ready up until the check is open.'
    : joinedStations.length === 0
      ? 'No team has joined this match yet.'
      : !stationsAllReady
        ? `Waiting for ${notReadyTeams.join(', ')} to press Ready`
        : !staffAllReady
          ? `Waiting for staff: ${notReadyStaff.join(', ')}`
          : undefined;

  // While the get-ready announcement plays, hold off starting: a countdown
  // started mid-announcement loses its 3-2-1 audio to the busy field speaker.
  // The server enforces the same hold; this just makes it visible.
  const [getReadyHold, setGetReadyHold] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onPlayGetReady(() => {
      setGetReadyHold(true);
      clearTimeout(timer);
      timer = setTimeout(() => setGetReadyHold(false), 3000);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      {/* Participants */}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1.5 }}>
            Participants
          </Typography>

          {joinedStations.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Waiting for teams to join from their control pages...
              {matchState.setupExpiresAt !== undefined &&
                ` If nobody has joined by ${new Date(serverToBrowserTime(matchState.setupExpiresAt)).toLocaleTimeString(
                  [],
                  { hour: 'numeric', minute: '2-digit' },
                )}, this match cancels itself so it does not keep holding teams' Wi-Fi requests.`}
            </Typography>
          ) : (
            <Box
              sx={{
                display: 'flex',
                gap: 4,
                flexWrap: 'wrap',
                ...teamColumn(joinedStations.map(s => teamLabel(stationStates[s], stationStates, spare))),
              }}
            >
              {/* Red Alliance */}
              <Box sx={{ flex: 1, minWidth: 200 }}>
                <Typography variant="subtitle2" sx={{ color: 'error.main', fontWeight: 700, mb: 1 }}>
                  Red Alliance
                </Typography>
                {redStations.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No teams
                  </Typography>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {redStations.map(s => (
                      <ParticipantRow
                        key={s}
                        station={s}
                        state={stationStates[s]}
                        readyRequested={readyRequested}
                        onSwap={() => sendMatchSwapStation(s)}
                        onKick={() => sendMatchKickStation(s)}
                        onForceReady={() => sendMatchForceStationReady(s)}
                      />
                    ))}
                  </Box>
                )}
              </Box>

              {/* Blue Alliance */}
              <Box sx={{ flex: 1, minWidth: 200 }}>
                <Typography variant="subtitle2" sx={{ color: 'info.main', fontWeight: 700, mb: 1 }}>
                  Blue Alliance
                </Typography>
                {blueStations.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No teams
                  </Typography>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {blueStations.map(s => (
                      <ParticipantRow
                        key={s}
                        station={s}
                        state={stationStates[s]}
                        readyRequested={readyRequested}
                        onSwap={() => sendMatchSwapStation(s)}
                        onKick={() => sendMatchKickStation(s)}
                        onForceReady={() => sendMatchForceStationReady(s)}
                      />
                    ))}
                  </Box>
                )}
              </Box>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* Staff ready-up */}
      <StaffPanel staffStates={staffStates} readyRequested={readyRequested} />

      {/* Match Config */}
      <Card sx={{ mb: 2, ...(isChallengeConfig(config) && { borderLeft: `6px solid ${CHALLENGE_COLOR}` }) }}>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1 }}>
            {isChallengeConfig(config) ? `${formatName(config)} Setup` : 'Match Configuration'}
          </Typography>
          <MatchTimeline config={config} />
        </CardContent>
      </Card>

      {/* Ready check + start controls */}
      <Card>
        <CardContent>
          <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center', flexWrap: 'wrap', alignItems: 'center' }}>
            <Button variant="outlined" color="info" disabled={getReadyHold} onClick={sendPlayGetReady}>
              📢 Get Ready
            </Button>
            {!readyRequested ? (
              <Button
                variant="contained"
                color="primary"
                size="large"
                onClick={() => sendMatchRequestReady(true)}
                sx={{ px: 4, fontWeight: 'bold' }}
              >
                Ask for Ready
              </Button>
            ) : (
              <>
                <Button variant="outlined" color="warning" onClick={() => sendMatchRequestReady(false)}>
                  Retract Ready Check
                </Button>
                <HoldToStartButton
                  canStart={allReady && !getReadyHold && cooldownLeftMs === 0 && !matchState.fieldEStop}
                  holdDisabledReason={
                    matchState.fieldEStop
                      ? 'The field E-Stop is latched — clear it above before starting.'
                      : cooldownLeftMs > 0
                        ? `Countdown cancelled — you can start again in ${Math.ceil(cooldownLeftMs / 1000)} s`
                        : (holdDisabledReason ??
                          (getReadyHold ? 'Get-ready announcement playing — a moment…' : undefined))
                  }
                />
              </>
            )}
            <Button variant="outlined" color="error" onClick={sendMatchCancel}>
              Cancel Match
            </Button>
          </Box>
          {!readyRequested && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, textAlign: 'center' }}>
              Teams and staff can&rsquo;t ready up until you open the ready check.
              {joinedStations.length === 0 && ' Waiting for teams to join…'}
            </Typography>
          )}
          {getReadyHold && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, textAlign: 'center' }}>
              Get-ready announcement playing — starting is enabled again in a moment...
            </Typography>
          )}
        </CardContent>
      </Card>
    </>
  );
}

/** Non-team staff ready-up panel — each role can be readied from its /staff
 *  page; the host toggles roles not present this match to "not required". */
function StaffPanel({
  staffStates,
  readyRequested,
}: {
  staffStates: MatchState['staffStates'];
  readyRequested: boolean;
}) {
  return (
    <Card sx={{ mb: 2 }}>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1.5 }}>
          Field Staff
        </Typography>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {StaffRoleList.map(role => {
            const s = staffStates[role];
            const statusLabel = s.ignored
              ? 'Not required'
              : s.ready
                ? 'Ready'
                : s.connected
                  ? readyRequested
                    ? 'Waiting to ready'
                    : 'Connected'
                  : 'Not connected';
            const statusColor: 'success' | 'default' | 'warning' = s.ignored
              ? 'default'
              : s.ready
                ? 'success'
                : 'warning';
            return (
              <Box
                key={role}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: 1.5,
                  py: 0.75,
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'divider',
                  opacity: s.ignored ? 0.55 : 1,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {StaffRoleLabels[role]}
                  </Typography>
                  <Chip
                    label={statusLabel}
                    color={statusColor}
                    size="small"
                    variant={s.ready ? 'filled' : 'outlined'}
                    sx={{ height: 20, fontSize: '0.7rem' }}
                  />
                </Box>
                <Button
                  size="small"
                  variant="outlined"
                  color={s.ignored ? 'primary' : 'inherit'}
                  onClick={() => sendMatchStaffIgnore(role, !s.ignored)}
                >
                  {s.ignored ? 'Require' : 'Ignore'}
                </Button>
              </Box>
            );
          })}
        </Box>
      </CardContent>
    </Card>
  );
}

/** A single participant row in the pre-match setup */
function ParticipantRow({
  state,
  readyRequested,
  onSwap,
  onKick,
  onForceReady,
}: {
  station: StationName;
  state: StationControlState | undefined;
  readyRequested: boolean;
  onSwap: () => void;
  onKick: () => void;
  /** Ready this station although the field can't hear its Driver Station.
   *  For when staff can see the DS is fine and pFMS's attachment signal is
   *  wrong (it was, for every DS, in July 2026). */
  onForceReady: () => void;
}) {
  const spare = useSpareLabel();
  const allStates = useMatchState()?.stationStates;
  const dsOffline = state?.dsAttached === false;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        px: 1.5,
        py: 0.75,
        borderRadius: 1,
        border: 1,
        borderColor: 'divider',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <TeamAvatar teamNumber={state?.teamNumber} size={22} />
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          <TeamNumber team={teamLabel(state, allStates, spare)} />
        </Typography>
        {state?.ready && <Chip label="Ready" color="success" size="small" sx={{ height: 20, fontSize: '0.7rem' }} />}
        {/* The team's Ready button is greyed while this shows: the field has
            not heard a status heartbeat from the DS for 5 s+ */}
        {dsOffline && (
          <Tooltip title="The field is not hearing from this Driver Station, so the team cannot ready up. Usually the DS app is closed or holding a stale field session — have them close and reopen it.">
            <Chip
              label="DS offline"
              color="error"
              variant="outlined"
              size="small"
              sx={{ height: 20, fontSize: '0.7rem' }}
            />
          </Tooltip>
        )}
      </Box>
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        {dsOffline && readyRequested && !state?.ready && (
          <Tooltip title="Mark this team ready even though the field can't hear its Driver Station. Only if you can see the DS is really connected — the robot will not enable otherwise.">
            <Button size="small" variant="outlined" color="warning" onClick={onForceReady}>
              Ready anyway
            </Button>
          </Tooltip>
        )}
        <Button size="small" variant="outlined" onClick={onSwap}>
          Swap
        </Button>
        <Button size="small" variant="outlined" color="error" onClick={onKick}>
          Kick
        </Button>
      </Box>
    </Box>
  );
}

// ── Active match view ───────────────────────────────────────────────

/**
 * Live "resuming in N…" readout. The server sends the wall-clock instant the
 * resume lands rather than ticking seconds at us, so this counts down locally
 * and stays smooth without a broadcast per second.
 */
function ResumeCountdown({ resumeAt }: { resumeAt: number }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, resumeAt - Date.now()));

  useEffect(() => {
    setRemaining(Math.max(0, resumeAt - Date.now()));
    const id = setInterval(() => setRemaining(Math.max(0, resumeAt - Date.now())), 100);
    return () => clearInterval(id);
  }, [resumeAt]);

  return (
    <Box sx={{ textAlign: 'center' }}>
      <Typography variant="h4" sx={{ fontWeight: 'bold', color: 'success.main', lineHeight: 1 }}>
        Resuming in {Math.ceil(remaining / 1000)}…
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Robots stay disabled until the countdown ends
      </Typography>
    </Box>
  );
}

function ActiveMatchView({
  matchState,
  activeColor,
}: {
  matchState: NonNullable<ReturnType<typeof useMatchState>>;
  activeColor: string;
}) {
  const spare = useSpareLabel();
  const { phase, remainingTime, totalMatchTime, config, stationStates, awaitingAutoWinner, resumeAt } = matchState;

  const isPaused = phase === 'paused';
  const locked = useOperatorLocked();
  const isResuming = isPaused && resumeAt !== undefined;

  const joinedStations = (Object.entries(stationStates) as [StationName, StationControlState | undefined][])
    .filter(([, s]) => s?.joined)
    .map(([name]) => name);

  const redStations = joinedStations.filter(s => stationStates[s]?.alliance === 'red');
  const blueStations = joinedStations.filter(s => stationStates[s]?.alliance === 'blue');

  const progress = useMemo(() => computeBarProgress(totalMatchTime, config), [totalMatchTime, config]);
  // A stopwatch or relay run is timed by what has elapsed, not what is left.
  const countUp = isChallengeConfig(config) && isCountUpTiming(config.challengeTiming);

  // Pulse the timer in the last 3 seconds of each game period
  const shouldPulse = useMemo(() => {
    if (remainingTime <= 0) return false;

    // Auto / countdown: pulse at end of the phase
    if (phase === 'auto' || phase === 'countdown') return remainingTime <= 3;

    // A challenge is one window with no periods — the game's boundaries are
    // measured back from its own teleop and would pulse at nonsense moments.
    if (isChallengeConfig(config)) return remainingTime <= 3;

    // During teleop/endgame: pulse at the end of each of the game's periods
    // (REBUILT: transition, shifts 1-4, endgame — 130/105/80/55/30/0 s left)
    if (phase === 'teleop' || phase === 'endgame') {
      for (const b of teleopBoundaries(gameOf(config))) {
        if (remainingTime > b && remainingTime <= b + 3) return true;
      }
    }

    return false;
  }, [phase, remainingTime, config]);

  return (
    <>
      {/* Timer and progress */}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Box sx={{ textAlign: 'center', mb: 1 }}>
            <Chip
              label={awaitingAutoWinner ? 'Awaiting Auto Winner' : phaseLabel(phase, config)}
              sx={{
                fontSize: '1.2rem',
                py: 2.5,
                px: 2,
                fontWeight: 'bold',
                color: activeColor,
                borderColor: activeColor,
                transition: 'color 1s ease, border-color 1s ease',
              }}
              variant="outlined"
            />
          </Box>
          <Box sx={{ mb: 2 }}>
            <MatchTimer
              remainingTime={countUp ? challengeElapsed(matchState) : remainingTime}
              color={activeColor}
              pulse={shouldPulse}
              countUp={countUp}
            />
          </Box>
          <MatchTimeline
            config={config}
            progress={progress}
            autoWinnerAlliance={matchState.autoWinnerAlliance}
            phase={matchState.phase}
            remainingTime={matchState.remainingTime}
          />
        </CardContent>
      </Card>

      <OperatorOnly>
        <ChallengeTallyPanel matchState={matchState} />
      </OperatorOnly>

      {/* Auto winner prompt — shown during autoPause in 'pause' mode */}
      {awaitingAutoWinner && (
        <Card sx={{ mb: 2, border: 2, borderColor: 'warning.main' }}>
          <CardContent sx={{ textAlign: 'center' }}>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 2 }}>
              Select Auto Winner
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              The match is paused until you select which alliance won autonomous.
            </Typography>
            <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
              <Button
                variant="contained"
                size="large"
                onClick={() => sendMatchSetAutoWinner('red')}
                sx={{
                  backgroundColor: '#d32f2f',
                  '&:hover': { backgroundColor: '#b71c1c' },
                  fontWeight: 'bold',
                  px: 4,
                  py: 1.5,
                  fontSize: '1.1rem',
                }}
              >
                Red Wins Auto
              </Button>
              <Button
                variant="contained"
                size="large"
                onClick={() => sendMatchSetAutoWinner('blue')}
                sx={{
                  backgroundColor: '#1565c0',
                  '&:hover': { backgroundColor: '#0d47a1' },
                  fontWeight: 'bold',
                  px: 4,
                  py: 1.5,
                  fontSize: '1.1rem',
                }}
              >
                Blue Wins Auto
              </Button>
            </Box>
          </CardContent>
        </Card>
      )}

      {/* Participants status */}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Participants
          </Typography>
          <Box
            sx={{
              display: 'flex',
              gap: 4,
              flexWrap: 'wrap',
              ...teamColumn(joinedStations.map(s => teamLabel(stationStates[s], stationStates, spare))),
            }}
          >
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography variant="subtitle2" sx={{ color: 'error.main', fontWeight: 700, mb: 0.5 }}>
                Red Alliance
              </Typography>
              {redStations.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  —
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                  {redStations.map(s => (
                    <ActiveParticipantRow key={s} station={s} state={stationStates[s]} />
                  ))}
                </Box>
              )}
            </Box>
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography variant="subtitle2" sx={{ color: 'info.main', fontWeight: 700, mb: 0.5 }}>
                Blue Alliance
              </Typography>
              {blueStations.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  —
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                  {blueStations.map(s => (
                    <ActiveParticipantRow key={s} station={s} state={stationStates[s]} />
                  ))}
                </Box>
              )}
            </Box>
          </Box>
        </CardContent>
      </Card>

      {/* Global match controls */}
      <Card>
        <CardContent>
          <Typography variant="h6" sx={{ mb: 1.5 }}>
            Match Controls
          </Typography>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {/* Abort countdown — returns to created/setup phase. The start
                button is hold-to-start, so simply letting go also aborts. */}
            {phase === 'countdown' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Button variant="outlined" color="warning" onClick={sendMatchAbortCountdown}>
                  Abort Countdown
                </Button>
                <Typography variant="caption" color="text.secondary">
                  Keep holding the start button — let go before the horn to abort.
                </Typography>
              </Box>
            )}

            {/* Pause — stays put through the whole running match so it doesn't
                jump around; just disabled when you can't pause yet (during the
                start countdown) or when auto is already paused for the
                transition. Hidden only while paused, where Resume replaces it. */}
            {!isPaused && !isResuming && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Button
                  variant="outlined"
                  color="warning"
                  disabled={phase === 'countdown' || phase === 'autoPause'}
                  onClick={sendStationPauseMatch}
                >
                  Pause Match
                </Button>
                {phase === 'autoPause' && (
                  <Typography variant="caption" color="text.secondary">
                    Auto is already paused for the transition.
                  </Typography>
                )}
              </Box>
            )}

            {/* Paused: resume */}
            {isPaused && !isResuming && (
              <Button variant="contained" color="success" disabled={locked} onClick={sendStationResumeMatch}>
                Resume
              </Button>
            )}

            {/* Resume countdown running — robots are still disabled until it ends */}
            {isResuming && (
              <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                <ResumeCountdown resumeAt={resumeAt} />
                <Button variant="outlined" color="warning" onClick={sendStationPauseMatch}>
                  Cancel Resume
                </Button>
              </Box>
            )}

            {/* Cancel Match — the way to end a match early, running or paused.
                The countdown has Abort Countdown instead, which keeps the
                match set up. The field E-Stop is at the top of the page. */}
            {phase !== 'countdown' && <CancelMatchButton />}
          </Box>
        </CardContent>
      </Card>
    </>
  );
}

/** Clears a robot's own e-stop, once its Driver Station is seen to have stopped. */
function ClearEStopButton({ station, state }: { station: StationName; state: StationControlState | undefined }) {
  return (
    <Button size="small" variant="outlined" disabled={state?.stopWaiting} onClick={() => sendAdminClearEStop(station)}>
      {state?.stopWaiting ? 'Waiting for DS' : 'Clear'}
    </Button>
  );
}

/** Robots with their own e-stop and no participant row: the team pressed E-Stop,
 *  then Leave Match. Not behind the operator code, like every clear. */
function EStopsOutsideMatch({ stationStates }: { stationStates: MatchState['stationStates'] }) {
  const spare = useSpareLabel();
  const stopped = StationNameList.filter(s => stationStates[s]?.eStopBy && !stationStates[s]?.joined);
  if (stopped.length === 0) return null;
  const waiting = stopped.filter(s => stationStates[s]?.stopWaiting).length;
  return (
    <Alert severity="error" sx={{ mb: 2, '& .MuiAlert-message': { width: '100%' } }}>
      Out of a match, e-stopped on their own:
      <Box sx={teamColumn(stopped.map(s => teamLabel(stationStates[s], stationStates, spare)))}>
        {stopped.map(s => (
          <Box key={s} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mt: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              <TeamNumber team={teamLabel(stationStates[s], stationStates, spare)} />
            </Typography>
            <ClearEStopButton station={s} state={stationStates[s]} />
          </Box>
        ))}
      </Box>
      {waiting > 0 && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {stopWaitReason(waiting)}
        </Typography>
      )}
    </Alert>
  );
}

/** Ends the match for the robots in it — disabled, then post-match as
 *  usual. Robots free-driving outside the match are untouched. Asks once:
 *  a stray tap would throw away a match the teams were in the middle of. */
function CancelMatchButton() {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Button variant="outlined" color="error" onClick={() => setConfirm(true)}>
          Cancel Match
        </Button>
        <Typography variant="caption" color="text.secondary">
          Stops only the robots in this match.
        </Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
      <Button
        variant="contained"
        color="error"
        onClick={() => {
          sendAdminStopMatch();
          setConfirm(false);
        }}
      >
        Yes, cancel the match
      </Button>
      <Button variant="outlined" onClick={() => setConfirm(false)}>
        Keep playing
      </Button>
    </Box>
  );
}

/** A participant row during an active match, with per-station disable/e-stop controls */
function ActiveParticipantRow({ station, state }: { station: StationName; state: StationControlState | undefined }) {
  const spare = useSpareLabel();
  const allStates = useMatchState()?.stationStates;
  const phase = useMatchState()?.phase;
  const locked = useOperatorLocked();
  const isEnabled = state?.enabled ?? false;
  const isEStopped = state?.eStop ?? false;
  // A robot's own e-stop records who latched it; without one, the field
  // E-Stop is what holds it, and that clears from the banner up top.
  const ownEStop = isEStopped && state?.eStopBy !== undefined;
  // Re-enable is only meaningful while robots run; A-Stop latches through auto
  const canEnable =
    (phase === 'auto' || phase === 'teleop' || phase === 'endgame') && !state?.aStop && (state?.joined ?? false);

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0.5,
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 1.5,
          py: 0.75,
          borderRadius: 1,
          border: 1,
          borderColor: isEStopped ? 'error.main' : !isEnabled ? 'warning.main' : 'divider',
          backgroundColor: isEStopped ? 'rgba(211,47,47,0.08)' : !isEnabled ? 'rgba(255,167,38,0.08)' : undefined,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TeamAvatar teamNumber={state?.teamNumber} size={22} />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            <TeamNumber team={teamLabel(state, allStates, spare)} />
          </Typography>
          {isEStopped && (
            <Chip
              label={ownEStop ? `E-STOPPED (${ESTOP_BY_LABEL[state!.eStopBy!]})` : 'FIELD E-STOP'}
              color="error"
              size="small"
              sx={{ height: 20, fontSize: '0.65rem', fontWeight: 700 }}
            />
          )}
          {!isEStopped && !isEnabled && (
            <Chip label="Disabled" color="warning" size="small" sx={{ height: 20, fontSize: '0.65rem' }} />
          )}
          {!isEStopped && isEnabled && (
            <Chip label="Enabled" color="success" size="small" sx={{ height: 20, fontSize: '0.65rem' }} />
          )}
          {/* Why Enable may do nothing: the field has not heard from this DS for 5 s+ */}
          {state?.joined && state.dsAttached === false && (
            <Chip
              label="DS offline"
              color="error"
              variant="outlined"
              size="small"
              sx={{ height: 20, fontSize: '0.65rem' }}
            />
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          {isEStopped ? (
            ownEStop && <ClearEStopButton station={station} state={state} />
          ) : (
            <>
              {/* Both buttons stay put: one that swapped Enable for Disable as soon
                as the enable landed turned a double click into an admin disable
                nobody meant (2026-09-27, on a robot whose DS was offline). */}
              <Button
                size="small"
                variant="outlined"
                color="success"
                onClick={() => sendAdminStationEnable(station)}
                disabled={isEnabled || !canEnable || locked}
              >
                Enable
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="warning"
                onClick={() => sendAdminStationDisable(station)}
                disabled={!isEnabled}
              >
                Disable
              </Button>
              <Button size="small" variant="contained" color="error" onClick={() => sendAdminStationEStop(station)}>
                E-Stop One
              </Button>
            </>
          )}
        </Box>
      </Box>
      <StopPressNotes station={station} quiet />
    </>
  );
}

const ESTOP_BY_LABEL: Record<EStopSource, string> = { ds: 'its DS', team: 'team page', staff: 'staff' };

// ── Post-match view ─────────────────────────────────────────────────

function PostMatchView({ matchState }: { matchState: NonNullable<ReturnType<typeof useMatchState>> }) {
  const spare = useSpareLabel();
  const { remainingTime, totalMatchTime, config, stationStates, endReason, autoWinnerAlliance } = matchState;

  const isCounting = remainingTime > 0;

  const joinedStations = (Object.entries(stationStates) as [StationName, StationControlState | undefined][])
    .filter(([, s]) => s?.joined)
    .map(([name]) => name);

  const redStations = joinedStations.filter(s => stationStates[s]?.alliance === 'red');
  const blueStations = joinedStations.filter(s => stationStates[s]?.alliance === 'blue');

  const progress = useMemo(() => computeBarProgress(totalMatchTime, config), [totalMatchTime, config]);

  const endReasonLabels: Record<string, string> = {
    normal: 'Match Completed',
    completed: 'Match Completed',
    stopped: 'Match Cancelled',
    estop: 'Ended by the Field E-Stop',
    abandoned: 'Match Abandoned',
    empty: 'All Teams Left',
  };

  return (
    <>
      {/* Result header + timeline */}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Box sx={{ textAlign: 'center', mb: 2 }}>
            <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
              {isCounting ? 'Counting...' : (endReasonLabels[endReason ?? ''] ?? 'Post-Match')}
            </Typography>
            {isCounting && <MatchTimer remainingTime={remainingTime} color={PHASE_HEX.postMatch} />}
            {autoWinnerAlliance && (
              <Typography
                variant="body1"
                sx={{
                  color: autoWinnerAlliance === 'red' ? 'error.main' : 'info.main',
                  fontWeight: 700,
                }}
              >
                Auto Winner: {autoWinnerAlliance === 'red' ? 'Red' : 'Blue'}
              </Typography>
            )}
          </Box>

          {/* Timeline bar at 100% (or near if still counting) */}
          <MatchTimeline
            config={config}
            progress={Math.min(1, progress)}
            autoWinnerAlliance={autoWinnerAlliance}
            phase={matchState.phase}
            remainingTime={matchState.remainingTime}
          />
        </CardContent>
      </Card>

      {/* Tally stays editable after the buzzer — a miscount is always
          noticed a few seconds too late. */}
      <ChallengeTallyPanel matchState={matchState} />

      {/* Participants — still in the match */}
      {joinedStations.length > 0 && (
        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Participants
            </Typography>
            <Box
              sx={{
                display: 'flex',
                gap: 4,
                flexWrap: 'wrap',
                ...teamColumn(joinedStations.map(s => teamLabel(stationStates[s], stationStates, spare))),
              }}
            >
              {redStations.length > 0 && (
                <Box sx={{ flex: 1, minWidth: 200 }}>
                  <Typography variant="subtitle2" sx={{ color: 'error.main', fontWeight: 700, mb: 0.5 }}>
                    Red Alliance
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {redStations.map(s => (
                      <Box
                        key={s}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          px: 1.5,
                          py: 0.5,
                          borderRadius: 1,
                          border: 1,
                          borderColor: 'divider',
                        }}
                      >
                        <TeamAvatar teamNumber={stationStates[s]?.teamNumber} size={20} />
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          <TeamNumber team={teamLabel(stationStates[s], stationStates, spare)} />
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Box>
              )}
              {blueStations.length > 0 && (
                <Box sx={{ flex: 1, minWidth: 200 }}>
                  <Typography variant="subtitle2" sx={{ color: 'info.main', fontWeight: 700, mb: 0.5 }}>
                    Blue Alliance
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {blueStations.map(s => (
                      <Box
                        key={s}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1,
                          px: 1.5,
                          py: 0.5,
                          borderRadius: 1,
                          border: 1,
                          borderColor: 'divider',
                        }}
                      >
                        <TeamAvatar teamNumber={stationStates[s]?.teamNumber} size={20} />
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          <TeamNumber team={teamLabel(stationStates[s], stationStates, spare)} />
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </Box>
              )}
            </Box>
          </CardContent>
        </Card>
      )}

      <PostMatchRecordings matchId={matchState.matchId} shareToken={matchState.shareToken} />

      {/* Actions — only when counting period is done */}
      {!isCounting && (
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
              <Button
                variant="contained"
                color="primary"
                size="large"
                onClick={sendMatchCreate}
                sx={{ px: 4, py: 1.5, fontSize: '1.1rem', fontWeight: 'bold' }}
              >
                Create New Match
              </Button>
              <Button variant="outlined" onClick={sendMatchClear}>
                Clear Match
              </Button>
            </Box>
          </CardContent>
        </Card>
      )}
    </>
  );
}

/** "Summary" opens the public page for this match; the copy button puts its
 *  URL (with the share token) on the clipboard to text to a team. */
function ShareLinkButtons({ token, size = 'small' }: { token: string; size?: 'small' | 'medium' }) {
  const publicUrl = usePublicUrl();
  const url = matchSummaryUrl(publicUrl, token);
  return (
    <>
      <Button size={size} variant="outlined" href={url} target="_blank" rel="noopener">
        Summary
      </Button>
      <CopyToClipboard text={url} tooltipText="Copy the summary link">
        <Button size={size} variant="outlined">
          Copy link
        </Button>
      </CopyToClipboard>
    </>
  );
}

/** Icon-only share controls for the history list. */
function ShareLinkIcons({ token }: { token: string }) {
  const publicUrl = usePublicUrl();
  const url = matchSummaryUrl(publicUrl, token);
  return (
    <>
      <Tooltip title="Open the match summary">
        <IconButton size="small" color="primary" href={url} target="_blank" rel="noopener">
          <OpenInNewIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <CopyToClipboard text={url} tooltipText="Copy the summary link">
        <IconButton size="small" color="primary">
          <ContentCopyIcon fontSize="small" />
        </IconButton>
      </CopyToClipboard>
    </>
  );
}

/** After the match: the QR code teams scan off the TV, the same link for
 *  copying, and one download per recorded stream ("still finalizing" until
 *  the recorder attaches the files to the history entry). */
function PostMatchRecordings({ matchId, shareToken }: { matchId?: string; shareToken?: string }) {
  const history = useMatchHistory();
  const recording = useMatchRecordingState();
  const publicUrl = usePublicUrl();
  if (!matchId) return null;
  const entry = history?.matches.find(m => m.matchId === matchId);
  const busy = recording?.activeMatchId === matchId;
  const token = shareToken ?? entry?.shareToken;
  if (!entry?.recordings?.length && !busy && !token) return null;
  return (
    <Card sx={{ mb: 2 }}>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Match Summary &amp; Video
        </Typography>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {token && (
            <Box sx={{ bgcolor: '#fff', p: 1, borderRadius: 1, lineHeight: 0 }}>
              <QRCodeSVG value={matchSummaryUrl(publicUrl, token)} size={112} marginSize={0} />
            </Box>
          )}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1, minWidth: 220 }}>
            {token && (
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <ShareLinkButtons token={token} size="medium" />
              </Box>
            )}
            {busy && !entry?.recordings?.length ? (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Finalizing the recording…
              </Typography>
            ) : entry?.recordings?.length ? (
              <RecordingButtons match={entry} size="medium" />
            ) : null}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}

// ── Match History ──────────────────────────────────────────────────

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}

function formatTimeAgo(timestamp: number): string {
  const diff = Math.floor((Date.now() - timestamp) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

const endReasonChip: Record<string, { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  normal: { label: 'Completed', color: 'success' },
  stopped: { label: 'Cancelled', color: 'warning' },
  estop: { label: 'Field E-Stop', color: 'error' },
  abandoned: { label: 'Abandoned', color: 'default' },
};

/** How the match ended, as one icon (label on hover/long-press). */
function EndReasonIcon({ reason }: { reason: string }) {
  const info = endReasonChip[reason] ?? endReasonChip.normal;
  const sx = { fontSize: 20, color: info.color === 'default' ? 'text.disabled' : `${info.color}.main` };
  const icon =
    reason === 'estop' ? (
      <DangerousIcon sx={sx} />
    ) : reason === 'stopped' ? (
      <StopCircleIcon sx={sx} />
    ) : reason === 'abandoned' ? (
      <CancelIcon sx={sx} />
    ) : (
      <CheckCircleIcon sx={sx} />
    );
  return (
    <Tooltip title={info.label}>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>{icon}</Box>
    </Tooltip>
  );
}

/** One alliance's teams for the history grid: avatars + numbers, in the
 *  alliance colour, anchored toward the score so the red|blue split lines up
 *  on every row regardless of how many teams played. */
function HistoryTeams({
  teams,
  all,
  at,
  color,
  align,
}: {
  teams: MatchHistoryTeam[];
  /** When the match started. */
  at: number;
  /** Every team in the match, both alliances: a team that ran two robots is
   *  named with the robot's name. */
  all: MatchHistoryTeam[];
  color: string;
  align: 'left' | 'right';
}) {
  // Named as on the day of the match.
  const spare = useSpareLabel(at);
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        columnGap: 1,
        justifyContent: align === 'right' ? 'flex-end' : 'flex-start',
      }}
    >
      {teams.map(t => (
        <Box key={t.station} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}>
          <TeamAvatar teamNumber={t.teamNumber} size={16} />
          <Typography variant="body2" sx={{ fontWeight: 500, color }}>
            <TeamNumber team={teamLabelAmong(t, all, spare)} />
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function MatchHistorySection({ matches }: { matches: MatchHistoryEntry[] }) {
  // Show most recent first
  const reversed = [...matches].reverse();

  return (
    <Card sx={{ mt: 3 }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h6">Match History</Typography>
          <Button size="small" color="inherit" onClick={sendClearMatchHistory} sx={{ opacity: 0.6 }}>
            Clear
          </Button>
        </Box>

        <Box
          sx={{
            display: 'grid',
            // #  | red teams | red score | — | blue score | blue teams | duration | actions | end | ago
            // Every row shares these columns, so they line up down the list. The
            // teams get what's left over, and wrap before they'd be cut off.
            gridTemplateColumns:
              'auto minmax(min-content, 1fr) auto auto auto minmax(min-content, 1fr) repeat(4, auto)',
            columnGap: 1,
            rowGap: 1,
            overflowX: 'auto',
            ...teamColumn(matches.flatMap(m => m.teams.map(t => t.teamNumber))),
          }}
        >
          {reversed.map((match, i) => (
            <MatchHistoryRow key={match.startedAt} match={match} index={matches.length - i} />
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}

/** One alliance's score: human-reviewed value when available (with the sensor
 *  count struck through if it disagreed), otherwise the live sensor count. */
function HistoryScore({
  score,
  review,
  color,
  align,
  won,
}: {
  score: number;
  review?: { score: number };
  color: string;
  align: 'left' | 'right';
  won: boolean;
}) {
  const disagrees = review !== undefined && review.score !== score;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 0.5,
        flexDirection: align === 'right' ? 'row' : 'row-reverse',
      }}
    >
      {disagrees && (
        <Typography variant="caption" sx={{ color: 'text.disabled', textDecoration: 'line-through' }}>
          {score}
        </Typography>
      )}
      <Typography variant="h6" sx={{ fontWeight: 700, color, minWidth: 40, textAlign: align, opacity: won ? 1 : 0.6 }}>
        {review?.score ?? score}
      </Typography>
    </Box>
  );
}

/** A challenge run's result in a history row — laps, or a finishing time. */
function ChallengeResult({ label, color, align }: { label: string; color: string; align: 'left' | 'right' }) {
  return (
    <Typography variant="body2" sx={{ color, fontWeight: 700, fontFamily: 'monospace', textAlign: align }}>
      {label}
    </Typography>
  );
}

/** What a challenge run's row shows in place of a ball score: laps, or the
 *  finishing time for a stopwatch run. */
function challengeResultLabel(match: MatchHistoryEntry, alliance: Alliance): string | null {
  if (!match.challenge) return null;
  const tally = match.challenge.tally[alliance];
  if (!tally) return null;
  const { laps, seconds } = challengeScore(tally, match.challenge.timing, match.challenge);
  if (isCountUpTiming(match.challenge.timing)) return seconds === null ? 'DNF' : `${seconds.toFixed(1)}s`;
  return `${laps}`;
}

function MatchHistoryRow({ match, index }: { match: MatchHistoryEntry; index: number }) {
  const redTeams = match.teams.filter(t => t.alliance === 'red');
  const blueTeams = match.teams.filter(t => t.alliance === 'blue');
  const redChallenge = challengeResultLabel(match, 'red');
  const blueChallenge = challengeResultLabel(match, 'blue');
  // Winner from the best-known score: human review beats the sensor count
  const redFinal = match.review?.red?.score ?? match.redScore;
  const blueFinal = match.review?.blue?.score ?? match.blueScore;
  const redWon = redFinal > blueFinal;
  const blueWon = blueFinal > redFinal;
  const fullyReviewed = match.review?.red !== undefined && match.review?.blue !== undefined;

  return (
    <Box
      sx={{
        display: 'grid',
        gridColumn: '1 / -1',
        gridTemplateColumns: 'subgrid',
        alignItems: 'center',
        px: 1.5,
        py: 0.75,
        borderRadius: 1,
        border: 1,
        borderColor: 'divider',
      }}
    >
      <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.secondary' }}>
        #{index}
      </Typography>
      <HistoryTeams teams={redTeams} all={match.teams} at={match.startedAt} color="error.main" align="right" />
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        {redChallenge !== null ? (
          <ChallengeResult label={redChallenge} color="error.main" align="right" />
        ) : (
          <HistoryScore
            score={match.redScore}
            review={match.review?.red}
            color="error.main"
            align="right"
            won={redWon}
          />
        )}
      </Box>
      <Typography variant="body2" sx={{ color: 'text.disabled', fontWeight: 300, textAlign: 'center' }}>
        {match.challenge
          ? match.challenge.timing === 'relay'
            ? '🏁'
            : match.challenge.timing === 'stopwatch'
              ? '⏱'
              : '↻'
          : '—'}
      </Typography>
      <Box sx={{ display: 'flex', justifyContent: 'flex-start' }}>
        {blueChallenge !== null ? (
          <ChallengeResult label={blueChallenge} color="info.main" align="left" />
        ) : (
          <HistoryScore
            score={match.blueScore}
            review={match.review?.blue}
            color="info.main"
            align="left"
            won={blueWon}
          />
        )}
      </Box>
      <HistoryTeams teams={blueTeams} all={match.teams} at={match.startedAt} color="info.main" align="left" />
      <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'right', whiteSpace: 'nowrap' }}>
        {formatDuration(match.durationSeconds)}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <RecordingIconButtons match={match} />
        {match.shareToken && <ShareLinkIcons token={match.shareToken} />}
        {match.reviewUrl && (
          <Tooltip title={fullyReviewed ? 'Reviewed — open the review' : 'Review the video and scores'}>
            <IconButton
              size="small"
              color={fullyReviewed ? 'success' : 'primary'}
              href={match.reviewUrl}
              target="_blank"
              rel="noopener"
            >
              {fullyReviewed ? <TaskAltIcon fontSize="small" /> : <RateReviewIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <EndReasonIcon reason={match.endReason} />
      <Typography variant="caption" sx={{ color: 'text.disabled', textAlign: 'right', whiteSpace: 'nowrap' }}>
        {formatTimeAgo(match.endedAt)}
      </Typography>
    </Box>
  );
}
