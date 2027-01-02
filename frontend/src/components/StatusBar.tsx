import { useState, useEffect, type ReactNode } from 'react';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import Button from '@mui/material/Button';
import GitHubIcon from '@mui/icons-material/GitHub';
import ScoreboardIcon from '@mui/icons-material/Scoreboard';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import { useConnectivity, ConnectivityState } from '../hooks/useConnectivity';
import { usePendingCommitState, useLatest, useServerStartTime, serverToBrowserTime } from '../hooks/useBackend';
import { StationNameList, type StagedStationChange } from '../../../src/types';
import { useSupportWidget } from './SupportChatWidget';
import { ReconfigureHeaderFill, ReconfigureHeaderLabel } from './ReconfigureNotice';
import type { ReconfigProgress } from '../hooks/useReconfigProgress';
import {
  describeStationChange,
  describePendingChange,
  holdReasonText,
  DEFERRED_TEXT_TEAM,
} from './PendingRadioChanges';

type DotColor = 'success.main' | 'error.main' | 'warning.main' | 'text.disabled';

/** The bar is thin for a mouse. On a touch screen it grows to fit thumb targets. */
const TOUCH = '@media (pointer: coarse)';
// Square, not MUI's circle: a round button leaves dead corners between neighbours.
const LINK_BUTTON = { p: 0, [TOUCH]: { width: 44, height: 44, borderRadius: 1 } };
const LINK_ICON = { fontSize: 14, [TOUCH]: { fontSize: 24 } };
/** Get Help is what a team reaches for when something is wrong: the biggest icon. */
const SUPPORT_ICON = { fontSize: 14, [TOUCH]: { fontSize: 30 } };

function StatusDot({ color, label, tooltip }: { color: DotColor; label: string; tooltip: string }) {
  return (
    <Tooltip title={tooltip} arrow>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mx: 1, cursor: 'default' }}>
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: color,
            flexShrink: 0,
          }}
        />
        <Typography variant="caption" sx={{ fontSize: '0.7rem', color: 'text.secondary', userSelect: 'none' }}>
          {label}
        </Typography>
      </Box>
    </Tooltip>
  );
}

function formatUptime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function UptimeDisplay({ serverStartTime }: { serverStartTime: number }) {
  const [uptime, setUptime] = useState(() => Date.now() - serverToBrowserTime(serverStartTime));

  useEffect(() => {
    setUptime(Date.now() - serverToBrowserTime(serverStartTime));
    const interval = setInterval(() => {
      setUptime(Date.now() - serverToBrowserTime(serverStartTime));
    }, 1000);
    return () => clearInterval(interval);
  }, [serverStartTime]);

  // Hide after 1 hour — uptime is only interesting shortly after a restart
  if (uptime >= 3_600_000) return null;

  return (
    <Tooltip title="Backend uptime" arrow>
      <Typography
        variant="caption"
        sx={{ fontSize: '0.7rem', color: 'text.secondary', userSelect: 'none', mx: 1, cursor: 'default' }}
      >
        {formatUptime(uptime)}
      </Typography>
    </Tooltip>
  );
}

function getInternetIndicator(state: ConnectivityState) {
  if (state.internet === 'checking') return { color: 'text.disabled' as DotColor, tooltip: 'Checking internet...' };
  if (state.internet === 'ok') return { color: 'success.main' as DotColor, tooltip: 'Internet reachable' };
  return { color: 'error.main' as DotColor, tooltip: 'Internet unreachable' };
}

function getPfmsIndicator(state: ConnectivityState) {
  if (state.wsConnected) return { color: 'success.main' as DotColor, tooltip: 'PFMS connected' };
  return { color: 'error.main' as DotColor, tooltip: 'PFMS disconnected' };
}

function SupportCalloutBubble({ onClick }: { onClick: () => void }) {
  return (
    <Box
      onClick={onClick}
      sx={{
        position: 'absolute',
        top: '100%',
        right: 0,
        mt: 0.75,
        px: 1.5,
        py: 0.75,
        backgroundColor: 'warning.main',
        color: 'warning.contrastText',
        borderRadius: 1.5,
        fontSize: '0.7rem',
        fontWeight: 'bold',
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        boxShadow: 3,
        zIndex: 1,
        // Speech bubble arrow pointing up
        '&::before': {
          content: '""',
          position: 'absolute',
          top: -6,
          right: 4,
          [TOUCH]: { right: 16 }, // the middle of the larger button
          width: 0,
          height: 0,
          borderLeft: '6px solid transparent',
          borderRight: '6px solid transparent',
          borderBottom: '6px solid',
          borderBottomColor: 'warning.main',
        },
        animation: 'supportBubblePulse 2s ease-in-out infinite',
        '@keyframes supportBubblePulse': {
          '0%, 100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.03)' },
        },
      }}
    >
      Click here for immediate help!
    </Box>
  );
}

