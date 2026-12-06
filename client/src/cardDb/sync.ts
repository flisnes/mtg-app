import { RangeSet } from 'dexie';
import type { CardDbArtifactMeta, CardDbManifest } from '@mtg/shared';
import { db } from '../db/schema.js';
import { getSetting, setSetting } from '../db/settings.js';
import { CARD_DB_BASE } from './config.js';
import type { ChunkTask, ImportRequest, WorkerResponse } from './messages.js';
import { runScryfallFallback } from './fallback.js';
import { changeInstalled, installedCache } from './installed.js';
import { getManifest } from './manifest.js';

// Orchestrates card-DB freshness (beta plan §3). The manifest describes the
// card data as 256 hash-named chunks per artifact plus a separate prices file;
// we download only the pieces whose hash differs from what's installed. Card
// data changes rarely, prices churn daily — so the typical daily update is the
// small prices file, not the full ~14 MB. Fine buckets keep even a card-data
// update proportional to what actually changed, rather than revving everything.
// Offline with a local DB is fine — the app just runs on what it has.
//
// Every run goes through installed.ts: one at a time, and whatever is cached
// off the tables it wrote is dropped when it ends. A run is handed out as a
// plan long before it executes (a banner can sit unanswered), so it works out
// what is owed again when its turn comes.

export type SyncState =
  | { status: 'checking' }
  | { status: 'progress'; fraction: number; label: string }
  | { status: 'ready' }
  | { status: 'offline-no-db' }
  | { status: 'error'; message: string };

/**
 * Executes one download+import, relaying progress; caller decides ready/error.
 * Waits its turn behind a run already going, then fetches only what is still
 * missing, so starting one twice (or from two screens) costs one download.
 */
export type RunSync = (onState: (s: SyncState) => void) => Promise<void>;

/** What the blocking first-run path needs to do (no usable local DB yet). */
export type InitialPlan =
  | {
      kind: 'download';
      sizeBytes?: number;
      run: RunSync;
      /** Picking up an interrupted install: some chunks are already on disk. */
      resuming?: boolean;
    }
  | { kind: 'offline-no-db' }
  | { kind: 'error'; message: string };

/** What a background refresh should do when a usable local DB already exists. */
type BgUpdate =
  | { kind: 'none' }
  | { kind: 'prices'; sizeBytes: number; run: RunSync }
  | {
      kind: 'card-data';
      sizeBytes: number;
      run: RunSync;
      /**
       * Prices ride along inside `run`, but they're two separate user choices —
       * someone who declines a 14 MB card-data update may still want the small
       * daily price file. Present when prices also changed.
       */
      prices?: { sizeBytes: number; run: RunSync };
    };

type InstalledChunks = Record<'oracle' | 'printings', Record<string, { sha256: string; count: number }>>;

interface InstalledInfo {
  version: string | undefined;
  counts: { oracle: number; printings: number } | undefined;
  chunks: InstalledChunks | undefined;
  pricesSha: string | undefined;
  actualOracle: number;
  actualPrintings: number;
}

// Counting ~150k rows across the two card tables is the slow part of
// readInstalled, and only a card import changes the answer, so it is counted
// once a session and dropped again when one ends.
const tableCounts = installedCache('cards', () => Promise.all([db.oracleCards.count(), db.printings.count()]));

async function readInstalled(): Promise<InstalledInfo> {
  const [version, counts, chunks, pricesSha, [actualOracle, actualPrintings]] = await Promise.all([
    getSetting<string>('cardDbVersion'),
    getSetting<{ oracle: number; printings: number }>('cardDbCounts'),
    getSetting<InstalledChunks>('cardDbChunks'),
    getSetting<string>('pricesSha256'),
    tableCounts.get(),
  ]);
  return { version, counts, chunks, pricesSha, actualOracle, actualPrintings };
}

/**
 * A local DB is usable once an install has run to completion (a version is
 * stamped, last of all) and the card tables actually hold rows.
 *
 * Row counts are deliberately NOT part of this test. Chunk imports are atomic,
 * but the counts bookkeeping is only checkpointed every N chunks, so any
 * interruption — an app-update reload, a backgrounded PWA, a chunk URL that
 * 404s — routinely leaves the recorded counts a few rows behind the tables.
 * The database in that state is perfectly coherent (a mix of old and new
 * chunks), yet the old equality check called it broken and sent the client back
 * through the first-run gate for all ~17 MB. Per-chunk hashes are the real
 * freshness signal; the background delta check picks up whatever was left.
 */
function localDbUsable(info: InstalledInfo): boolean {
  return !!info.version && info.actualOracle > 0 && info.actualPrintings > 0;
}

