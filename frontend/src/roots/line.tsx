import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import { createTheme, CssBaseline, ThemeProvider } from '@mui/material';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import ErrorBoundary from '../components/ErrorBoundary';
import { LinePage } from '../components/LinePage';
import { useServerResponse } from '../hooks/useBackend';

const theme = createTheme({ colorSchemes: { dark: true }, typography: { button: { textTransform: 'none' } } });

/** The server's answer to a join it refused. */
function ServerAnswer() {
  const response = useServerResponse();
  return (
    <Snackbar open={response !== null} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      <Alert severity={response?.severity ?? 'info'} variant="filled" sx={{ width: '100%' }}>
        {response?.message}
      </Alert>
    </Snackbar>
  );
}

// Not in WrapAll: its status bar and support chat are for the field's own
// pages, and most of what they show never reaches a phone off the network.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <LinePage />
        <ServerAnswer />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
