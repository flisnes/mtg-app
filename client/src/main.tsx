import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App.js';
import { boot } from './boot/runtime.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { installGlobalErrorHandlers } from './errorLog.js';
import './vendor/keyrune/keyrune.css';
import './vendor/mana/mana.css';
import './styles.css';

installGlobalErrorHandlers();

// Startup is one sequence with a named state per step (boot/boot.ts): server
// address, database open, card data, onboarding, then the shell. It starts
// here, with the page, and App renders whatever state it is in.
void boot.start();

// Hash-based routing: GitHub Pages has no SPA rewrite, so all routes live under
// the URL fragment (beta plan §2).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </ErrorBoundary>
  </StrictMode>,
);
