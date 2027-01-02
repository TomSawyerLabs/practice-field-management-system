/** Kiosk mode: the scoreboard on a display plugged into the pFMS computer.
 *  On the admin page and in the setup wizard. */
import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import type { KioskBrowser, KioskBrowserId, KioskState, KioskStatus } from '../../../src/types';
import {
  sendKioskRename,
  sendKioskRestart,
  sendKioskTurnOff,
  sendKioskTurnOn,
  sendKioskWatch,
  useKioskState,
  useWsConnected,
} from '../hooks/useBackend';
import { OutputTail } from './HostActions';
import { Command } from './Problems';

const STATUS: Record<KioskStatus, { label: string; color: 'default' | 'success' | 'warning' | 'info'; text: string }> =
  {
    off: { label: 'Off', color: 'default', text: '' },
    showing: {
      label: 'Showing',
      color: 'success',
      text: "The scoreboard is on the computer's output. If the screen is dark, check that the TV is on and set to the right input.",
    },
    starting: { label: 'Starting', color: 'info', text: 'The scoreboard should appear within a minute.' },
    'no-display': {
      label: 'No display',
      color: 'warning',
      text: 'No display detected. Turn the TV on, choose the right input, and check the cable. The scoreboard appears by itself.',
    },
    hidden: {
      label: 'Covered',
      color: 'warning',
      text: "The scoreboard is running behind the computer's login prompt or desktop. Press Restart display to bring it back.",
    },
    stuck: {
      label: 'Not showing',
      color: 'warning',
      text: "A display is plugged in, but the scoreboard hasn't appeared. pFMS tries again every few minutes, or you can restart it now.",
    },
  };

/** `locked`: this browser isn't logged in, and the field has a passphrase.
 *  `card`: the title is a card's. */
export function WiredDisplay({ locked = false, card = false }: { locked?: boolean; card?: boolean }) {
  const connected = useWsConnected();
  const state = useKioskState();
  useEffect(() => {
    if (connected && !locked) sendKioskWatch();
  }, [connected, locked]);

  const status = state && STATUS[state.status];
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: card ? 'space-between' : undefined }}>
        <Typography variant={card ? 'h5' : 'body2'} sx={card ? undefined : { fontWeight: 600 }}>
          Wired display
        </Typography>
        {state?.on && status && <Chip size="small" label={status.label} color={status.color} />}
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Show the scoreboard full screen on a TV or monitor plugged into the pFMS computer. It comes back by itself after
        a reboot.
      </Typography>
      {locked ? (
        <Typography variant="body2">Log in on the admin page to set this up.</Typography>
      ) : !state ? (
        <Typography variant="body2" color="text.secondary">
          Looking at the pFMS computer…
        </Typography>
      ) : (
        <Stack spacing={1.5} alignItems="flex-start">
          {state.on ? <TurnedOn key={state.name} state={state} /> : <TurnedOff state={state} />}
          {state.job?.error && (
            <Typography variant="body2" color="error">
              {state.job.kind === 'on'
                ? "The wired display wasn't turned on."
                : "The wired display wasn't turned off all the way."}{' '}
              {state.job.error}
            </Typography>
          )}
          {state.job?.log && <OutputTail text={state.job.log} />}
        </Stack>
      )}
    </Box>
  );
}

