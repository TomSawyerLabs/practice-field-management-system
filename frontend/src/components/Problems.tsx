/**
 * What is wrong with the field right now, and how to fix it (the server's
 * list: src/problems.ts).
 *
 * For whoever can fix things it opens by itself, as a modal. It never does
 * while the field is in use (`hold`, decided by the server), and closes when
 * that starts: a stop button must never be under it. The chip in the status
 * bar is always there, and during a hold it opens the list in the page's own
 * flow, so it takes room but covers nothing. Where the page has the field
 * E-Stop, both have it too: neither hides it nor pushes it away.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ErrorIcon from '@mui/icons-material/Error';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import WarningIcon from '@mui/icons-material/Warning';
import type { Problem, ProblemAction, ProblemSeverity, ProblemsState } from '../../../src/types';
import {
  sendAdminRestart,
  sendResolveProblem,
  serverToBrowserTime,
  useAdminAuth,
  useProblems,
  useServerStartTime,
  useWsConnected,
} from '../hooks/useBackend';
import { readNotNow, sayNotNow, shouldOpen, tidyNotNow, worstOf } from '../utils/problems';
import { CopyToClipboard } from './CopyToClipboard';
import { FieldEStopControl } from './FieldEStop';
import { InstallServiceAction, InstallToolsAction } from './HostActions';

/** Where the list goes on a page. `staff`: a chip, and it opens by itself.
 *  `staffWithStop`: the same, on a page with the field E-Stop. `team`: no list,
 *  only what a team should know. `shared`: a page for teams and staff alike,
 *  so `staff` for an admin and `team` for anyone else. `inline`: the page
 *  shows the list itself. */
export type ProblemsPlace = 'staff' | 'staffWithStop' | 'team' | 'shared' | 'inline';

const NOT_NOW_KEY = 'problems-not-now';
/** A pause this long in a form isn't someone thinking about the next word. */
const TYPING_MS = 60_000;
const TOUCH = '@media (pointer: coarse)';
const color = (severity: ProblemSeverity) => (severity === 'critical' ? 'error' : 'warning');
const count = (n: number) => `${n} problem${n === 1 ? '' : 's'}`;

function SeverityIcon({ severity, size = 22 }: { severity: ProblemSeverity; size?: number }) {
  const Icon = severity === 'critical' ? ErrorIcon : WarningIcon;
  return <Icon aria-hidden sx={{ fontSize: size, color: `${color(severity)}.main`, flexShrink: 0 }} />;
}

function sinceText(since: number): string {
  const at = new Date(serverToBrowserTime(since));
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = at.toDateString() === new Date().toDateString();
  return `Since ${today ? time : `${at.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`}`;
}

function RestartButton() {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  // Back to normal if the server refused; a restart reloads the list anyway.
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 15_000);
    return () => clearTimeout(timer);
  }, [sent]);

  if (!asking) {
    return (
      <Button variant="outlined" disabled={sent} onClick={() => setAsking(true)}>
        {sent ? 'Restarting…' : 'Restart pFMS'}
      </Button>
    );
  }
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <Typography variant="body2">Robots stay on Wi-Fi, and every page reconnects in a few seconds.</Typography>
      <Button
        variant="contained"
        color="warning"
        onClick={() => {
          sendAdminRestart();
          setAsking(false);
          setSent(true);
        }}
      >
        Restart now
      </Button>
      <Button onClick={() => setAsking(false)}>Cancel</Button>
    </Box>
  );
}

function ResolveButton({ id, label }: { id: string; label: string }) {
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 5_000);
    return () => clearTimeout(timer);
  }, [sent]);
  return (
    <Button
      variant="outlined"
      disabled={sent}
      onClick={() => {
        sendResolveProblem(id);
        setSent(true);
      }}
    >
      {label}
    </Button>
  );
}

function ActionButton({ action, onGo }: { action: ProblemAction; onGo?: () => void }) {
  switch (action.kind) {
    case 'installTools':
      return <InstallToolsAction missing />;
    case 'installService':
      return <InstallServiceAction missing />;
    case 'restart':
      return <RestartButton />;
    case 'open':
      // Already there: the button would only reload the page. Another part of
      // this page (`/admin#wifi`) doesn't load anything, so get out of its way.
      if (window.location.pathname === action.href) return null;
      return (
        <Button
          variant="contained"
          href={action.href}
          onClick={action.href.startsWith(`${window.location.pathname}#`) ? onGo : undefined}
        >
          {action.label}
        </Button>
      );
  }
}

