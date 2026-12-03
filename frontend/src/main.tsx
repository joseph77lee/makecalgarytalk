import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';
import { splashProgress } from './modules/common';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element in index.html');
}

// the app's code has loaded (first-load bar, M32)
splashProgress('code');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
