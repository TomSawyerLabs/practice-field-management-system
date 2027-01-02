/** Buttons that have pFMS change its own computer: on the setup page, and
 *  wherever a problem says one of these would fix it. */
import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  sendInstallHostTools,
  sendInstallSystemdService,
  useHostToolsInstall,
  useSystemdServiceInstallResult,
} from '../hooks/useBackend';

/** What a program on the pFMS computer prints, as it comes. */
export function OutputTail({ text }: { text: string }) {
  return (
    // Reversed, so it stays scrolled to the end: the newest line, or why it failed.
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column-reverse',
        alignSelf: 'stretch',
        px: 1,
        py: 0.5,
        maxHeight: 240,
        overflow: 'auto',
        borderRadius: 1,
        bgcolor: 'action.hover',
      }}
    >
      <Box component="pre" sx={{ m: 0, fontSize: '0.75rem', whiteSpace: 'pre-wrap' }}>
        {text}
      </Box>
    </Box>
  );
}

/** Install the missing tools (apt, as root). The server decides what to
 *  install; the commands shown in the checks are there for anyone who would
 *  rather run them by hand. */
export function InstallToolsAction({ missing }: { missing: boolean }) {
  const install = useHostToolsInstall();
  const running = install?.status === 'running';
  if (!missing && !install) return null;
  return (
    <Stack spacing={1}>
      {missing && (
        <Box>
          <Button variant="contained" onClick={sendInstallHostTools} disabled={running}>
            {running ? 'Installing…' : 'Install what is missing'}
          </Button>
        </Box>
      )}
      {install?.status === 'done' && (
        <Typography variant="body2" color="success.main">
          Installed. pFMS starts using it within 30 seconds.
        </Typography>
      )}
      {install?.status === 'failed' && (
        <Typography variant="body2" color="error">
          {install.error}
        </Typography>
      )}
      {install?.log && <OutputTail text={install.log} />}
    </Stack>
  );
}

/** Install and enable the systemd service — offered when the unit is
 *  missing. */
export function InstallServiceAction({ missing }: { missing: boolean }) {
  const result = useSystemdServiceInstallResult();
  const [asked, setAsked] = useState(false);
  if (result?.ok) {
    return (
      <Typography variant="body2" color="success.main">
        Installed and enabled: pFMS starts as a service from the next boot. This copy keeps running until then.
      </Typography>
    );
  }
  if (!missing) return null;
  return (
    <Stack spacing={1}>
      <Box>
        <Button
          variant="contained"
          disabled={asked && !result}
          onClick={() => {
            setAsked(true);
            sendInstallSystemdService();
          }}
        >
          Install and enable the service
        </Button>
      </Box>
      {result && !result.ok && (
        <Typography variant="body2" color="error">
          {result.error}
        </Typography>
      )}
    </Stack>
  );
}