type Manifest = NonNullable<CardDbManifest['v2']>;

/** Chunks whose served hash differs from the installed one (all of them on a fresh/unusable DB). */
function changedChunks(manifest: Manifest, installed: InstalledChunks | undefined): ChunkTask[] {
  const out: ChunkTask[] = [];
  for (const artifact of ['oracle', 'printings'] as const) {
    for (const chunk of manifest.chunks[artifact]) {
      if (installed?.[artifact]?.[chunk.key]?.sha256 !== chunk.sha256) out.push({ artifact, ...chunk });
    }
  }
  return out;
}

/** What a run brings up to date: everything, or the price file and nothing else. */
type Scope = 'all' | 'prices';

/** What the installed data still lacks of a manifest. Exported for the test. */
export interface Owed {
  chunks: ChunkTask[];
  /** Null when the installed prices are the manifest's. */
  prices: CardDbArtifactMeta | null;
  /**
   * Whether a run of this may claim the manifest's card-data version when it
   * ends. Not a prices-only run that leaves card chunks behind: About would
   * then report a date the card rows don't have.
   */
  stampVersion: boolean;
}

/**
 * Compare a manifest with what is installed. The one place that decides what
 * to download, asked twice per run: once to size the prompt, and again when
 * the run starts, because the first answer may be old by then.
 *
 * The chunk and price bookkeeping is only believed while the tables hold rows.
 * Empty tables mean a fresh install or a browser that cleared us out, and then
 * everything is owed whatever the settings claim.
 */
export function owed(
  manifest: Manifest,
  installed: Pick<InstalledInfo, 'chunks' | 'pricesSha' | 'actualOracle' | 'actualPrintings'>,
  scope: Scope,
): Owed {
  const trusted = installed.actualOracle > 0 && installed.actualPrintings > 0;
  const behind = changedChunks(manifest, trusted ? installed.chunks : undefined);
  return {
    chunks: scope === 'all' ? behind : [],
    prices: trusted && installed.pricesSha === manifest.prices.sha256 ? null : manifest.prices,
    stampVersion: scope === 'all' || behind.length === 0,
  };
}

function runImportWorker(req: ImportRequest, onState: (s: SyncState) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        onState({ status: 'progress', fraction: Math.min(1, msg.fraction), label: msg.label });
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve();
      } else {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'import worker crashed'));
    };
    worker.postMessage(req);
  });
}

/** Total download bytes for a set of chunks plus (optionally) the prices file. */
function totalBytes(chunks: ChunkTask[], prices: CardDbArtifactMeta | null): number {
  return chunks.reduce((s, c) => s + c.bytes, 0) + (prices?.bytes ?? 0);
}

/**
 * Dexie's cross-context change channel. The import worker writes with change
 * broadcasting switched off (see import.worker.ts), so once a run is done the
 * main thread announces the whole database as changed, once: every live query
 * re-runs and every cached read is dropped, in this tab and any other. Posted
 * on a channel of our own because a BroadcastChannel message reaches every
 * other channel of that name in the same origin, this document's included.
 * The name and the `all` shape are Dexie's own (dexie.mjs: STORAGE_MUTATED_DOM
 * _EVENT_NAME, and the pageshow handler that uses the same `all` part).
 */
function announceEverythingChanged(): void {
  const parts = { all: new RangeSet(-Infinity, [[]]) };
  if (typeof BroadcastChannel !== 'undefined') {
    const bc = new BroadcastChannel('x-storagemutated-1');
    bc.postMessage(parts);
    bc.close();
  } else {
    dispatchEvent(new CustomEvent('x-storagemutated-1', { detail: parts }));
  }
}

/** Build a run that brings the installed data up to this manifest via the worker. */
function workerRun(
  manifest: Manifest,
  meta: Pick<CardDbManifest, 'cardDbVersion' | 'pricesUpdatedAt'>,
  scope: Scope,
): RunSync {
  return async (onState) => {
    let worked = false;
    try {
      await changeInstalled(async (touching) => {
        // Worked out now that it is this run's turn, not when it was planned:
        // another run may have landed some or all of it while this one waited
        // (Settings' "Check now" against the banner, two screens asking for
        // prices), and none of that is downloaded twice.
        const installed = await readInstalled();
        const { chunks, prices, stampVersion } = owed(manifest, installed, scope);
        const versionOwed = stampVersion && installed.version !== manifest.dataVersion;
        if (!chunks.length && !prices && !versionOwed) return;

        // Named before the first byte, so a failed run still drops what is
        // cached off these tables: chunk imports are atomic, and whatever
        // landed before the error is real data the screens should be reading.
        // A prices-only run names no cards, so the search index, the tag
        // vocabulary and the set lists survive the daily price file.
        if (chunks.length) touching('cards');
        if (prices) touching('prices');
        worked = true;
        await runImportWorker(
          {
            baseUrl: CARD_DB_BASE!,
            dataVersion: manifest.dataVersion,
            cardDbUpdatedAt: meta.cardDbVersion,
            pricesUpdatedAt: meta.pricesUpdatedAt,
            chunks,
            prices,
            stampVersion,
          },
          onState,
        );
      });
    } finally {
      // After the caches are dropped, so a live query this re-runs reads fresh.
      if (worked) announceEverythingChanged();
    }
  };
}

