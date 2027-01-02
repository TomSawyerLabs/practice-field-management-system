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
            {running ? 'Installing…' : 'Install missing tools'}
          </Button>
        </Box>
      )}
      {install?.status === 'done' && (
        <Typography variant="body2" color="success.main">
          Installed. The field network starts on its own within 30 seconds.
        </Typography>
      )}
      {install?.status === 'failed' && (
        <Typography variant="body2" color="error">
          {install.error}
        </Typography>
      )}
      {install?.log && (
        <Box
          component="pre"
          sx={{
            m: 0,
            px: 1,
            py: 0.5,
            maxHeight: 240,
            overflow: 'auto',
            borderRadius: 1,
            bgcolor: 'action.hover',
            fontSize: '0.75rem',
            whiteSpace: 'pre-wrap',
          }}
        >
          {install.log}
        </Box>
      )}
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
