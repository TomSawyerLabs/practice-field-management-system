import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import { TeamAvatar } from './TeamAvatar';
import { TeamNumber } from './TeamNumber';
import { teamColumn } from '../utils/teamNumber';
import {
  StationNameList,
  type PendingChangeView,
  type RadioHoldReason,
  type StagedStationChange,
  type StationName,
} from '../../../src/types';
import { idleReleaseMinutes, prettyStationName, teamOfSsid } from '../../../src/utils';
import {
  useLatest,
  useMatchState,
  usePendingCommitState,
  useSetupConfig,
  sendApplyConfig,
  sendCancelPendingChange,
} from '../hooks/useBackend';

export { teamOfSsid };

/** One line for a waiting change, named by robot — never by slot. */
export function describePendingChange(change: PendingChangeView): string {
  if (change.kind === 'enable') {
    return change.station
      ? `${change.ssid} joins the field`
      : `${change.ssid} is waiting for a free station — the field is full`;
  }
  if (change.reason === 'postMatch')
    return `${change.ssid} leaves the field — the match is over and it hasn't asked to stay`;
  if (change.reason === 'idle') return `${change.ssid} leaves the field — off the Wi-Fi while a team waits`;
  return `${change.ssid} leaves the field`;
}

/** One line for a station change, named by robot — never by slot — so the
 *  same words work for teams and staff. `current` is what the radio has now. */
export function describeStationChange(change: StagedStationChange | null, current: string | undefined): string {
  if (change === null) return current ? `${current} leaves the field` : 'nothing to release';
  if (!current) return `${change.ssid} joins the field`;
  if (current === change.ssid) return `${change.ssid} is re-applied`;
  return `${current} is replaced by ${change.ssid}`;
}

/** What happens to a robot in line for a full field, in the audience's
 *  words. `idleMinutes` is the idleReleaseMinutes setting (0 = off). */
export function fullFieldText(audience: 'team' | 'staff', idleMinutes: number): string {
  const idle =
    idleMinutes > 0
      ? ` pFMS also releases a robot that has been off the field Wi-Fi for ${idleMinutes} min to make room.`
      : '';
  return audience === 'team'
    ? `The field is full, so your robot is in line. It joins as soon as a robot leaves the field.${idle}`
    : `In line: the field is full. It joins as soon as a robot leaves; Apply now has nothing to do for it.${idle}`;
}

/** Why held requests are waiting, in the audience's words. */
export function holdReasonText(hold: RadioHoldReason | undefined, audience: 'team' | 'staff', idleMinutes = 0): string {
  if (hold === 'full') return fullFieldText(audience, idleMinutes);
  if (hold === 'admin') {
    return audience === 'team'
      ? 'Field staff are holding Wi-Fi changes right now. Yours goes through when they apply it.'
      : 'Held because "Hold Wi-Fi changes" is on. Nothing reaches the radio until you press Apply now.';
  }
  if (hold === 'pending') {
    return audience === 'team'
      ? 'Other Wi-Fi changes are waiting for field staff. Yours goes through with them when staff apply.'
      : 'Waiting for you. Nothing reaches the radio until you press Apply now.';
  }
  return audience === 'team'
    ? 'A match is set up on the field. Field staff apply Wi-Fi changes between matches.'
    : 'Held while a match exists. Press Apply now between matches to send them to the radio — they do not go on their own.';
}

export const DEFERRED_TEXT_TEAM =
  'Waiting for every robot on the field to be disabled. Your robot joins the field right after.';
export const DEFERRED_TEXT_STAFF =
  'Applied, waiting for every robot to be disabled — the radio reconfigures right after.';

type ChangeLine = { station: StationName; change: StagedStationChange | null };

function entries(changes: Record<string, StagedStationChange | null> | undefined): ChangeLine[] {
  if (!changes) return [];
  return StationNameList.filter(s => s in changes).map(station => ({ station, change: changes[station] ?? null }));
}

function ChangeLines({ lines, showSlot }: { lines: ChangeLine[]; showSlot: boolean }) {
  const latest = useLatest();
  const radio = latest?.radioUpdate?.stationStatuses;
  const currentOn = (station: StationName) => radio?.[station]?.ssid || undefined;
  const texts = lines.map(l => describeStationChange(l.change, currentOn(l.station)));
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, my: 1, ...teamColumn(texts) }}>
      {lines.map(({ station, change }, i) => {
        const current = currentOn(station);
        const team = teamOfSsid(change?.ssid ?? current);
        return (
          <Box key={station} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TeamAvatar teamNumber={team} size={24} />
            <Typography variant="body2">
              <TeamNumber team={texts[i]} />
            </Typography>
            {showSlot && (
              <Chip label={prettyStationName(station)} size="small" variant="outlined" sx={{ height: 20 }} />
            )}
          </Box>
        );
      })}
    </Box>
  );
}

