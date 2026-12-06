import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BOOT_STEPS,
  INITIAL_BOOT_STATE,
  bootReducer,
  createBoot,
  type BootDeps,
  type BootState,
  type BootStep,
} from '../src/boot/boot.js';
import { BootScreen } from '../src/boot/BootScreen.js';
import type { InitialPlan, SyncState } from '../src/cardDb/sync.js';

// Startup used to hang or blank the page when a step rejected: the card-data
// gate sat on "Checking for card data…" and a failed settings read rendered
// nothing. Each test below fails one step and checks where the sequence lands
// and how the user gets out.

/** A boot over fakes that all succeed, with a record of what was called. */
function rig(overrides: Partial<BootDeps> = {}) {
  const calls: string[] = [];
  const failures: string[] = [];
  const deps: BootDeps = {
    serverKnown: () => true,
    loadEndpoints: async () => void calls.push('endpoints'),
    openDatabase: async () => void calls.push('open'),
    hasCardData: async () => (calls.push('card-data'), true),
    planDownload: async () => {
      throw new Error('no download expected');
    },
    online: () => true,
    readOnboarded: async () => (calls.push('onboarding'), true),
    saveOnboarded: () => void calls.push('save-onboarded'),
    startChores: () => void calls.push('chores'),
    logFailure: (where, err) => void failures.push(`${where}: ${err instanceof Error ? err.message : String(err)}`),
    ...overrides,
  };
  return { boot: createBoot(deps), calls, failures };
}

/** Rejects the first `times` calls, then succeeds with `value`. */
function flaky<T>(times: number, value: T, message: string): () => Promise<T> {
  let left = times;
  return async () => {
    if (left-- > 0) throw new Error(message);
    return value;
  };
}

const download = (
  run: (onState: (s: SyncState) => void) => Promise<void>,
  sizeBytes: number | undefined = 14_000_000,
): InitialPlan => ({ kind: 'download', sizeBytes, run });

const html = (state: BootState): string => {
  if (state.phase === 'shell') throw new Error('the shell has no boot screen');
  return renderToStaticMarkup(
    <BootScreen state={state} onRetry={() => {}} onDownload={() => {}} onCopyDiagnostics={() => {}} />,
  );
};

describe('boot sequence', () => {
  it('runs the steps in BOOT_STEPS order, then the shell, then the chores once', async () => {
    const { boot, calls, failures } = rig();
    expect(boot.getState()).toEqual({ phase: 'running', step: 'endpoints' });
    await boot.start();
    await boot.start();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: true });
    expect(calls).toEqual(['endpoints', 'open', 'card-data', 'onboarding', 'chores']);
    expect(failures).toEqual([]);
  });

  it('tells subscribers about every state, and stops after unsubscribe', async () => {
    const { boot } = rig({ readOnboarded: async () => false });
    const seen: string[] = [];
    const off = boot.subscribe(() => {
      const s = boot.getState();
      seen.push(s.phase === 'running' ? s.step : s.phase);
    });
    await boot.start();
    expect(seen).toEqual(['database', 'card-data', 'onboarding', 'shell']);
    off();
    boot.completeOnboarding();
    expect(seen).toHaveLength(4);
  });
});

describe('a failed endpoints step', () => {
  it('is skipped: the app starts without a server', async () => {
    const { boot, failures } = rig({
      serverKnown: () => false,
      loadEndpoints: async () => {
        throw new Error('mana screw');
      },
    });
    await boot.start();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: true });
    expect(failures).toEqual(['endpoints: mana screw']);
  });

  it('is waited for only when no server is known', async () => {
    let answer!: () => void;
    const pending = new Promise<void>((resolve) => (answer = resolve));

    const known = rig({ serverKnown: () => true, loadEndpoints: () => pending });
    await known.boot.start();
    expect(known.boot.getState().phase).toBe('shell');

    const unknown = rig({ serverKnown: () => false, loadEndpoints: () => pending });
    const started = unknown.boot.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(unknown.boot.getState()).toEqual({ phase: 'running', step: 'endpoints' });
    expect(unknown.calls).toEqual([]);
    answer();
    await started;
    expect(unknown.boot.getState().phase).toBe('shell');
  });
});

