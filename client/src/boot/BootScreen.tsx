import type { BootState, BootStep } from './boot.js';

// What the user sees until the shell is up: one screen per resting state of
// the boot sequence (boot.ts). Props only, so the tests can render every
// state without a browser.

interface Props {
  state: Exclude<BootState, { phase: 'shell' }>;
  onRetry: () => void;
  onDownload: () => void;
  onCopyDiagnostics: () => void;
}

const mb = (n: number) => Math.max(1, Math.round(n / 1e6));

/** The headline of a failed step. The endpoints step is skipped, never shown. */
const FAILED_HEADLINE: Record<BootStep, string> = {
  endpoints: 'Couldn’t reach the server.',
  database: 'Couldn’t open the app’s storage on this device.',
  'card-data': 'Couldn’t load the card database.',
  onboarding: 'Couldn’t read your settings.',
};

export function BootScreen({ state, onRetry, onDownload, onCopyDiagnostics }: Props) {
  return (
    <div className="gate">
      <div className="gate-inner">
        <div className="gate-logo" aria-hidden>
          ◆
        </div>
        <h1>MTG Collection &amp; Trade</h1>

        {state.phase === 'running' && !state.progress && (
          <p className="gate-msg">{state.step === 'endpoints' ? 'Starting up…' : 'Checking for card data…'}</p>
        )}

        {state.phase === 'running' && state.progress && (
          <>
            <p className="gate-msg">{state.progress.label}</p>
            <div className="progress" role="progressbar" aria-valuenow={Math.round(state.progress.fraction * 100)}>
              <div className="progress-bar" style={{ width: `${Math.round(state.progress.fraction * 100)}%` }} />
            </div>
            <p className="gate-note">Downloading card data. Best on Wi-Fi.</p>
          </>
        )}

        {state.phase === 'confirm' && (
          <>
            <p className="gate-msg">
              {state.resuming ? 'Finishing the card database download' : 'One-time setup downloads the card database'}
              {state.sizeBytes ? ` (~${mb(state.sizeBytes)} MB)` : ' (~14 MB)'}.
            </p>
            <p className="gate-note">
              {state.resuming
                ? 'Only the pieces that didn’t make it last time. What you already have stays put.'
                : 'It’s stored on your device and works offline afterwards.'}
            </p>
            <button onClick={onDownload}>{state.resuming ? 'Continue' : 'Download'}</button>
          </>
        )}

        {state.phase === 'failed' && state.offline && (
          <>
            <p className="gate-msg">You’re offline and the card database isn’t downloaded yet.</p>
            <p className="gate-note">Connect to the internet once to download it, then it works offline.</p>
            <button onClick={onRetry}>Try again</button>
          </>
        )}

        {state.phase === 'failed' && !state.offline && (
          <>
            <p className="gate-msg">{FAILED_HEADLINE[state.step]}</p>
            <p className="gate-note gate-error">{state.message}</p>
            <div className="confirm-row" style={{ justifyContent: 'center' }}>
              <button onClick={onCopyDiagnostics}>Copy diagnostics</button>
              <button className="primary" onClick={onRetry}>
                Retry
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