/** A command to run on the pFMS computer. A click copies it. */
export function Command({ text }: { text: string }) {
  return (
    <CopyToClipboard text={text} copiedText="Copied">
      <ButtonBase
        aria-label={`Copy the command ${text}`}
        sx={{
          width: '100%',
          justifyContent: 'space-between',
          gap: 1,
          px: 1,
          py: 0.75,
          borderRadius: 1,
          bgcolor: 'action.hover',
          fontFamily: 'monospace',
          fontSize: '0.8rem',
          textAlign: 'left',
        }}
      >
        <Box component="span" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {text}
        </Box>
        <ContentCopyIcon aria-hidden sx={{ fontSize: 16, color: 'text.secondary', flexShrink: 0 }} />
      </ButtonBase>
    </CopyToClipboard>
  );
}

function ProblemBody({ problem, onGo }: { problem: Problem; onGo?: () => void }) {
  const { detail, adminDetail, steps = [], note, command, actions = [], resolve } = problem;
  const what = [detail, adminDetail].filter(Boolean).join(' ');
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pl: { xs: 1.5, sm: 5.25 }, pr: 1.5, pb: 1.5 }}>
      {what && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {what}
        </Typography>
      )}
      {steps.length === 1 && <Typography variant="body2">{steps[0]}</Typography>}
      {steps.length > 1 && (
        <Box component="ol" sx={{ m: 0, pl: 2.5, typography: 'body2', '& li + li': { mt: 0.5 } }}>
          {steps.map(step => (
            <li key={step}>{step}</li>
          ))}
        </Box>
      )}
      {(actions.length > 0 || resolve) && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {actions.map(action => (
            <ActionButton key={action.kind + ('href' in action ? action.href : '')} action={action} onGo={onGo} />
          ))}
          {resolve && <ResolveButton id={problem.id} label={resolve} />}
        </Box>
      )}
      {command && <Command text={command} />}
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {note && `${note} `}
        {sinceText(problem.since)}.
      </Typography>
    </Box>
  );
}

function ProblemCard({
  problem,
  startOpen,
  only,
  onGo,
}: {
  problem: Problem;
  startOpen: boolean;
  /** There is nothing else to make room for, so it doesn't fold. */
  only: boolean;
  onGo?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const more = !!(problem.detail || problem.steps?.length);
  const body = <ProblemBody problem={problem} onGo={onGo} />;
  const heading = (
    <>
      <SeverityIcon severity={problem.severity} />
      <Typography component="span" sx={{ flex: 1, fontWeight: 600, textAlign: 'left' }}>
        {problem.title}
      </Typography>
    </>
  );
  const row = { display: 'flex', alignItems: 'center', gap: 1.25, width: '100%', px: 1, py: 1, minHeight: 44 };
  return (
    <Paper variant="outlined" sx={{ borderLeft: 4, borderLeftColor: `${color(problem.severity)}.main` }}>
      {more && !only ? (
        <>
          <ButtonBase aria-expanded={open} onClick={() => setOpen(o => !o)} sx={row}>
            {heading}
            <ExpandMoreIcon
              aria-hidden
              sx={{ color: 'text.secondary', transform: open ? 'rotate(180deg)' : undefined, transition: '0.2s' }}
            />
          </ButtonBase>
          <Collapse in={open} unmountOnExit>
            {body}
          </Collapse>
        </>
      ) : (
        <>
          <Box sx={row}>{heading}</Box>
          {more && body}
        </>
      )}
    </Paper>
  );
}

/** What someone who isn't an admin finds out by logging in. */
function loginFor(problems: Problem[], others: number): string | null {
  const unexplained = problems.filter(p => !p.steps).length;
  if (others === 0) {
    if (unexplained === 0) return null;
    return `to see how to fix ${problems.length === 1 ? 'it' : unexplained < problems.length ? 'the rest' : 'them'}.`;
  }
  const more = `${others}${problems.length > 0 ? ' more' : ''} problem${others === 1 ? '' : 's'}`;
  return unexplained > 0
    ? `to see ${more}, and how to fix everything.`
    : `to see ${more}, and how to fix ${others === 1 ? 'it' : 'them'}.`;
}

/** The problems, worst first, with what to do about each. Someone who isn't
 *  an admin sees only what anyone at the field can fix or has to know, and
 *  that there are `others`. `onGo`: a button leads to another part of the
 *  page. */
export function ProblemList({
  problems,
  others = 0,
  full,
  onGo,
}: {
  problems: Problem[];
  others?: number;
  full: boolean;
  onGo?: () => void;
}) {
  const locked = !!useAdminAuth()?.locked;
  const login = full || locked ? null : loginFor(problems, others);
  // One or two are read at a glance; of more, the worst is open and the rest
  // are a tap away.
  const openFirst = problems.length <= 2 ? problems.length : 1;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {problems.map((p, i) => (
        <ProblemCard key={p.id} problem={p} startOpen={i < openFirst} only={problems.length === 1} onGo={onGo} />
      ))}
      {login && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          <Link href="/admin">Log in as an admin</Link> {login}
        </Typography>
      )}
    </Box>
  );
}

