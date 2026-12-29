import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/outfit';
import './index.css';
import { App } from './app/App';
import { ErrorBoundary, PageBroken, startMonitoring } from './modules/common';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element in index.html');
}

void startMonitoring(import.meta.env.VITE_SENTRY_DSN);

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary fallback={<PageBroken />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
