/**
 * /line: the match queue for teams. Who is playing, on deck and next, the
 * line, and joining it by team number. No login. A phone opens it from the QR
 * code; the tablet by the door shows it with `?kiosk`, which adds a number pad
 * and the QR codes, and forgets the team after a moment.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import GlobalStyles from '@mui/material/GlobalStyles';
import Link from '@mui/material/Link';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import BackspaceIcon from '@mui/icons-material/BackspaceOutlined';
import { QRCodeSVG } from 'qrcode.react';
import type { Alliance, QueueEntry, QueueState } from '../../../src/types';
import {
  sendQueueJoinLine,
  sendQueueLeaveLine,
  useGuestWifi,
  useQueueOffSite,
  useQueueState,
  useTeamAuthStatus,
} from '../hooks/useBackend';
import { ordinal, queueStanding, wifiQrText } from '../../../src/queueStanding';
import { formatQueueTime } from './QueueNextUp';
import { useTeamLogin } from './TeamLogin';
import { TeamNumber } from './TeamNumber';
import { allianceSlots, teamColumn } from '../utils/teamNumber';

const KIOSK = new URLSearchParams(window.location.search).has('kiosk');
const TEAM_KEY = 'line-team';
/** The tablet goes back to the number pad after this long untouched, and
 *  sooner once a team has joined. */
const KIOSK_FORGET_MS = 20_000;
/** Matches shown after the one on deck. */
const UPCOMING = 4;
const COLOR: Record<Alliance, string> = { red: 'error.main', blue: 'primary.main' };

/** Over the team number: what typing it does. */
const ASK = 'See your place or join the line';

const parseTeam = (text: string): number | null => (/^[1-9]\d{0,4}$/.test(text) ? Number(text) : null);

