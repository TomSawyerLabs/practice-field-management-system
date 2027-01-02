import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import VideocamOffIcon from '@mui/icons-material/VideocamOff';
import type { RecordingInventoryEntry, RecordingInventoryFile, RecordingStorage } from '../../../src/types';
import {
  matchSummaryUrl,
  sendDeleteRecording,
  sendDeleteRecordingsBefore,
  useMatchRecordingState,
  usePublicUrl,
  useRecordingsInventory,
} from '../hooks/useBackend';
import { recordingSidecarUrl, recordingThumbUrl, recordingUrl } from './MatchVideoCard';
import { TeamNumber } from './TeamNumber';
import { teamColumn } from '../utils/teamNumber';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sizes in the units the free-space floor, `df -h` and the Slack notes use
 *  (GB = 1024³ bytes), so the numbers on this page agree with them. */
function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}

/** Every time on this page is the local time of whoever is reading it —
 *  `toLocaleString` with no timezone override. Recordings are talked about
 *  on the field ("the 7:40 run"), never in UTC. */
function formatWhen(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The same instant with its date, seconds and zone spelled out, for the
 *  expanded detail where there is room to be unambiguous. */
function formatWhenFull(ts: number): string {
  return new Date(ts).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' });
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** The files worth offering a player for: a failed capture wrote nothing. */
function playable(entry: RecordingInventoryEntry): RecordingInventoryFile[] {
  return (entry.files ?? []).filter(f => f.status !== 'failed');
}

/**
 * /recordings → Recordings on disk: every match and practice run that is
 * still stored, how much space they take and how much is left. Anyone may
 * watch them; a logged-in admin also gets the delete buttons (the server
 * refuses everyone else's). The retention sweep is the automatic policy
 * (Admin → Video); this is the eyes and the manual lever.
 *
 * Every row opens into the videos themselves, because deciding whether a
 * directory is worth keeping — or noticing a stream that has been pointed at
 * the wrong camera all evening — takes seeing it, not just its size.
 */
export function RecordingsInventorySection({ isAdmin }: { isAdmin: boolean }) {
  const [inv, refresh] = useRecordingsInventory();
  const live = useMatchRecordingState();
  const publicUrl = usePublicUrl();
  const [showAll, setShowAll] = useState(false);
  const [olderThanDays, setOlderThanDays] = useState('30');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const stats = useMemo(() => {
    if (!inv) return null;
    const entries = inv.entries;
    const total = entries.reduce((n, e) => n + e.bytes, 0);
    const now = inv.scannedAt;
    const recent = entries.filter(e => e.startedAt && now - e.startedAt < 7 * DAY_MS);
    const recentOf = (kind: RecordingInventoryEntry['kind']) =>
      recent.filter(e => e.kind === kind).reduce((n, e) => n + e.bytes, 0) / 7;
    const clipsPerDay = recentOf('practice');
    const matchesPerDay = recentOf('match');
    const timelapsePerDay = inv.storage.timelapseRecentBytes / 7;
    const perDay = clipsPerDay + matchesPerDay + timelapsePerDay;
    // Clips level off at a week's worth; what keeps growing is the rest.
    const growth = matchesPerDay + timelapsePerDay;
    const daysLeft = inv.diskFreeBytes !== undefined && growth > 0 ? inv.diskFreeBytes / growth : undefined;
    const oldest = entries.reduce<number | undefined>(
      (o, e) => (e.startedAt && (o === undefined || e.startedAt < o) ? e.startedAt : o),
      undefined,
    );
    const byTeam = new Map<number, { bytes: number; count: number }>();
    for (const e of entries) {
      for (const t of e.teams.length ? e.teams : [0]) {
        const cur = byTeam.get(t) ?? { bytes: 0, count: 0 };
        cur.bytes += e.bytes / Math.max(1, e.teams.length);
        cur.count++;
        byTeam.set(t, cur);
      }
    }
    return {
      total,
      count: entries.length,
      matches: entries.filter(e => e.kind === 'match').length,
      runs: entries.filter(e => e.kind === 'practice').length,
      perDay,
      clipsPerDay,
      matchesPerDay,
      timelapsePerDay,
      daysLeft,
      oldest,
      byTeam: [...byTeam.entries()].sort((a, b) => b[1].bytes - a[1].bytes),
    };
  }, [inv]);

  const olderDays = Number.parseInt(olderThanDays, 10);
  const olderCutoff = Number.isInteger(olderDays) && olderDays >= 0 ? Date.now() - olderDays * DAY_MS : null;
  const olderCount = inv && olderCutoff !== null ? inv.entries.filter(e => (e.startedAt ?? 0) < olderCutoff).length : 0;
  const olderBytes =
    inv && olderCutoff !== null
      ? inv.entries.filter(e => (e.startedAt ?? 0) < olderCutoff).reduce((n, e) => n + e.bytes, 0)
      : 0;

  const rows = inv ? (showAll ? inv.entries : inv.entries.slice(0, 25)) : [];

  return (
    <Card sx={{ mt: 2 }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
          {/* Disk management is the admin's view; everyone else came to watch. */}
          <Typography variant="h5">{isAdmin ? 'Recordings on Disk' : 'Videos'}</Typography>
          {live?.activeMatchId && <Chip size="small" color="error" label="● Recording a match" />}
          <Button size="small" onClick={refresh}>
            Refresh
          </Button>
        </Box>

        {!inv || !stats ? (
          <Typography variant="body2" color="text.secondary">
            Scanning…
          </Typography>
        ) : (
          <>
            {!isAdmin && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
                Every match and practice run still kept: match videos for {inv.retentionDays} days, practice runs for{' '}
                {inv.practiceRetentionDays}.
              </Typography>
            )}
            {isAdmin && (
              <>
                <StorageBar storage={inv.storage} minFreeBytes={inv.minFreeBytes} />

                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
                  The last 7 days added <strong>{formatSize(stats.perDay)}/day</strong> (team clips{' '}
                  {formatSize(stats.clipsPerDay)}, match videos {formatSize(stats.matchesPerDay)}, timelapse{' '}
                  {formatSize(stats.timelapsePerDay)}). Team clips are deleted after {inv.practiceRetentionDays} days,
                  so they hold at about a week&apos;s worth
                  {stats.daysLeft !== undefined && (
                    <>
                      ; the rest would fill the free space in about <strong>{formatDaysLeft(stats.daysLeft)}</strong> at
                      that rate
                    </>
                  )}
                  . Every hour the sweep deletes team clips older than {inv.practiceRetentionDays} days and match videos
                  older than {inv.retentionDays} days (set in Admin → Video). Oldest recording:{' '}
                  {stats.oldest ? new Date(stats.oldest).toLocaleDateString() : 'none'}. Files live in{' '}
                  <code>{inv.directory}</code>.
                  {inv.space === 'low' && ' Practice clips are paused: the disk is under its free-space floor.'}
                  {inv.space === 'critical' && ' Nothing is being recorded: the disk is nearly full.'}
                </Typography>

                {stats.byTeam.length > 0 && (
                  <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 2 }}>
                    {stats.byTeam.map(([team, v]) => (
                      <Chip
                        key={team}
                        size="small"
                        variant="outlined"
                        label={`${team === 0 ? 'no team' : team}: ${formatSize(v.bytes)} · ${v.count}`}
                      />
                    ))}
                  </Box>
                )}
              </>
            )}

            {isAdmin && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                <TextField
                  size="small"
                  label="Older than (days)"
                  value={olderThanDays}
                  onChange={e => setOlderThanDays(e.target.value.replace(/\D/g, ''))}
                  sx={{ width: 150 }}
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                />
                {confirm === 'older' ? (
                  <>
                    <Button
                      size="small"
                      color="error"
                      variant="contained"
                      disabled={olderCutoff === null}
                      onClick={() => {
                        if (olderCutoff !== null) sendDeleteRecordingsBefore(olderCutoff);
                        setConfirm(null);
                      }}
                    >
                      Really delete {olderCount} ({formatSize(olderBytes)})
                    </Button>
                    <Button size="small" onClick={() => setConfirm(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    size="small"
                    color="error"
                    variant="outlined"
                    disabled={olderCutoff === null || olderCount === 0}
                    onClick={() => setConfirm('older')}
                  >
                    Delete {olderCount} recording{olderCount === 1 ? '' : 's'} ({formatSize(olderBytes)})
                  </Button>
                )}
              </Box>
            )}

            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
              Tap a recording to watch it here. Times are this device&apos;s local time.
            </Typography>

            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 96 }} />
                  <TableCell>When</TableCell>
                  <TableCell>What</TableCell>
                  <TableCell>Teams</TableCell>
                  <TableCell align="right">Length</TableCell>
                  <TableCell align="right">Size</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody sx={teamColumn(rows.flatMap(e => e.teams))}>
                {rows.map(e => (
                  <InventoryRow
                    key={e.id}
                    entry={e}
                    open={open === e.id}
                    onToggle={() => setOpen(cur => (cur === e.id ? null : e.id))}
                    // The server joins each match's summary token into the inventory.
                    summaryUrl={e.shareToken ? matchSummaryUrl(publicUrl, e.shareToken) : undefined}
                    canDelete={isAdmin}
                    confirming={confirm === e.id}
                    onConfirm={() => setConfirm(e.id)}
                    onCancel={() => setConfirm(null)}
                    onDelete={() => {
                      sendDeleteRecording(e.id);
                      setConfirm(null);
                    }}
                  />
                ))}
              </TableBody>
            </Table>
            {inv.entries.length > 25 && (
              <Button size="small" sx={{ mt: 1 }} onClick={() => setShowAll(v => !v)}>
                {showAll ? 'Show the latest 25' : `Show all ${inv.entries.length}`}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** "3 weeks", "8 months", "4 years" — a projection, so no false precision. */
function formatDaysLeft(days: number): string {
  if (days < 14) return `${Math.max(1, Math.round(days))} day${Math.round(days) === 1 ? '' : 's'}`;
  if (days < 90) return `${Math.round(days / 7)} weeks`;
  if (days < 730) return `${Math.round(days / 30)} months`;
  return `${Math.round(days / 365)} years`;
}

/** Categorical slots 1–3 of the validated reference palette (light / dark
 *  steps), and a neutral for the disk's other contents. */
const STORAGE_COLORS = {
  match: { light: '#2a78d6', dark: '#3987e5' },
  clips: { light: '#eb6834', dark: '#d95926' },
  timelapse: { light: '#1baf7a', dark: '#199e70' },
  rest: { light: '#a3a29c', dark: '#6b6a64' },
} as const;

/**
 * The whole recordings volume as one bar: what each kind of recording takes,
 * everything else on the disk, and what is free — with the free-space floor
 * below which team clips pause. Every number is in the legend, so nothing
 * hides behind a hover.
 */
function StorageBar({ storage: s, minFreeBytes }: { storage: RecordingStorage; minFreeBytes: number }) {
  const mode = useTheme().palette.mode;
  const recordings = s.matchBytes + s.clipBytes + s.timelapseBytes;
  const total = s.diskTotalBytes;
  const free = s.diskFreeBytes;
  // Everything on the disk that is not a match, clip or timelapse: the OS,
  // other programs, stray files, and the blocks reserved for the system.
  const rest = total !== undefined && free !== undefined ? Math.max(0, total - free - recordings) : undefined;
  const parts: { key: keyof typeof STORAGE_COLORS; label: string; bytes: number; detail: string }[] = [
    {
      key: 'match',
      label: 'Match videos',
      bytes: s.matchBytes,
      detail: `${s.matchCount} match${s.matchCount === 1 ? '' : 'es'}`,
    },
    {
      key: 'clips',
      label: 'Team clips',
      bytes: s.clipBytes,
      detail: `${s.clipCount} run${s.clipCount === 1 ? '' : 's'}`,
    },
    { key: 'timelapse', label: 'Timelapse', bytes: s.timelapseBytes, detail: 'films, scrub copies, stills' },
    ...(rest !== undefined
      ? [
          {
            key: 'rest' as const,
            label: 'Everything else on the disk',
            bytes: rest,
            detail: 'system, programs, reserved',
          },
        ]
      : []),
  ];
  const pct = (bytes: number) => (total ? (bytes / total) * 100 : 0);
  const floorAt = total !== undefined && minFreeBytes < total ? 100 - pct(minFreeBytes) : undefined;

  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="body1" sx={{ mb: 1 }}>
        {free !== undefined && total !== undefined ? (
          <>
            <strong>{formatSize(free)} free</strong> of {formatSize(total)} ({Math.round(pct(free))}%). Recordings and
            timelapse use {formatSize(recordings)}.
          </>
        ) : (
          <>Recordings and timelapse use {formatSize(recordings)}. The disk&apos;s size could not be read.</>
        )}
      </Typography>

      {total !== undefined && (
        <Box sx={{ position: 'relative', mb: 1 }}>
          <Box
            role="img"
            aria-label={`Disk: ${parts.map(p => `${p.label} ${formatSize(p.bytes)}`).join(', ')}, ${formatSize(free ?? 0)} free`}
            sx={{
              display: 'flex',
              gap: '2px',
              height: 16,
              borderRadius: 1,
              overflow: 'hidden',
              bgcolor: 'action.selected',
            }}
          >
            {parts
              .filter(p => p.bytes > 0)
              .map(p => (
                <Box
                  key={p.key}
                  sx={{
                    width: `${pct(p.bytes)}%`,
                    minWidth: 2,
                    bgcolor: STORAGE_COLORS[p.key][mode],
                  }}
                />
              ))}
          </Box>
          {floorAt !== undefined && (
            <Box
              sx={{
                position: 'absolute',
                left: `${floorAt}%`,
                top: -3,
                bottom: -3,
                width: 2,
                bgcolor: 'text.primary',
              }}
            />
          )}
        </Box>
      )}

      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5 }}>
        {parts.map(p => (
          <Box key={p.key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: STORAGE_COLORS[p.key][mode] }} />
            <Typography variant="body2">
              {p.label} <strong>{formatSize(p.bytes)}</strong>
              <Box component="span" sx={{ color: 'text.secondary' }}>
                {' '}
                · {p.detail}
              </Box>
            </Typography>
          </Box>
        ))}
        {free !== undefined && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: 'action.selected' }} />
            <Typography variant="body2">
              Free <strong>{formatSize(free)}</strong>
            </Typography>
          </Box>
        )}
        {floorAt !== undefined && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box sx={{ width: 2, height: 14, bgcolor: 'text.primary' }} />
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Team clips pause below {formatSize(minFreeBytes)} free
            </Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function InventoryRow({
  entry: e,
  open,
  onToggle,
  summaryUrl,
  canDelete,
  confirming,
  onConfirm,
  onCancel,
  onDelete,
}: {
  entry: RecordingInventoryEntry;
  open: boolean;
  onToggle: () => void;
  summaryUrl?: string;
  /** Logged in as admin; the server refuses anyone else's delete anyway. */
  canDelete: boolean;
  confirming: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const when = e.startedAt ? formatWhen(e.startedAt) : '—';
  const length =
    e.startedAt && e.endedAt ? `${Math.round((e.endedAt - e.startedAt) / 1000)} s` : e.startedAt ? 'in progress' : '—';
  const what = e.kind === 'match' ? `Match ${e.matchNumber ?? '?'}` : e.kind === 'practice' ? 'Practice run' : e.id;
  const videos = playable(e);

  return (
    <>
      <TableRow hover sx={{ '& > td': { borderBottom: open ? 'none' : undefined } }}>
        <TableCell sx={{ p: 0.5 }}>
          <Thumbnail entry={e} onClick={onToggle} />
        </TableCell>
        <TableCell>{when}</TableCell>
        <TableCell>
          <ButtonBase onClick={onToggle} sx={{ textAlign: 'left', fontSize: 'inherit', fontWeight: open ? 600 : 400 }}>
            {what}
          </ButtonBase>
          {e.videos === 0 && <Chip size="small" color="warning" variant="outlined" label="no video" sx={{ ml: 1 }} />}
        </TableCell>
        <TableCell>
          {e.teams.length === 0 ? (
            '—'
          ) : (
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, max-content)', columnGap: 1 }}>
              {e.teams.map(team => (
                <span key={team}>
                  <TeamNumber team={team} />
                </span>
              ))}
            </Box>
          )}
        </TableCell>
        <TableCell align="right">{length}</TableCell>
        <TableCell align="right">{formatSize(e.bytes)}</TableCell>
        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
          {confirming ? (
            <>
              <Button size="small" color="error" variant="contained" onClick={onDelete}>
                Really delete
              </Button>
              <Button size="small" onClick={onCancel}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="small" onClick={onToggle} disabled={videos.length === 0}>
                {open ? 'Close' : 'Watch'}
              </Button>
              {canDelete && (
                <Button size="small" color="error" onClick={onConfirm}>
                  Delete
                </Button>
              )}
            </>
          )}
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell sx={{ py: 0, borderBottom: open ? undefined : 'none' }} colSpan={7}>
          <Collapse in={open} unmountOnExit>
            <RecordingDetail entry={e} summaryUrl={summaryUrl} />
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

/**
 * The poster frame, which doubles as the row's open/close control. The
 * backend makes the image the first time it is asked for and 404s when it
 * cannot, so a broken image is expected and falls back to an icon rather
 * than the browser's broken-image glyph.
 */
function Thumbnail({ entry, onClick }: { entry: RecordingInventoryEntry; onClick: () => void }) {
  const [failed, setFailed] = useState(false);
  const first = playable(entry)[0];
  const box = { width: 88, height: 50, borderRadius: 1, display: 'grid', placeItems: 'center' } as const;

  if (!first || failed) {
    return (
      <Box sx={{ ...box, bgcolor: 'action.hover', color: 'text.disabled' }}>
        <VideocamOffIcon fontSize="small" />
      </Box>
    );
  }
  return (
    <ButtonBase onClick={onClick} sx={{ ...box, overflow: 'hidden', position: 'relative', bgcolor: 'common.black' }}>
      <Box
        component="img"
        src={recordingThumbUrl(entry.id, first.file)}
        alt={`First look at ${entry.id}`}
        loading="lazy"
        onError={() => setFailed(true)}
        sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
      <PlayArrowIcon
        fontSize="small"
        sx={{ position: 'absolute', color: 'common.white', filter: 'drop-shadow(0 0 3px rgba(0,0,0,0.9))' }}
      />
    </ButtonBase>
  );
}

/** One opened row: a player per stream, the downloads, the sidecars, and
 *  the directory the whole lot lives in. */
function RecordingDetail({ entry: e, summaryUrl }: { entry: RecordingInventoryEntry; summaryUrl?: string }) {
  const files = e.files ?? [];
  const videos = files.filter(f => f.status !== 'failed');

  return (
    <Box sx={{ py: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="body2" color="text.secondary">
          {e.startedAt ? formatWhenFull(e.startedAt) : 'No manifest — this directory was never finished'} ·{' '}
          <code>{e.id}</code>
        </Typography>
        {summaryUrl && (
          <Button size="small" variant="outlined" href={summaryUrl} target="_blank" rel="noopener">
            Match summary page
          </Button>
        )}
      </Box>

      {videos.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No usable video was captured
          {files.find(f => f.error) ? `: ${files.find(f => f.error)!.error}` : '.'}
        </Typography>
      ) : (
        videos.map(f => (
          <Box key={f.file}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.75 }}>
              <Typography sx={{ fontWeight: 600 }}>{f.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {formatSize(f.bytes)}
                {f.durationSeconds ? ` · ${formatDuration(f.durationSeconds)}` : ''}
              </Typography>
              {f.status === 'partial' && (
                <Chip size="small" color="warning" variant="outlined" label={f.error ?? 'video has a gap'} />
              )}
              <Button size="small" variant="contained" href={recordingUrl(e.id, f)} download>
                Download
              </Button>
            </Box>
            <Box
              component="video"
              controls
              // metadata, not none: a player that knows its duration can be
              // scrubbed straight away, and the poster is already on disk.
              preload="metadata"
              poster={recordingThumbUrl(e.id, f.file)}
              src={recordingUrl(e.id, f, false)}
              sx={{ width: '100%', maxWidth: 720, borderRadius: 1, bgcolor: 'common.black' }}
            />
          </Box>
        ))
      )}

      {files.some(f => f.status === 'failed') && (
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {files
            .filter(f => f.status === 'failed')
            .map(f => (
              <Chip
                key={f.file}
                size="small"
                color="warning"
                variant="outlined"
                label={`${f.name}: ${f.error ?? 'nothing captured'}`}
              />
            ))}
        </Box>
      )}

      {(e.sidecars ?? []).length > 0 && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            Data recorded alongside:
          </Typography>
          {(e.sidecars ?? []).map(file => (
            <Button key={file} size="small" variant="outlined" href={recordingSidecarUrl(e.id, file)}>
              {file}
            </Button>
          ))}
        </Box>
      )}
    </Box>
  );
}