describe('a failed database open', () => {
  it('stops on an error screen, and Retry opens again', async () => {
    const { boot, calls, failures } = rig({ openDatabase: flaky(1, undefined, 'storage is tapped out') });
    await boot.start();
    const failed = boot.getState();
    expect(failed).toEqual({ phase: 'failed', step: 'database', message: 'storage is tapped out', offline: false });
    expect(calls).toEqual(['endpoints']);
    expect(failures).toEqual(['database: storage is tapped out']);
    expect(html(failed)).toContain('Couldn’t open the app’s storage on this device.');
    expect(html(failed)).toContain('storage is tapped out');
    expect(html(failed)).toContain('>Retry</button>');

    await boot.retry();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: true });
    expect(calls).toEqual(['endpoints', 'card-data', 'onboarding', 'chores']);
  });

  it('carries a thrown non-Error as its message', async () => {
    const { boot } = rig({ openDatabase: () => Promise.reject('QuotaExceededError') });
    await boot.start();
    expect(boot.getState()).toMatchObject({ phase: 'failed', step: 'database', message: 'QuotaExceededError' });
  });

  it('shows the first line of a wrapped error and logs all of it', async () => {
    // Dexie's shape: its own message, then the inner error on a second line.
    const wrapped = ['Internal error opening backing store', ' UnknownError: Internal error opening backing store'].join(
      String.fromCharCode(10),
    );
    const { boot, failures } = rig({ openDatabase: () => Promise.reject(new Error(wrapped)) });
    await boot.start();
    expect(boot.getState()).toMatchObject({ step: 'database', message: 'Internal error opening backing store' });
    expect(failures).toEqual([`database: ${wrapped}`]);
  });
});

describe('a failed card-data step', () => {
  it('stops on an error screen when the check rejects, and Retry reopens the database first', async () => {
    const { boot, calls } = rig({ hasCardData: flaky(1, true, 'read failed') });
    await boot.start();
    const failed = boot.getState();
    expect(failed).toEqual({ phase: 'failed', step: 'card-data', message: 'read failed', offline: false });
    expect(html(failed)).toContain('Couldn’t load the card database.');
    expect(html(failed)).toContain('>Retry</button>');

    await boot.retry();
    expect(boot.getState().phase).toBe('shell');
    // Dexie refuses reads after a failed open until someone opens again, so
    // the retry of any later step goes back through the open.
    expect(calls).toEqual(['endpoints', 'open', 'open', 'onboarding', 'chores']);
  });

  it('says so when there is no card data and no connection', async () => {
    const plans: InitialPlan[] = [{ kind: 'offline-no-db' }, download(async () => {})];
    const { boot, failures } = rig({ hasCardData: async () => false, planDownload: async () => plans.shift()! });
    await boot.start();
    const failed = boot.getState();
    expect(failed).toEqual({ phase: 'failed', step: 'card-data', message: '', offline: true });
    expect(failures).toEqual([]);
    expect(html(failed)).toContain('You’re offline');
    expect(html(failed)).toContain('>Try again</button>');

    await boot.retry();
    expect(boot.getState()).toEqual({ phase: 'confirm', step: 'card-data', sizeBytes: 14_000_000, resuming: undefined });
  });

  it('shows the message of a plan that could not be made', async () => {
    const { boot } = rig({
      hasCardData: async () => false,
      planDownload: async () => ({ kind: 'error', message: 'manifest is a Mox Lotus' }),
    });
    await boot.start();
    expect(boot.getState()).toEqual({
      phase: 'failed',
      step: 'card-data',
      message: 'manifest is a Mox Lotus',
      offline: false,
    });
  });

  it('asks before spending data, then downloads on the tap and goes on', async () => {
    const seen: BootState[] = [];
    const { boot, calls } = rig({
      hasCardData: async () => false,
      planDownload: async () =>
        download(async (onState) => {
          onState({ status: 'progress', fraction: 0.5, label: 'Importing cards…' });
          seen.push(boot.getState());
        }),
    });
    await boot.start();
    const prompt = boot.getState();
    expect(prompt).toEqual({ phase: 'confirm', step: 'card-data', sizeBytes: 14_000_000, resuming: undefined });
    expect(html(prompt)).toContain('(~14 MB)');
    expect(html(prompt)).toContain('>Download</button>');
    expect(calls).not.toContain('chores');

    await boot.download();
    expect(seen).toEqual([
      { phase: 'running', step: 'card-data', progress: { fraction: 0.5, label: 'Importing cards…' } },
    ]);
    expect(html(seen[0]!)).toContain('aria-valuenow="50"');
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: true });
  });

  it('runs one download for two taps', async () => {
    let runs = 0;
    let finish!: () => void;
    const { boot } = rig({
      hasCardData: async () => false,
      planDownload: async () =>
        download(() => {
          runs++;
          return new Promise<void>((resolve) => (finish = resolve));
        }),
    });
    await boot.start();
    const first = boot.download();
    const second = boot.download();
    expect(boot.getState()).toMatchObject({ phase: 'running', step: 'card-data', progress: { fraction: 0 } });
    finish();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
    expect(boot.getState().phase).toBe('shell');
  });

  it('skips the prompt when every piece is already on disk', async () => {
    let runs = 0;
    const { boot } = rig({
      hasCardData: async () => false,
      planDownload: async () => download(async () => void runs++, 0),
    });
    await boot.start();
    expect(runs).toBe(1);
    expect(boot.getState().phase).toBe('shell');
  });

  it('stops on an error screen when the download fails, or the offline screen when the connection went', async () => {
    const broken = download(async () => {
      throw new Error('chunk 3f fizzled');
    });
    const online = rig({ hasCardData: async () => false, planDownload: async () => broken });
    await online.boot.start();
    await online.boot.download();
    expect(online.boot.getState()).toEqual({
      phase: 'failed',
      step: 'card-data',
      message: 'chunk 3f fizzled',
      offline: false,
    });
    expect(online.failures).toEqual(['card-data: chunk 3f fizzled']);

    const offline = rig({ hasCardData: async () => false, planDownload: async () => broken, online: () => false });
    await offline.boot.start();
    await offline.boot.download();
    expect(offline.boot.getState()).toMatchObject({ phase: 'failed', step: 'card-data', offline: true });
  });
});