/** The pending list itself, one line per change in the order asked, each
 *  with a ✕ so staff can withdraw it (keep a robot the match end queued to
 *  leave, or drop a request). */
function PendingChangeLines({ changes }: { changes: PendingChangeView[] }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, my: 1, ...teamColumn(changes.map(c => c.ssid)) }}>
      {changes.map(change => (
        <Box key={change.id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TeamAvatar teamNumber={teamOfSsid(change.ssid)} size={24} />
          <Typography variant="body2" sx={{ flex: 1 }}>
            <TeamNumber team={describePendingChange(change)} />
          </Typography>
          {change.station && (
            <Chip label={prettyStationName(change.station)} size="small" variant="outlined" sx={{ height: 20 }} />
          )}
          <Tooltip title={change.kind === 'release' ? 'Keep this robot on the field' : 'Withdraw this request'}>
            <IconButton size="small" aria-label="withdraw" onClick={() => sendCancelPendingChange(change.id)}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ))}
    </Box>
  );
}

/** Every robot the radio currently has, with its link and enable state, so
 *  staff can see who a reconfigure is about to interrupt. */
function RobotsOnField() {
  const latest = useLatest();
  const matchState = useMatchState();
  const radio = latest?.radioUpdate?.stationStatuses;
  const robots = StationNameList.flatMap(station => {
    const ssid = radio?.[station]?.ssid;
    if (!ssid) return [];
    const linked = radio?.[station]?.isLinked ?? false;
    const enabled = matchState?.stationStates[station]?.enabled ?? false;
    return [{ station, ssid, linked, enabled }];
  });
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', mt: 1 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', mr: 0.5 }}>
        Robots on the field:
      </Typography>
      {robots.length === 0 ? (
        <Typography variant="body2" sx={{ color: 'text.disabled' }}>
          none
        </Typography>
      ) : (
        robots.map(r => (
          <Chip
            key={r.station}
            size="small"
            label={`${r.ssid} · ${r.enabled ? 'enabled' : r.linked ? 'linked' : 'not linked'}`}
            color={r.enabled ? 'success' : r.linked ? 'default' : 'warning'}
            variant={r.enabled ? 'filled' : 'outlined'}
            sx={{ fontFamily: 'monospace' }}
          />
        ))
      )}
    </Box>
  );
}

/**
 * Staff view of everything waiting to reach the radio: the pending list
 * (with an "Apply now" button), changes waiting for robots to be disabled,
 * and the robots a reconfigure would interrupt. Renders nothing when nothing
 * waits.
 */
export function PendingRadioChangesPanel() {
  const pending = usePendingCommitState();
  const matchState = useMatchState();
  const setupConfig = useSetupConfig();
  const idleMinutes = idleReleaseMinutes(setupConfig?.config.settings ?? {});
  const held = pending.changes ?? [];
  const deferred = entries(pending.deferredChanges);
  if (!pending.pending || (held.length === 0 && deferred.length === 0)) return null;

  const phase = matchState?.phase ?? 'idle';
  const matchRunning = phase !== 'idle' && phase !== 'created' && phase !== 'postMatch';
  const anyEnabled = StationNameList.some(s => matchState?.stationStates[s]?.enabled);

  return (
    <Card sx={{ mb: 2, borderLeft: '6px solid', borderColor: 'warning.main' }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h6">Wi-Fi changes waiting</Typography>
          {held.length > 0 && pending.hold !== 'full' && (
            <Button variant="contained" color="warning" disabled={matchRunning} onClick={sendApplyConfig}>
              Apply now
            </Button>
          )}
        </Box>

        {held.length > 0 && (
          <>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
              {holdReasonText(pending.hold, 'staff', idleMinutes)}
            </Typography>
            <PendingChangeLines changes={held} />
          </>
        )}

        {deferred.length > 0 && (
          <>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
              {DEFERRED_TEXT_STAFF}
            </Typography>
            <ChangeLines lines={deferred} showSlot />
          </>
        )}

        <RobotsOnField />

        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
          Applying reconfigures the radio for about 30 seconds and drops every robot&apos;s Wi-Fi while it does.
          {matchRunning
            ? ' Apply now is available once the match ends.'
            : anyEnabled
              ? ' Robots are enabled right now: the radio reconfigures as soon as they are all disabled.'
              : ''}
        </Typography>
      </CardContent>
    </Card>
  );
}