export function LinePage() {
  const queue = useQueueState();
  const offSite = useQueueOffSite();

  let body: ReactNode;
  if (offSite) {
    body = (
      <Card>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Join the field Wi-Fi to see the queue
        </Typography>
        <Typography sx={{ mt: 1 }}>
          It only shows on the field network right now. Scan the Wi-Fi QR code on the tablet by the door, or ask field
          staff. Then reload this page.
        </Typography>
      </Card>
    );
  } else if (!queue) {
    body = <Typography color="text.secondary">Connecting…</Typography>;
  } else if (KIOSK) {
    body = (
      <Box sx={{ display: 'flex', gap: 3, flex: 1, minHeight: 0 }}>
        <Box sx={{ flex: '3 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, overflow: 'hidden' }}>
          <Matches queue={queue} />
          <Line queue={queue} />
        </Box>
        <Box sx={{ flex: '2 1 0', minWidth: '24rem', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <KioskTeam queue={queue} />
          <QrCodes />
        </Box>
      </Box>
    );
  } else {
    body = (
      <>
        <PhoneTeam queue={queue} />
        <Matches queue={queue} />
        <Line queue={queue} />
      </>
    );
  }

  return (
    <Box
      sx={{
        minHeight: '100dvh',
        ...(KIOSK && { height: '100dvh', userSelect: 'none' }),
        maxWidth: KIOSK ? 'none' : 640,
        mx: 'auto',
        p: KIOSK ? 3 : 2,
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
    >
      {/* Read from a few steps away: everything in rem grows with the screen */}
      {KIOSK && <GlobalStyles styles={{ html: { fontSize: 'clamp(13px, 1.9vh, 26px)' } }} />}
      <Typography component="h1" sx={{ fontWeight: 800, fontSize: KIOSK ? '2.4rem' : '1.8rem', lineHeight: 1.1 }}>
        Match queue
      </Typography>
      {body}
    </Box>
  );
}

function Card({ children, highlight }: { children: ReactNode; highlight?: string }) {
  return (
    <Box
      sx={{
        borderRadius: 2,
        border: '1px solid',
        borderColor: highlight ?? 'divider',
        bgcolor: 'background.paper',
        px: 2.5,
        py: 2,
      }}
    >
      {children}
    </Box>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <Typography component="h2" color="text.secondary" sx={{ fontWeight: 700, fontSize: KIOSK ? '1.2rem' : '1rem' }}>
      {children}
    </Typography>
  );
}

// ── What is coming up ───────────────────────────────────────────────

function Matches({ queue }: { queue: QueueState }) {
  const playing = queue.entries.find(e => e.status === 'playing');
  const onDeck = queue.entries.find(e => e.status === 'onDeck');
  const queued = queue.entries.filter(e => e.status === 'queued');
  const more = queued.length - UPCOMING;
  const upNext = queued.slice(0, UPCOMING);
  const shown = [playing, onDeck, ...upNext].filter(e => e !== undefined);
  const slots = allianceSlots(upNext);
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        ...teamColumn(shown.flatMap(e => [...e.red, ...e.blue])),
      }}
    >
      {playing && <Match entry={playing} label="Playing now" />}
      {onDeck && <Match entry={onDeck} label="On deck" highlight="#66bb6a" noShows={queue.noShows} />}
      {queued.length > 0 && (
        <Card>
          <Heading>Up next</Heading>
          {upNext.map(entry => (
            <MatchTeams key={entry.id} entry={entry} slots={slots} />
          ))}
          {more > 0 && <Typography color="text.secondary">+{more} more</Typography>}
        </Card>
      )}
      {!playing && !onDeck && queued.length === 0 && (
        <Card>
          <Typography sx={{ fontSize: KIOSK ? '1.4rem' : undefined }}>No matches lined up yet.</Typography>
        </Card>
      )}
    </Box>
  );
}

function Match({
  entry,
  label,
  highlight,
  noShows,
}: {
  entry: QueueEntry;
  label: string;
  highlight?: string;
  noShows?: number[];
}) {
  return (
    <Card highlight={highlight}>
      <Heading>{label}</Heading>
      <MatchTeams entry={entry} big noShows={noShows} />
    </Card>
  );
}

function MatchTeams({
  entry,
  big = false,
  noShows = [],
  slots,
}: {
  entry: QueueEntry;
  big?: boolean;
  noShows?: number[];
  slots?: Record<Alliance, number>;
}) {
  const time = formatQueueTime(entry.scheduledAt);
  // Three five-digit teams don't fit a phone at the big size
  const digits = Math.max(...[...entry.red, ...entry.blue].map(team => String(team).length));
  const long = digits * Math.max(entry.red.length, entry.blue.length) > 12;
  const size = `${(big && (KIOSK || !long) ? 1.7 : 1.25) * (KIOSK ? 1.3 : 1)}rem`;
  const side = (alliance: Alliance) => (
    <Box
      role="group"
      sx={{ color: COLOR[alliance], fontWeight: 700, display: 'flex', flexWrap: 'wrap', columnGap: 1.5 }}
      aria-label={`${alliance} alliance`}
    >
      {entry[alliance].map(team => (
        <Box
          key={team}
          component="span"
          sx={noShows.includes(team) ? { opacity: 0.6, textDecoration: 'line-through' } : undefined}
        >
          <TeamNumber team={team} />
        </Box>
      ))}
      {entry[alliance].length === 0 && (
        <Box component="span" sx={{ minWidth: 'calc(var(--team-digits) * 1ch)' }}>
          —
        </Box>
      )}
      {KIOSK &&
        slots &&
        Array.from({ length: Math.max(0, slots[alliance] - Math.max(1, entry[alliance].length)) }, (_, i) => (
          <span key={i}>
            <TeamNumber team={null} />
          </span>
        ))}
    </Box>
  );
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', columnGap: 2, py: 0.5 }}>
      <Typography sx={{ flex: 'none', width: '5.6rem', fontSize: KIOSK ? '1.2rem' : undefined }}>
        Match {entry.number}
        {time && (
          <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontSize: '0.8em' }}>
            {time}
          </Box>
        )}
      </Typography>
      {/* Three a side don't fit a phone on one line, so the alliances stack there */}
      <Box
        sx={{
          display: KIOSK ? 'flex' : 'block',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          fontSize: size,
          lineHeight: 1.3,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {side('red')}
        {KIOSK && (
          <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.7em', mx: 1 }}>
            vs
          </Box>
        )}
        {side('blue')}
      </Box>
    </Box>
  );
}

function Line({ queue }: { queue: QueueState }) {
  const { line, settings } = queue;
  if (!settings.lineOpen && line.length === 0) return null;
  return (
    <Card>
      <Heading>
        In line{line.length > 0 ? ` (${line.length})` : ''}
        {settings.lineOpen ? '' : ' · closed to new teams'}
      </Heading>
      {line.length === 0 ? (
        <Typography>Nobody yet.</Typography>
      ) : (
        <Box
          component="ol"
          sx={{
            m: 0,
            mt: 0.5,
            p: 0,
            listStyle: 'none',
            fontSize: KIOSK ? '1.6rem' : '1.2rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, 7.5em)',
            columnGap: 2.5,
            rowGap: 0.5,
            ...teamColumn(line.map(e => e.team)),
          }}
        >
          {line.map((entry, i) => (
            <Box component="li" key={entry.team} sx={{ whiteSpace: 'nowrap' }}>
              <Box
                component="span"
                sx={{
                  display: 'inline-block',
                  // "1." is as wide as "10." once the line is that long
                  minWidth: line.length > 9 ? '1.5em' : undefined,
                  textAlign: 'right',
                  color: 'text.secondary',
                  fontSize: '0.75em',
                  mr: 0.75,
                }}
              >
                {i + 1}.
              </Box>
              <Box component="span" sx={{ fontWeight: 700, color: entry.alliance && COLOR[entry.alliance] }}>
                <TeamNumber team={entry.team} />
              </Box>
              {entry.alliance && (
                <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75em', ml: 0.75 }}>
                  {entry.alliance}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      )}
    </Card>
  );
}

// ── One team ────────────────────────────────────────────────────────

/** Where the team stands, in words. */
function Standing({ queue, team }: { queue: QueueState; team: number }) {
  const standing = queueStanding(queue, team);
  if (standing.in === 'match') {
    const time = formatQueueTime(standing.scheduledAt);
    return (
      <Alert severity={standing.noShow ? 'warning' : standing.onDeck ? 'success' : 'info'} sx={{ fontSize: '1.1rem' }}>
        Team {team} is in <strong>Match {standing.number}</strong> on the {standing.alliance} alliance, {standing.when}
        {time && !standing.onDeck ? ` (about ${time})` : ''}.
        {standing.onDeck && !standing.noShow && ' Bring your robot to the field.'}
        {standing.noShow && " Field staff don't see your robot yet, so you may be swapped out."}
      </Alert>
    );
  }
  if (standing.in === 'line') {
    return (
      <Alert severity="success" sx={{ fontSize: '1.1rem' }}>
        Team {team} is <strong>{ordinal(standing.position)} in line</strong>
        {standing.alliance ? ` and asked for ${standing.alliance}` : ''}.
      </Alert>
    );
  }
  return null;
}

/** Joining, or why this team can't. `loggedIn` is whether this browser holds
 *  the team's login, for when staff ask for one. */
function Join({ queue, team, loggedIn }: { queue: QueueState; team: number; loggedIn: boolean }) {
  const [alliance, setAlliance] = useState<Alliance | null>(null);
  const hasPassword = useTeamAuthStatus()[team]?.passwordSet ?? false;
  const { lineOpen, lineAccess } = queue.settings;

  if (!lineOpen) return <Typography>The line is closed right now.</Typography>;
  if (lineAccess === 'staff') return <Typography>Ask field staff to add team {team} to the line.</Typography>;
  if (lineAccess === 'team' && hasPassword && !loggedIn) {
    return KIOSK ? (
      <Typography>Team {team} has a password. Log in on a phone to join.</Typography>
    ) : (
      <Typography>
        Team {team} has a password. Log in on the <Link href={`/${team}`}>team&apos;s page</Link> first, then come back.
      </Typography>
    );
  }
  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Typography>Alliance</Typography>
        <ToggleButtonGroup
          exclusive
          value={alliance ?? 'either'}
          onChange={(_, v: Alliance | 'either' | null) => v && setAlliance(v === 'either' ? null : v)}
          aria-label="Alliance"
        >
          <ToggleButton value="either">Either</ToggleButton>
          <ToggleButton value="red" sx={{ '&.Mui-selected': { color: COLOR.red } }}>
            Red
          </ToggleButton>
          <ToggleButton value="blue" sx={{ '&.Mui-selected': { color: COLOR.blue } }}>
            Blue
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Button
        variant="contained"
        size="large"
        fullWidth
        onClick={() => sendQueueJoinLine(team, alliance ?? undefined)}
        sx={{ fontSize: '1.2rem', py: 1.5 }}
      >
        Put team {team} in line
      </Button>
    </>
  );
}

const canLeave = (queue: QueueState) => queue.settings.lineAccess !== 'staff';

function PhoneTeam({ queue }: { queue: QueueState }) {
  const [team, setTeam] = useState(() => parseTeam(localStorage.getItem(TEAM_KEY) ?? ''));
  const [text, setText] = useState('');
  const entered = parseTeam(text);

  const pick = (t: number | null) => {
    setTeam(t);
    setText('');
    if (t) localStorage.setItem(TEAM_KEY, String(t));
    else localStorage.removeItem(TEAM_KEY);
  };

  if (!team) {
    return (
      <Card>
        <Heading>{ASK}</Heading>
        <Box
          component="form"
          onSubmit={e => {
            e.preventDefault();
            if (entered) pick(entered);
          }}
          sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mt: 1.5 }}
        >
          <TextField
            label="Your team number"
            value={text}
            onChange={e => setText(e.target.value.replace(/\D/g, '').slice(0, 5))}
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            fullWidth
          />
          <Button type="submit" variant="contained" size="large" disabled={!entered}>
            Go
          </Button>
        </Box>
      </Card>
    );
  }
  return (
    <Card>
      <Box sx={{ display: 'flex', alignItems: 'baseline', mb: 1 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '1.4rem', flex: 1 }}>Team {team}</Typography>
        <Button size="small" onClick={() => pick(null)}>
          Change team
        </Button>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <PhoneTeamActions key={team} queue={queue} team={team} />
      </Box>
    </Card>
  );
}

function PhoneTeamActions({ queue, team }: { queue: QueueState; team: number }) {
  // Presents the team's login on this page's socket, if the browser has one.
  const login = useTeamLogin(team);
  const standing = queueStanding(queue, team);
  return (
    <>
      <Standing queue={queue} team={team} />
      {standing.in === 'nothing' && <Join queue={queue} team={team} loggedIn={login.status?.loggedIn ?? false} />}
      {standing.in === 'line' && canLeave(queue) && (
        <Button color="inherit" onClick={() => sendQueueLeaveLine(team)} sx={{ alignSelf: 'flex-start' }}>
          Leave the line
        </Button>
      )}
    </>
  );
}

// ── The tablet by the door ──────────────────────────────────────────

function KioskTeam({ queue }: { queue: QueueState }) {
  const [text, setText] = useState('');
  const [team, setTeam] = useState<number | null>(null);
  /** The team that joined from here just now, which may still take it back. */
  const [joinedHere, setJoinedHere] = useState(false);
  const [touched, setTouched] = useState(0);
  const inLine = team !== null && queueStanding(queue, team).in === 'line';
  const [wasInLine, setWasInLine] = useState(false);

  const forget = useCallback(() => {
    setText('');
    setTeam(null);
    setJoinedHere(false);
  }, []);

  if (team !== null && inLine !== wasInLine) {
    setWasInLine(inLine);
    setJoinedHere(inLine);
  }

  useEffect(() => {
    if (!text && team === null) return;
    const timer = setTimeout(forget, KIOSK_FORGET_MS);
    return () => clearTimeout(timer);
  }, [text, team, touched, inLine, forget]);

  const look = (t: number) => {
    setWasInLine(queueStanding(queue, t).in === 'line');
    setJoinedHere(false);
    setTeam(t);
  };

  return (
    <Box onPointerDown={() => setTouched(n => n + 1)}>
      <Card>
        {team === null ? (
          <NumberPad text={text} onChange={setText} onEnter={look} />
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography sx={{ fontWeight: 700, fontSize: '2rem' }}>Team {team}</Typography>
            <Standing queue={queue} team={team} />
            {queueStanding(queue, team).in === 'nothing' && <Join queue={queue} team={team} loggedIn={false} />}
            <Box sx={{ display: 'flex', gap: 1.5 }}>
              {joinedHere && inLine && (
                <Button
                  size="large"
                  variant="outlined"
                  color="inherit"
                  onClick={() => sendQueueLeaveLine(team)}
                  sx={{ flex: 1 }}
                >
                  Undo
                </Button>
              )}
              <Button size="large" variant={inLine ? 'contained' : 'outlined'} onClick={forget} sx={{ flex: 1 }}>
                {inLine ? 'Done' : 'Back'}
              </Button>
            </Box>
          </Box>
        )}
      </Card>
    </Box>
  );
}

function NumberPad({
  text,
  onChange,
  onEnter,
}: {
  text: string;
  onChange: (text: string) => void;
  onEnter: (team: number) => void;
}) {
  const team = parseTeam(text);
  const key = (label: ReactNode, onClick: () => void, name?: string, disabled = false) => (
    <Button
      key={name ?? String(label)}
      variant="outlined"
      color="inherit"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      sx={{ fontSize: '1.7rem', py: 1, borderColor: 'divider' }}
    >
      {label}
    </Button>
  );
  const digit = (d: string) => key(d, () => onChange((text + d).slice(0, 5)));
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Heading>{ASK}</Heading>
      <Typography
        aria-live="polite"
        sx={{
          fontSize: '2.2rem',
          fontWeight: 700,
          textAlign: 'center',
          color: text ? 'text.primary' : 'text.secondary',
        }}
      >
        {text || 'Your team number'}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit)}
        {key(<BackspaceIcon />, () => onChange(text.slice(0, -1)), 'Delete', !text)}
        {digit('0')}
        <Button variant="contained" disabled={!team} onClick={() => team && onEnter(team)} sx={{ fontSize: '1.4rem' }}>
          Go
        </Button>
      </Box>
    </Box>
  );
}

function QrCodes() {
  const wifi = useGuestWifi();
  return (
    <Card>
      <Heading>On your phone</Heading>
      <Box sx={{ display: 'flex', gap: 3, mt: 1.5, justifyContent: 'space-around' }}>
        {wifi && <Qr value={wifiQrText(wifi)} title="1. Join the Wi-Fi" detail={wifi.ssid} />}
        <Qr
          value={`${window.location.origin}/line`}
          title={wifi ? '2. Open the queue' : 'Open the queue'}
          detail={`${window.location.host}/line`}
        />
      </Box>
    </Card>
  );
}

function Qr({ value, title, detail }: { value: string; title: string; detail: string }) {
  return (
    <Box sx={{ textAlign: 'center', minWidth: 0 }}>
      <Box sx={{ display: 'inline-block', p: 1.5, bgcolor: '#fff', borderRadius: 2, lineHeight: 0 }}>
        <QRCodeSVG value={value} marginSize={0} style={{ width: '9.5rem', height: '9.5rem' }} />
      </Box>
      <Typography sx={{ fontWeight: 700, mt: 1 }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {detail}
      </Typography>
    </Box>
  );
}