/** Build a run that rebuilds the DB from Scryfall directly (degraded, main-thread). */
function fallbackRun(): RunSync {
  return (onState) =>
    changeInstalled(async (touching) => {
      await runScryfallFallback((fraction, label) => onState({ status: 'progress', fraction, label }));
      // One transaction, the last thing it does: a rebuild that failed wrote nothing.
      touching('cards');
      touching('prices');
    });
}

/** Cheap, network-free check: is there a complete local DB we can run the app on right now? */
export async function hasUsableLocalDb(): Promise<boolean> {
  const info = await readInstalled();
  if (!localDbUsable(info)) return false;
  // Counts no longer gate the app, but About still shows them — reconcile a
  // checkpoint the last run didn't reach rather than leaving a stale figure.
  if (info.counts?.oracle !== info.actualOracle || info.counts?.printings !== info.actualPrintings) {
    await setSetting('cardDbCounts', { oracle: info.actualOracle, printings: info.actualPrintings });
  }
  return true;
}

/**
 * Plan the first-run download (call only when there's no usable local DB — the
 * app can't run without card data). Fetches the manifest to size the download,
 * but does NOT start it: the caller confirms before spending data.
 */
export async function prepareInitialDownload(): Promise<InitialPlan> {
  // No VM configured, or VM/manifest unreachable → Scryfall fallback (size unknown).
  const fallback = (): InitialPlan =>
    navigator.onLine ? { kind: 'download', run: fallbackRun() } : { kind: 'offline-no-db' };

  if (!CARD_DB_BASE) return fallback();

  let manifest: CardDbManifest;
  try {
    manifest = await getManifest();
  } catch {
    return fallback();
  }
  // A manifest without v2 shouldn't occur (our pipeline always emits it), but
  // don't brick the app over it — degrade to the fallback.
  if (!manifest.v2) return fallback();

  // Resume rather than restart. An install interrupted before it stamped a
  // version still left rows and per-chunk bookkeeping behind, so only the
  // chunks it never got are actually owed. Empty tables mean there's nothing to
  // trust (fresh install, or the browser cleared us out) — take the lot.
  const installed = await readInstalled();
  const { chunks, prices } = owed(manifest.v2, installed, 'all');
  return {
    kind: 'download',
    sizeBytes: totalBytes(chunks, prices),
    run: workerRun(manifest.v2, manifest, 'all'),
    resuming: installed.actualOracle > 0 && installed.actualPrintings > 0,
  };
}

/**
 * Plan a background refresh (call only when a usable local DB exists). Returns
 * silently ('none') on any error/offline — the app keeps running on current
 * data. Prices-only changes are meant to run silently; card-data changes are
 * meant to be confirmed first (prices ride along in the same download).
 * `fresh` skips the manifest other callers fetched in the last minute.
 */
export async function checkForBackgroundUpdate(fresh = false): Promise<BgUpdate> {
  if (!CARD_DB_BASE) return { kind: 'none' };

  let manifest: CardDbManifest;
  try {
    manifest = await getManifest(fresh);
  } catch {
    return { kind: 'none' }; // offline / VM down → stay on what we have
  }
  if (!manifest.v2) return { kind: 'none' };

  const { chunks, prices } = owed(manifest.v2, await readInstalled(), 'all');
  if (!chunks.length && !prices) return { kind: 'none' };

  // Scoped to prices, so a plan that waited can never grow into a card download.
  const pricesOnly = prices && { sizeBytes: prices.bytes, run: workerRun(manifest.v2, manifest, 'prices') };
  if (chunks.length) {
    return {
      kind: 'card-data',
      sizeBytes: totalBytes(chunks, prices),
      run: workerRun(manifest.v2, manifest, 'all'),
      ...(pricesOnly ? { prices: pricesOnly } : {}),
    };
  }
  return { kind: 'prices', ...pricesOnly! };
}
