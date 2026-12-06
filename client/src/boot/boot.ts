import type { InitialPlan, RunSync } from '../cardDb/sync.js';

// Startup as one sequence.
//
// The order used to be statement order across main.tsx, CardDbGate.tsx and
// App.tsx, and a step that rejected had nowhere to go: the gate sat on
// "Checking for card data…" and a failed settings read blanked the page. Here
// the order is BOOT_STEPS, every step has a named state, and every failure
// either lands on a screen with a way out or is skipped on purpose.
//
// This file knows no browser API and imports no app module (the type import
// above is erased). The real steps are wired in runtime.ts, and the tests in
// client/test/boot.test.tsx hand in fakes that fail one step at a time.

/** The steps, in the order they run. */
export const BOOT_STEPS = ['endpoints', 'database', 'card-data', 'onboarding'] as const;
export type BootStep = (typeof BOOT_STEPS)[number];

/**
 * What a failed step leaves the user with. `skip` never shows a screen: the
 * app runs without a server, and trade, accounts and scanning each say so
 * themselves. Everything else stops on an error screen with Retry.
 */
const ON_FAILURE: Record<BootStep, 'skip' | 'retry'> = {
  endpoints: 'skip',
  database: 'retry',
  'card-data': 'retry',
  onboarding: 'retry',
};

/**
 * Where Retry starts again. Always the database open: once an open has failed
 * Dexie refuses every read until someone opens again, and each later step
 * reads through it. Opening an open database is a no-op.
 */
const RETRY_FROM: BootStep = 'database';

export interface DownloadProgress {
  fraction: number;
  label: string;
}

export type BootState =
  /** A step is at work. `progress` is set once the card download has begun. */
  | { phase: 'running'; step: BootStep; progress?: DownloadProgress }
  /** The card download is sized and waits for a tap, because it spends data. */
  | { phase: 'confirm'; step: 'card-data'; sizeBytes?: number; resuming?: boolean }
  /** A step failed. `offline` means the cure is a connection, not a fix. */
  | { phase: 'failed'; step: BootStep; message: string; offline: boolean }
  /** Everything the first screen needs is in place. */
  | { phase: 'shell'; onboarded: boolean };

export type BootEvent =
  /** A step finished. `onboarded` is the answer of the onboarding step. */
  | { type: 'done'; step: BootStep; onboarded?: boolean }
  | { type: 'failed'; step: BootStep; message: string; offline?: boolean }
  | { type: 'confirm'; sizeBytes?: number; resuming?: boolean }
  | { type: 'download' }
  | ({ type: 'progress' } & DownloadProgress)
  | { type: 'retry' }
  | { type: 'onboarded' };

export const INITIAL_BOOT_STATE: BootState = { phase: 'running', step: BOOT_STEPS[0] };

const runningAt = (state: BootState, step: BootStep): state is Extract<BootState, { phase: 'running' }> =>
  state.phase === 'running' && state.step === step;

/** The state after `step`: the next step, or the shell after the last one. */
function after(step: BootStep, onboarded = false): BootState {
  const next = BOOT_STEPS[BOOT_STEPS.indexOf(step) + 1];
  return next ? { phase: 'running', step: next } : { phase: 'shell', onboarded };
}

/**
 * Every transition startup can make. An event that does not fit the current
 * state (a late answer from a step that is no longer running, a second tap)
 * returns the same state object, so callers can tell nothing happened.
 */
export function bootReducer(state: BootState, event: BootEvent): BootState {
  switch (event.type) {
    case 'done':
      return runningAt(state, event.step) ? after(event.step, event.onboarded === true) : state;
    case 'failed':
      if (!runningAt(state, event.step)) return state;
      if (ON_FAILURE[event.step] === 'skip') return after(event.step);
      return { phase: 'failed', step: event.step, message: event.message, offline: event.offline === true };
    case 'confirm':
      return runningAt(state, 'card-data') && !state.progress
        ? { phase: 'confirm', step: 'card-data', sizeBytes: event.sizeBytes, resuming: event.resuming }
        : state;
    case 'download':
      // From the prompt (the tap), or straight from the check when every piece
      // is already on disk and there is no data to spend.
      return state.phase === 'confirm' || (runningAt(state, 'card-data') && !state.progress)
        ? { phase: 'running', step: 'card-data', progress: { fraction: 0, label: 'Starting the download…' } }
        : state;
    case 'progress':
      return runningAt(state, 'card-data') && state.progress
        ? { ...state, progress: { fraction: event.fraction, label: event.label } }
        : state;
    case 'retry':
      return state.phase === 'failed' ? { phase: 'running', step: RETRY_FROM } : state;
    case 'onboarded':
      return state.phase === 'shell' && !state.onboarded ? { phase: 'shell', onboarded: true } : state;
  }
}

