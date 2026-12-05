import { Component, type ReactNode } from 'react';
import { formatDiagnostics, logError } from '../errorLog.js';

// Catches render/runtime errors so a bug shows a recoverable screen with a
// copyable diagnostic bundle instead of a white page (beta plan §5).
//
// Two places use it. The root one (main.tsx) is the last resort and takes the
// whole page. The screen one (App.tsx) sits inside the shell around the routed
// screen: the search bar and the tab bar stay up, so one broken screen cannot
// keep anyone from Settings or Export, and leaving the screen clears the error.

interface Props {
  children: ReactNode;
  /** Render the error inside the shell, in place of the screen that threw. */
  screen?: boolean;
  /** When this changes (the route, for the screen boundary) the error is cleared. */
  resetKey?: string;
}
interface State {
  hasError: boolean;
  message: string;
}

const CLEAR: State = { hasError: false, message: '' };

const copyDiagnostics = () => {
  void navigator.clipboard?.writeText(formatDiagnostics());
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = CLEAR;

  static getDerivedStateFromError(err: unknown): State {
    return { hasError: true, message: err instanceof Error ? err.message : String(err) };
  }

  componentDidCatch(err: unknown, info: { componentStack?: string | null }): void {
    const stack = `${err instanceof Error ? err.stack ?? '' : ''}\n${info.componentStack ?? ''}`;
    logError('react', err instanceof Error ? err.message : String(err), stack);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey) this.setState(CLEAR);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.screen) {
      return (
        <div className="screen-error" role="alert">
          <h2>This screen hit an error</h2>
          <p className="gate-msg">The rest of the app still works, and your data is safe on this device.</p>
          <p className="gate-note gate-error">{this.state.message}</p>
          <div className="confirm-row">
            <button onClick={copyDiagnostics}>Copy diagnostics</button>
            {/* A screen whose code failed to download stays failed until a reload. */}
            <button onClick={() => window.location.reload()}>Reload app</button>
            <button className="primary" onClick={() => this.setState(CLEAR)}>
              Try again
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="gate">
        <div className="gate-inner">
          <div className="gate-logo" aria-hidden>
            ⚠️
          </div>
          <h1>Something went wrong</h1>
          <p className="gate-msg">The app hit an unexpected error. Your data is safe on this device.</p>
          <p className="gate-note gate-error">{this.state.message}</p>
          <div className="confirm-row" style={{ justifyContent: 'center' }}>
            <button onClick={copyDiagnostics}>Copy diagnostics</button>
            <button className="primary" onClick={() => window.location.reload()}>
              Reload app
            </button>
          </div>
        </div>
      </div>
    );
  }
}
