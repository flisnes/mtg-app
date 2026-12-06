import type { CardDbArtifactMeta, OracleTagDictionary } from '@mtg/shared';
import { db } from '../db/schema.js';
import { fetchArtifactText } from './artifact.js';
import { CARD_DB_BASE } from './config.js';
import { getManifest } from './manifest.js';
import { NO_VOCABULARY, oracleTagsFrom, type OracleTags } from './oracleTagVocabulary.js';

// Where the Scryfall Tagger oracle-tag vocabulary behind `otag:` search comes
// from. Each oracle card row carries sorted indices into this list
// (OracleCard.tags); the list itself ships separately because it's
// per-vocabulary, not per-card. What a vocabulary can answer is
// oracleTagVocabulary.ts; this module only decides which one is current.
//
// Same lifecycle as the set-type map (setTypes.ts): not part of the startup
// sync, fetched the first time a search needs it, cached in one IndexedDB row,
// refreshed only when the served hash moves. Best-effort throughout — with no
// dictionary `otag:` resolves nothing and falls back to plain name text, which
// is the same thing a typo does.
//
// Nothing reads the current vocabulary out of this module on the side. A caller
// gets one from `loadOracleTags()` (awaited) or `useOracleTags()` (rendered) and
// hands it to whatever parses or counts, so what a query resolved against is
// the caller's own input rather than whatever had loaded by then.

export interface OracleTagsRow {
  key: 'current';
  /** sha256 of the uncompressed JSON, matched against the manifest. */
  sha256: string;
  dictionary: OracleTagDictionary;
}

/** What useOracleTags renders from: the vocabulary, and whether a load has run. */
export interface OracleTagsState {
  readonly tags: OracleTags;
  /** Set once the load has run, dictionary or not — a miss must not refetch per keystroke. */
  readonly loaded: boolean;
}

// Two states with the same empty vocabulary, on purpose. Dropping a vocabulary
// that turned out not to exist has to read as a change, or the hook would not
// ask again after the card-data update that brings one.
const UNLOADED: OracleTagsState = { tags: NO_VOCABULARY, loaded: false };
const ABSENT: OracleTagsState = { tags: NO_VOCABULARY, loaded: true };

let state: OracleTagsState = UNLOADED;
let inFlight: Promise<OracleTags> | null = null;
/**
 * When a load that came back empty-handed because the network failed may try
 * again. Without it, being offline at the first `otag:` of a session turned the
 * filter off until the next launch.
 */
let retryAt = 0;
const RETRY_MS = 60_000;

const listeners = new Set<() => void>();

function set(next: OracleTagsState): void {
  if (next === state) return;
  state = next;
  for (const l of listeners) l();
}

export function oracleTagsState(): OracleTagsState {
  return state;
}

export function subscribeOracleTags(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function register(dictionary: OracleTagDictionary | null): OracleTags {
  set(dictionary ? { tags: oracleTagsFrom(dictionary), loaded: true } : ABSENT);
  return state.tags;
}

async function download(meta: CardDbArtifactMeta): Promise<OracleTagDictionary> {
  const dictionary = JSON.parse(await fetchArtifactText(meta, 'oracle-tags')) as OracleTagDictionary;
  await db.oracleTags.put({ key: 'current', sha256: meta.sha256, dictionary });
  return dictionary;
}

/**
 * The vocabulary to parse `otag:` against, loaded if it has not been. Resolves
 * immediately once loaded, so callers can await it on every search without
 * paying for it more than once. NO_VOCABULARY when there is none to be had.
 */
export async function loadOracleTags(): Promise<OracleTags> {
  if (state.loaded && !(retryAt && Date.now() >= retryAt)) return state.tags;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const installed = await db.oracleTags.get('current');
    let failed = false;
    if (CARD_DB_BASE) {
      try {
        const meta = (await getManifest()).v2?.tags;
        if (meta && installed?.sha256 !== meta.sha256) {
          retryAt = 0;
          return register(await download(meta));
        }
      } catch {
        // Offline, or a card DB built before `otag:` existed — use what's cached.
        failed = true;
      }
    }
    retryAt = failed && !installed ? Date.now() + RETRY_MS : 0;
    return register(installed?.dictionary ?? null);
  })();
  const pending = inFlight;
  try {
    return await pending;
  } finally {
    inFlight = null;
  }
}

/**
 * Forget the loaded vocabulary so the next search fetches it again. Called
 * after a card-DB import: the tags artifact only appeared in the manifest with
 * v0.145.0, so a client that looked before the rebuilt DB was published cached
 * "there is no vocabulary" for the rest of the session and kept resolving
 * `otag:` to nothing even once the data was there.
 */
export function invalidateOracleTags(): void {
  retryAt = 0;
  set(UNLOADED);
}