/** What each step does, handed in so tests can fail them one at a time. */
export interface BootDeps {
  /** Whether a server address is known already (remembered, baked or dev). */
  serverKnown(): boolean;
  /** Fetch endpoints.json and remember the answer. */
  loadEndpoints(): Promise<void>;
  openDatabase(): Promise<unknown>;
  /** Whether a usable card database is installed. */
  hasCardData(): Promise<boolean>;
  /** Size the first download. Called only when there is no usable card data. */
  planDownload(): Promise<InitialPlan>;
  online(): boolean;
  readOnboarded(): Promise<boolean>;
  /** Persist that onboarding is over. */
  saveOnboarded(): void;
  /** The launch chores. Called once, when the shell is reached. */
  startChores(): void;
  /** A step (or the chore kick-off) that failed, for the diagnostics log. */
  logFailure(where: BootStep | 'chores', err: unknown): void;
}

export interface Boot {
  getState(): BootState;
  /** Shaped for useSyncExternalStore: returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Begin the sequence. A second call changes nothing. */
  start(): Promise<void>;
  /** The Retry button of a failed step. */
  retry(): Promise<void>;
  /** The Download button of the card-data prompt. */
  download(): Promise<void>;
  /** The onboarding screen's "Get started". */
  completeOnboarding(): void;
}

/**
 * The line shown under the headline. Dexie appends the inner error on a second
 * line; the full text goes to the diagnostics log.
 */
const messageOf = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).split(/\r?\n/)[0]!.trim();

/**
 * The startup sequence over a set of steps. `start`, `retry` and `download`
 * resolve when the sequence comes to rest: at the shell, on a failed step, or
 * at the download prompt. They never reject.
 */
export function createBoot(deps: BootDeps): Boot {
  let state = INITIAL_BOOT_STATE;
  const listeners = new Set<() => void>();
  let started: Promise<void> | null = null;
  let downloadRun: RunSync | null = null;
  let choresStarted = false;

  const dispatch = (event: BootEvent): void => {
    const next = bootReducer(state, event);
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const failure = (step: BootStep, err: unknown, offline = false): BootEvent => {
    if (!offline) deps.logFailure(step, err);
    return { type: 'failed', step, message: messageOf(err), offline };
  };

  async function fetchCards(): Promise<BootEvent> {
    const run = downloadRun;
    if (!run) return failure('card-data', new Error('No download was planned.'));
    dispatch({ type: 'download' });
    try {
      await run((s) => {
        if (s.status === 'progress') dispatch({ type: 'progress', fraction: s.fraction, label: s.label });
      });
      return { type: 'done', step: 'card-data' };
    } catch (err) {
      return failure('card-data', err, !deps.online());
    }
  }

  const steps: Record<BootStep, () => Promise<BootEvent>> = {
    endpoints: async () => {
      // A device that knows a server goes straight on and lets the fresh
      // answer land in the background. Only a first boot waits (the fetch has
      // its own timeout), so nothing dials a server it has never heard of.
      const loading = deps.loadEndpoints();
      if (deps.serverKnown()) loading.catch((err: unknown) => deps.logFailure('endpoints', err));
      else await loading;
      return { type: 'done', step: 'endpoints' };
    },
    database: async () => {
      await deps.openDatabase();
      return { type: 'done', step: 'database' };
    },
    'card-data': async () => {
      if (await deps.hasCardData()) return { type: 'done', step: 'card-data' };
      const plan = await deps.planDownload();
      if (plan.kind === 'offline-no-db') return failure('card-data', '', true);
      if (plan.kind === 'error') return failure('card-data', plan.message);
      downloadRun = plan.run;
      if (plan.sizeBytes === 0) return fetchCards();
      return { type: 'confirm', sizeBytes: plan.sizeBytes, resuming: plan.resuming };
    },
    onboarding: async () => ({ type: 'done', step: 'onboarding', onboarded: await deps.readOnboarded() }),
  };

  /** Run steps until the sequence rests. */
  async function advance(): Promise<void> {
    while (state.phase === 'running') {
      const step = state.step;
      let event: BootEvent;
      try {
        event = await steps[step]();
      } catch (err) {
        event = failure(step, err);
      }
      dispatch(event);
    }
    if (state.phase === 'shell' && !choresStarted) {
      choresStarted = true;
      try {
        deps.startChores();
      } catch (err) {
        // The shell is up; chores are upkeep, never a reason to take it down.
        deps.logFailure('chores', err);
      }
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start() {
      started ??= advance();
      return started;
    },
    async retry() {
      if (state.phase !== 'failed') return;
      dispatch({ type: 'retry' });
      await advance();
    },
    async download() {
      // Leaving the prompt on the tap is what makes a second tap a no-op.
      if (state.phase !== 'confirm') return;
      dispatch(await fetchCards());
      await advance();
    },
    completeOnboarding() {
      if (state.phase !== 'shell' || state.onboarded) return;
      deps.saveOnboarded();
      dispatch({ type: 'onboarded' });
    },
  };
}
