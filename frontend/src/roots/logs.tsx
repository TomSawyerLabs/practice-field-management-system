import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import { createTheme, CssBaseline, ThemeProvider } from '@mui/material';
import ErrorBoundary from '../components/ErrorBoundary';
import { LogsPage } from '../components/LogsPage';
import { useProblemsView } from '../components/Problems';

const theme = createTheme({ colorSchemes: { dark: true } });

/** The page has no status bar, so only the list that opens by itself. */
function ProblemsModal() {
  return useProblemsView('staff', { hasChip: false }).modal;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <LogsPage />
        <ProblemsModal />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