/** The chip in the status bar. */
export function ProblemsChip({
  problems,
  others,
  onClick,
}: {
  problems: Problem[];
  others: number;
  onClick: () => void;
}) {
  const total = problems.length + others;
  if (total === 0) return null;
  const severity = worstOf(problems);
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={`${count(total)} with the field. Show them`}
      sx={{
        mx: 1,
        px: 0.75,
        height: 20,
        borderRadius: 1,
        gap: 0.5,
        fontSize: '0.7rem',
        fontWeight: 700,
        whiteSpace: 'nowrap',
        bgcolor: `${color(severity)}.main`,
        color: `${color(severity)}.contrastText`,
        [TOUCH]: { height: 36, px: 1.25, fontSize: '0.85rem' },
      }}
    >
      {severity === 'critical' ? (
        <ErrorIcon aria-hidden sx={{ fontSize: 14 }} />
      ) : (
        <WarningIcon aria-hidden sx={{ fontSize: 14 }} />
      )}
      {count(total)}
    </ButtonBase>
  );
}

/** In a field of a form. Some pages put the cursor in one as they open, so it
 *  takes a keystroke to count as typing. */
const isInField = () => {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};
const isDialogOpen = () => document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') !== null;

/** Opens the list by itself when it should be, and says how it is open. */
function useView(state: ProblemsState | null, place: ProblemsPlace) {
  const [view, setView] = useState<'closed' | 'modal' | 'panel'>('closed');
  const startTime = useServerStartTime();
  // With a damaged passphrase file nobody is an admin. This page only knows if
  // it asked to log in, so it's in front of someone who should be one.
  const locked = !!useAdminAuth()?.locked;
  const canFix = !!state?.full || locked;
  const lastInputAt = useRef(0);
  const lastKeyAt = useRef(0);

  useEffect(() => {
    const note = (e: Event) => {
      lastInputAt.current = Date.now();
      if (e.type === 'keydown') lastKeyAt.current = Date.now();
    };
    const kinds = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    for (const kind of kinds) window.addEventListener(kind, note, { capture: true, passive: true });
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, note, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    if (state.problems.length + (state.others ?? 0) === 0) setView('closed');
    else if (state.hold) setView(v => (v === 'modal' ? 'closed' : v));
  }, [state]);

  useEffect(() => {
    if (place !== 'staff' || !state || !canFix) return;
    const look = () => {
      const now = Date.now();
      const upMs = startTime === null ? 0 : now - serverToBrowserTime(startTime);
      const stored = localStorage.getItem(NOT_NOW_KEY);
      const notNow = tidyNotNow(readNotNow(stored), state.problems, now, upMs);
      const tidied = JSON.stringify(notNow);
      if (stored !== null && stored !== tidied) localStorage.setItem(NOT_NOW_KEY, tidied);
      const page = {
        now,
        typing: isInField() && now - lastKeyAt.current < TYPING_MS,
        dialogOpen: isDialogOpen(),
        lastInputAt: lastInputAt.current,
      };
      // The admin page itself asks for a passphrase while there is none.
      const problems = state.problems.filter(p => p.id !== 'setup:passphrase' || window.location.pathname !== '/admin');
      if (view === 'closed' && shouldOpen({ ...state, full: canFix, problems }, notNow, page)) setView('modal');
    };
    look();
    const timer = setInterval(look, 1_000);
    return () => clearInterval(timer);
  }, [state, place, view, startTime, canFix]);

  return {
    view,
    toggle: () => setView(v => (v !== 'closed' ? 'closed' : state?.hold ? 'panel' : 'modal')),
    close: () => {
      if (state && canFix) {
        const notNow = sayNotNow(readNotNow(localStorage.getItem(NOT_NOW_KEY)), state.problems, Date.now());
        localStorage.setItem(NOT_NOW_KEY, JSON.stringify(notNow));
      }
      setView('closed');
    },
  };
}

