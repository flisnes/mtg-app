import type { CardDbArtifactMeta, CardDbChunkMeta, CardDbManifest } from '@mtg/shared';
import { logError } from '../errorLog.js';
import { absent, list, Malformed, num, rec, str } from '../util/decode.js';
import { CARD_DB_BASE } from './config.js';

// The one place that fetches manifest.json. The card-DB sync, the version
// beacon, the tag vocabulary, the set-type map and the sealed catalog all read
// it, and on a launch they used to ask for it five to seven times in a row.
// Now they share one request: the promise is kept for a minute, so everything a
// launch or a return to the foreground kicks off rides on the same answer.
//
// `no-cache` rather than `no-store`: the browser still revalidates every time,
// but an unchanged manifest comes back as a 304 instead of the whole file.

const FRESH_MS = 60_000;

function artifact(v: unknown, path: string): CardDbArtifactMeta {
  const a = rec(v, path);
  return {
    url: str(a.url, `${path}.url`),
    bytes: num(a.bytes, `${path}.bytes`),
    sha256: str(a.sha256, `${path}.sha256`),
    count: num(a.count, `${path}.count`),
  };
}

function chunk(v: unknown, path: string): CardDbChunkMeta {
  return { key: str(rec(v, path).key, `${path}.key`), ...artifact(v, path) };
}

/** Artifacts the app works without: each is fetched lazily by the one feature that reads it. */
const OPTIONAL_ARTIFACTS = ['sealed', 'sealedPrices', 'sealedBoosters', 'sets', 'tags', 'cardmarket'] as const;

/**
 * Check a parsed manifest.json and rebuild it from the fields this build
 * reads. Throws Malformed when the card data itself cannot be described (the
 * chunk lists, the prices artifact, the version strings). An optional artifact
 * that is missing or unreadable is left out, as if that build never made it:
 * a bad sealed catalog entry is no reason to refuse card data.
 */
export function decodeManifest(raw: unknown): CardDbManifest {
  const r = rec(raw, 'manifest');
  const manifest: CardDbManifest = {
    cardDbVersion: str(r.cardDbVersion, 'cardDbVersion'),
    latestAppVersion: str(r.latestAppVersion, 'latestAppVersion'),
    pricesUpdatedAt: str(r.pricesUpdatedAt, 'pricesUpdatedAt'),
  };
  if (typeof r.minSupportedVersion === 'string') manifest.minSupportedVersion = r.minSupportedVersion;
  // Absent only on a manifest older than the chunked scheme; callers handle that.
  if (!absent(r.v2)) {
    const v2 = rec(r.v2, 'v2');
    const chunks = rec(v2.chunks, 'v2.chunks');
    manifest.v2 = {
      dataVersion: str(v2.dataVersion, 'v2.dataVersion'),
      chunks: {
        oracle: list(chunks.oracle, 'v2.chunks.oracle', chunk),
        printings: list(chunks.printings, 'v2.chunks.printings', chunk),
      },
      prices: artifact(v2.prices, 'v2.prices'),
    };
    for (const key of OPTIONAL_ARTIFACTS) {
      if (absent(v2[key])) continue;
      try {
        manifest.v2[key] = artifact(v2[key], `v2.${key}`);
      } catch {
        // left out: see above
      }
    }
  }
  return manifest;
}

let pending: { at: number; promise: Promise<CardDbManifest> } | null = null;
let latest: CardDbManifest | null = null;
const listeners = new Set<(m: CardDbManifest) => void>();

/**
 * The served manifest, shared with any other caller from the last minute.
 * `fresh` skips the shared answer (Settings' "Check now"). Throws when there is
 * no card-DB endpoint, the request fails or the file is not a manifest; a
 * failure is not remembered.
 */
export function getManifest(fresh = false): Promise<CardDbManifest> {
  if (!CARD_DB_BASE) return Promise.reject(new Error('no card DB endpoint'));
  if (!fresh && pending && Date.now() - pending.at < FRESH_MS) return pending.promise;

  const promise = (async () => {
    const res = await fetch(new URL('manifest.json', CARD_DB_BASE).href, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
    let manifest: CardDbManifest;
    try {
      manifest = decodeManifest(await res.json());
    } catch (err) {
      // Not JSON is a captive portal or a dead connection, which is nothing to
      // report. JSON of the wrong shape is a bad deploy, which is.
      if (err instanceof Malformed) logError('manifest', err.message);
      throw err;
    }
    latest = manifest;
    for (const l of listeners) l(manifest);
    return manifest;
  })();
  const entry = { at: Date.now(), promise };
  pending = entry;
  promise.catch(() => {
    if (pending === entry) pending = null;
  });
  return promise;
}

/**
 * Hear about every manifest fetched, whoever asked for it, starting with the
 * last one if there is one. The version beacon listens here instead of
 * fetching on its own schedule.
 */
export function onManifest(listener: (m: CardDbManifest) => void): () => void {
  listeners.add(listener);
  if (latest) listener(latest);
  return () => {
    listeners.delete(listener);
  };
}