function SupportButton() {
  const [noticed, setNoticed] = useState(() => localStorage.getItem('support-noticed') === 'true');

  try {
    const { openWidget, unreadCount } = useSupportWidget();
    const handleClick = () => {
      if (!noticed) {
        localStorage.setItem('support-noticed', 'true');
        setNoticed(true);
      }
      openWidget();
    };
    return (
      <Box sx={{ position: 'relative' }}>
        <Tooltip title="Get Help / Report Issue" arrow disableHoverListener={!noticed}>
          <IconButton onClick={handleClick} size="small" sx={{ ...LINK_BUTTON, color: 'warning.main' }}>
            <Badge
              badgeContent={unreadCount || undefined}
              color="error"
              invisible={!unreadCount}
              sx={{ '& .MuiBadge-badge': { fontSize: '0.55rem', minWidth: 14, height: 14 } }}
            >
              <SupportAgentIcon sx={SUPPORT_ICON} />
            </Badge>
          </IconButton>
        </Tooltip>
        {!noticed && <SupportCalloutBubble onClick={handleClick} />}
      </Box>
    );
  } catch {
    // No SupportWidgetProvider — fall back to link
    const handleClick = () => {
      localStorage.setItem('support-noticed', 'true');
      setNoticed(true);
    };
    return (
      <Box sx={{ position: 'relative' }}>
        <Tooltip title="Get Help / Report Issue" arrow disableHoverListener={!noticed}>
          <IconButton
            component="a"
            href="/support"
            size="small"
            sx={{ ...LINK_BUTTON, color: 'warning.main' }}
            onClick={handleClick}
          >
            <SupportAgentIcon sx={SUPPORT_ICON} />
          </IconButton>
        </Tooltip>
        {!noticed && <SupportCalloutBubble onClick={handleClick} />}
      </Box>
    );
  }
}

/** What is waiting to reach the radio and why. Named by robot, never by
 *  slot — this bar is on every page, including the teams' — and never a
 *  passphrase. There is nothing for a team to do about it; staff apply held
 *  changes from the match or admin page. */
function PendingChangeList() {
  const pending = usePendingCommitState();
  const latest = useLatest();
  const radio = latest?.radioUpdate?.stationStatuses;
  const lines = (changes: Record<string, StagedStationChange | null> | undefined) =>
    StationNameList.filter(s => changes && s in changes).map(s =>
      describeStationChange(changes![s] ?? null, radio?.[s]?.ssid || undefined),
    );
  const held = pending.changes ? pending.changes.map(describePendingChange) : lines(pending.stagedChanges);
  const deferred = lines(pending.deferredChanges);
  const group = (title: string, items: string[]) =>
    items.length > 0 && (
      <Box sx={{ mb: 0.5 }}>
        <Box sx={{ fontWeight: 700 }}>{title}</Box>
        {items.map(l => (
          <Box key={l} sx={{ whiteSpace: 'nowrap' }}>
            • {l}
          </Box>
        ))}
      </Box>
    );
  return (
    <Box sx={{ fontSize: '0.75rem' }}>
      {group(holdReasonText(pending.hold, 'team'), held)}
      {group(DEFERRED_TEXT_TEAM, deferred)}
      {held.length === 0 && deferred.length === 0 && 'Wi-Fi changes are waiting to reach the radio.'}
    </Box>
  );
}

export function StatusBar({
  problems,
  reconfigure,
}: {
  /** The chip that says how many problems there are. */
  problems?: ReactNode;
  /** A radio reconfigure to show as a progress fill across the bar. `onShow`
   *  is set when there is a hidden banner to bring back. */
  reconfigure?: { progress: ReconfigProgress; onShow?: () => void };
}) {
  const connectivity = useConnectivity();
  const internet = getInternetIndicator(connectivity);
  const pfms = getPfmsIndicator(connectivity);
  const pending = usePendingCommitState();
  const serverStartTime = useServerStartTime();

  return (
    <Box
      sx={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: 24,
        px: 1,
        [TOUCH]: { height: 'auto', pr: 0.5 },
        backgroundColor: pending.pending ? 'info.dark' : 'background.paper',
        borderBottom: 1,
        borderColor: 'divider',
        transition: 'background-color 0.3s',
      }}
    >
      {reconfigure && <ReconfigureHeaderFill progress={reconfigure.progress} />}
      <Box
        sx={{
          position: 'relative', // above the reconfigure fill
          display: 'flex',
          alignItems: 'center',
          // Beside the larger icons a narrow phone has no room for every status on one line
          [TOUCH]: { flex: 1, minWidth: 0, flexWrap: 'wrap' },
        }}
      >
        <StatusDot color={internet.color} label="Internet" tooltip={internet.tooltip} />
        <StatusDot color={pfms.color} label="PFMS" tooltip={pfms.tooltip} />
        {problems}
        {serverStartTime != null && <UptimeDisplay serverStartTime={serverStartTime} />}
        {pending.pending && (
          <Tooltip title={<PendingChangeList />} arrow enterTouchDelay={0} leaveTouchDelay={4000}>
            <Typography
              component="span"
              sx={{ ml: 1, fontSize: '0.65rem', lineHeight: 1.2, cursor: 'default', whiteSpace: 'nowrap' }}
            >
              ⏳ Wi-Fi changes waiting
            </Typography>
          </Tooltip>
        )}
        {reconfigure && <ReconfigureHeaderLabel progress={reconfigure.progress} onShow={reconfigure.onShow} />}
      </Box>
      <Box
        sx={{
          position: 'absolute',
          right: 4,
          display: 'flex',
          gap: 0.5,
          alignItems: 'center',
          [TOUCH]: { position: 'static', gap: 0, flexShrink: 0 },
        }}
      >
        <SupportButton />
        <Tooltip title="Scoreboard" arrow>
          <IconButton
            component="a"
            href="/scores"
            target="_blank"
            size="small"
            sx={{ ...LINK_BUTTON, color: 'text.secondary' }}
          >
            <ScoreboardIcon sx={LINK_ICON} />
          </IconButton>
        </Tooltip>
        <Tooltip title="View source on GitHub" arrow>
          <IconButton
            component="a"
            href="https://github.com/TomSawyerLabs/practice-field-management-system"
            target="_blank"
            rel="noopener"
            size="small"
            sx={{ ...LINK_BUTTON, color: 'text.secondary' }}
          >
            <GitHubIcon sx={LINK_ICON} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}