describe('a failed onboarding read', () => {
  it('stops on an error screen instead of a blank page, and Retry reads again', async () => {
    const { boot, calls, failures } = rig({ readOnboarded: flaky(1, false, 'settings went to exile') });
    await boot.start();
    const failed = boot.getState();
    expect(failed).toEqual({ phase: 'failed', step: 'onboarding', message: 'settings went to exile', offline: false });
    expect(failures).toEqual(['onboarding: settings went to exile']);
    expect(calls).not.toContain('chores');
    expect(html(failed)).toContain('Couldn’t read your settings.');
    expect(html(failed)).toContain('>Retry</button>');

    await boot.retry();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: false });
    expect(calls.filter((c) => c === 'chores')).toHaveLength(1);
  });
});

describe('the shell', () => {
  it('finishes onboarding once and saves it', async () => {
    const { boot, calls } = rig({ readOnboarded: async () => false });
    await boot.start();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: false });
    boot.completeOnboarding();
    boot.completeOnboarding();
    expect(boot.getState()).toEqual({ phase: 'shell', onboarded: true });
    expect(calls.filter((c) => c === 'save-onboarded')).toHaveLength(1);
  });

  it('stays up when starting the chores throws', async () => {
    const { boot, failures } = rig({
      startChores: () => {
        throw new Error('upkeep trigger missed');
      },
    });
    await boot.start();
    expect(boot.getState().phase).toBe('shell');
    expect(failures).toEqual(['chores: upkeep trigger missed']);
  });
});

describe('bootReducer', () => {
  const failed = (step: BootStep): BootState => ({ phase: 'failed', step, message: 'x', offline: false });

  it('every step but endpoints fails into its own state; endpoints moves on', () => {
    for (const step of BOOT_STEPS) {
      const next = bootReducer({ phase: 'running', step }, { type: 'failed', step, message: 'x' });
      if (step === 'endpoints') expect(next).toEqual({ phase: 'running', step: 'database' });
      else expect(next).toEqual(failed(step));
    }
  });

  it('retries every failed step from the database open', () => {
    for (const step of BOOT_STEPS) {
      expect(bootReducer(failed(step), { type: 'retry' })).toEqual({ phase: 'running', step: 'database' });
    }
  });

  it('ignores an event that does not fit the state', () => {
    const running: BootState = { phase: 'running', step: 'database' };
    const shell: BootState = { phase: 'shell', onboarded: true };
    const prompt: BootState = { phase: 'confirm', step: 'card-data' };
    // A late answer from another step, a second tap, a stray retry.
    expect(bootReducer(running, { type: 'done', step: 'card-data' })).toBe(running);
    expect(bootReducer(running, { type: 'failed', step: 'onboarding', message: 'x' })).toBe(running);
    expect(bootReducer(running, { type: 'retry' })).toBe(running);
    expect(bootReducer(running, { type: 'download' })).toBe(running);
    expect(bootReducer(running, { type: 'confirm' })).toBe(running);
    expect(bootReducer(running, { type: 'progress', fraction: 1, label: 'x' })).toBe(running);
    expect(bootReducer(running, { type: 'onboarded' })).toBe(running);
    expect(bootReducer(prompt, { type: 'done', step: 'card-data' })).toBe(prompt);
    expect(bootReducer(shell, { type: 'onboarded' })).toBe(shell);
    expect(bootReducer(shell, { type: 'retry' })).toBe(shell);
    expect(bootReducer(INITIAL_BOOT_STATE, { type: 'done', step: 'onboarding', onboarded: true })).toBe(
      INITIAL_BOOT_STATE,
    );
  });
});

describe('BootScreen', () => {
  it('has a quiet line for each running step', () => {
    expect(html({ phase: 'running', step: 'endpoints' })).toContain('Starting up…');
    for (const step of ['database', 'card-data', 'onboarding'] as const) {
      expect(html({ phase: 'running', step })).toContain('Checking for card data…');
    }
  });

  it('offers Continue for an interrupted install', () => {
    const out = html({ phase: 'confirm', step: 'card-data', sizeBytes: 3_000_000, resuming: true });
    expect(out).toContain('Finishing the card database download (~3 MB)');
    expect(out).toContain('>Continue</button>');
  });
});