/** Everything a page needs: put `chip` in its status bar, `team` and `panel`
 *  below that, and `modal` at the end. Without a status bar, leave out `chip`
 *  and say so. */
export function useProblemsView(
  on: ProblemsPlace,
  { hasChip = true } = {},
): Record<'chip' | 'team' | 'panel' | 'modal', ReactNode> {
  const connected = useWsConnected();
  const latest = useProblems();
  // What an unreachable pFMS last said may no longer be so.
  const state = connected ? latest : null;
  const full = state?.full ?? false;
  const withStop = on === 'staffWithStop';
  const place = withStop || (on === 'shared' && full) ? 'staff' : on === 'shared' ? 'team' : on;
  const { view, toggle, close } = useView(state, place);
  const problems = state?.problems ?? [];
  const others = state?.others ?? 0;
  const total = problems.length + others;
  const list = <ProblemList problems={problems} others={others} full={full} onGo={close} />;
  const title = total === 1 ? 'Something needs fixing' : `${total} things need fixing`;
  const forTeams = place === 'team' ? problems.filter(p => p.teams) : [];

  return {
    chip: place === 'staff' && <ProblemsChip problems={problems} others={others} onClick={toggle} />,
    panel: place === 'staff' && view === 'panel' && (
      <Paper
        role="region"
        aria-label={title}
        square
        elevation={4}
        sx={{ flexShrink: 0, borderBottom: 1, borderColor: 'divider' }}
      >
        {withStop && (
          <Box sx={{ maxWidth: 800, mx: 'auto', px: 1.5, pt: 1.5 }}>
            <FieldEStopControl />
          </Box>
        )}
        <Box sx={{ maxHeight: '40dvh', overflowY: 'auto', p: 1.5 }}>
          <Box sx={{ maxWidth: 800, mx: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
              <Typography variant="h6" sx={{ flex: 1 }}>
                {title}
              </Typography>
              <Button onClick={close}>Close</Button>
            </Box>
            {list}
          </Box>
        </Box>
      </Paper>
    ),
    team: forTeams.length > 0 && (
      <Alert
        severity={color(worstOf(forTeams))}
        variant="filled"
        square
        sx={{ flexShrink: 0, borderRadius: 0, justifyContent: 'center' }}
      >
        {forTeams.map(p => (
          <div key={p.id}>{p.teams}</div>
        ))}
      </Alert>
    ),
    modal: place === 'staff' && (
      <Dialog
        open={view === 'modal' && total > 0}
        onClose={close}
        maxWidth="sm"
        fullWidth
        // Gone at once when a robot is enabled, not after an animation
        transitionDuration={{ enter: 200, exit: 0 }}
        aria-labelledby="problems-title"
      >
        {/* The window closes when pFMS hears a robot is enabled. What is wrong
            may be what keeps it from hearing that. */}
        {withStop && (
          <Box sx={{ px: 3, pt: 3 }}>
            <FieldEStopControl />
          </Box>
        )}
        <DialogTitle id="problems-title">{title}</DialogTitle>
        <DialogContent>{list}</DialogContent>
        <DialogActions>
          <Typography variant="caption" sx={{ flex: 1, pl: 2, color: 'text.secondary' }}>
            {full && hasChip && 'The problem count at the top of the page opens this again.'}
          </Typography>
          <Button onClick={close}>{full ? 'Not now' : 'Close'}</Button>
        </DialogActions>
      </Dialog>
    ),
  };
}