function TurnedOff({ state }: { state: KioskState }) {
  const { options, displays, job, cleanup } = state;
  const [picked, setPicked] = useState<KioskBrowserId | null>(null);
  const [user, setUser] = useState(state.user);
  const running = job?.status === 'running';

  if (!options) {
    return (
      <Typography variant="body2" color="text.secondary">
        Looking at the pFMS computer…
      </Typography>
    );
  }
  if (options.blocked) {
    const { why, steps = [], command } = options.blocked;
    return (
      <>
        <Box>
          <Typography variant="body2">The wired display isn&apos;t available here. {why}</Typography>
          {steps.length > 0 && (
            <Box component="ol" sx={{ my: 0.5, pl: 3, typography: 'body2' }}>
              {steps.map(step => (
                <li key={step}>{step}</li>
              ))}
            </Box>
          )}
          {command && <Command text={command} />}
        </Box>
        <Typography variant="body2" color="text.secondary">
          You can still cast the scoreboard, or open it in any browser.
        </Typography>
        <Button variant="outlined" onClick={sendKioskWatch}>
          Check again
        </Button>
      </>
    );
  }

  const browser = options.browsers.find(b => b.id === picked) ?? options.browsers[0];
  return (
    <>
      <Typography variant="body2">
        {displays.length > 0
          ? `${displays.length === 1 ? 'Display' : 'Displays'} detected: ${displays.join(', ')}.`
          : 'No display detected. It may be off or unplugged. You can turn this on now and plug one in later.'}
      </Typography>
      {options.desktop && (
        <Typography variant="body2" color="warning.main">
          The pFMS computer has a desktop. The scoreboard will cover it; Ctrl+Alt+F1 or F2 on its keyboard brings it
          back.
        </Typography>
      )}
      {options.browsers.length > 1 && (
        <Box>
          <Typography id="kiosk-browser" variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Browser
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            aria-labelledby="kiosk-browser"
            value={browser.id}
            disabled={running}
            onChange={(_, id: KioskBrowserId | null) => id && setPicked(id)}
          >
            {options.browsers.map(b => (
              <ToggleButton key={b.id} value={b.id}>
                {b.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Box>
      )}
      <TextField
        size="small"
        label="Linux account for the browser"
        helperText="pFMS makes this account, and removes it when you turn this off. Change it only if the name is taken."
        value={user}
        disabled={running}
        onChange={e => setUser(e.target.value)}
      />
      {browser.packages.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Everything it needs is already installed.
        </Typography>
      ) : (
        <Box>
          <Typography variant="body2">{whatItInstalls(browser)}</Typography>
          <Typography variant="body2" color="text.secondary">
            Packages: {browser.packages.join(', ')}
            {browser.more ? `, and about ${browser.more} more that they need` : ''}.
          </Typography>
        </Box>
      )}
      <Button variant="contained" disabled={running} onClick={() => sendKioskTurnOn(user.trim(), browser.id)}>
        {running
          ? job.kind === 'on'
            ? 'Turning on…'
            : 'Turning off…'
          : browser.packages.length > 0
            ? 'Install and turn on'
            : 'Turn on'}
      </Button>
      {cleanup && !running && (
        <Box>
          <Typography variant="body2" color="text.secondary">
            The programs pFMS installed for this earlier are still there. To remove them, run this on the pFMS computer:
          </Typography>
          <Command text={cleanup} />
        </Box>
      )}
    </>
  );
}

/** In plain words, before the list of packages. */
function whatItInstalls({ label, packages }: KioskBrowser): string {
  const fromGoogle = packages.includes('google-chrome-stable');
  const browserToo = fromGoogle || packages.some(p => p.startsWith('chromium'));
  return [
    `pFMS will install ${browserToo ? `${label} and what it needs` : `what ${label} needs`} to show a picture.`,
    ...(fromGoogle ? ['Chrome is downloaded from Google.'] : []),
    'If you turn this off later, the programs stay, and pFMS shows the command that removes them.',
  ].join(' ');
}

function TurnedOn({ state }: { state: KioskState }) {
  const [name, setName] = useState(state.name);
  const [asking, setAsking] = useState(false);
  const running = state.job?.status === 'running';
  return (
    <>
      <Typography variant="body2">{STATUS[state.status].text}</Typography>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <TextField
          size="small"
          label="Display name"
          helperText="Shown in the list of displays."
          value={name}
          onChange={e => setName(e.target.value)}
        />
        {name.trim() !== state.name && (
          <Button variant="outlined" disabled={!name.trim()} onClick={() => sendKioskRename(name)}>
            Save
          </Button>
        )}
      </Stack>
      {asking ? (
        <Box>
          <Typography variant="body2" sx={{ mb: 1 }}>
            Turn off the wired display? The screen goes back to the computer&apos;s login prompt or desktop. pFMS
            removes the browser&apos;s account and service. The installed programs stay, and pFMS shows the command that
            removes them.
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              color="warning"
              disabled={running}
              onClick={() => {
                setAsking(false);
                sendKioskTurnOff();
              }}
            >
              Turn off
            </Button>
            <Button onClick={() => setAsking(false)}>Keep on</Button>
          </Stack>
        </Box>
      ) : (
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" disabled={running} onClick={sendKioskRestart}>
            Restart display
          </Button>
          <Button disabled={running} onClick={() => setAsking(true)}>
            {running && state.job?.kind === 'off' ? 'Turning off…' : 'Turn off'}
          </Button>
        </Stack>
      )}
    </>
  );
}
