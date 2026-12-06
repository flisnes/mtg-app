import { APP_VERSION } from './version.js';
import { readJson, writeJson } from './util/localStore.js';

// Lightweight diagnostic log (beta plan §5): a small ring buffer in
// localStorage that the user can copy-paste to the developer. No network, no
// personal data beyond whatever an error message happens to contain.

const KEY = 'errorLog';
const MAX = 25;

interface LogEntry {
  t: number;
  kind: string;
  message: string;
  stack?: string;
}

function read(): LogEntry[] {
  const stored = readJson(KEY);
  return Array.isArray(stored) ? (stored as LogEntry[]) : [];
}

/** Best-effort: diagnostics are not worth a crash when storage is full. */
function write(entries: LogEntry[]): void {
  writeJson(KEY, entries.slice(-MAX));
}

export function logError(kind: string, message: string, stack?: string): void {
  const entries = read();
  entries.push({ t: Date.now(), kind, message, stack });
  write(entries);
}

/** A copy-paste friendly diagnostic bundle. */
export function formatDiagnostics(): string {
  const header = [`MTG app v${APP_VERSION}`, `UA: ${navigator.userAgent}`, `When: ${new Date().toISOString()}`].join('\n');
  const entries = read();
  const body = entries.length
    ? entries
        .map((e) => `[${new Date(e.t).toISOString()}] ${e.kind}: ${e.message}${e.stack ? `\n${e.stack}` : ''}`)
        .join('\n\n')
    : '(no errors logged)';
  return `${header}\n\n${body}\n`;
}

/** Put the diagnostic bundle on the clipboard (the error screens' button). */
export function copyDiagnostics(): void {
  void navigator.clipboard?.writeText(formatDiagnostics());
}

/** Capture uncaught errors and promise rejections. Call once at startup. */
export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (ev) => logError('error', ev.message, ev.error?.stack));
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason as { message?: string; stack?: string } | undefined;
    logError('unhandledrejection', String(reason?.message ?? ev.reason), reason?.stack);
  });
}
