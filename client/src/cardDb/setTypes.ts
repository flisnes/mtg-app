import type { CardDbArtifactMeta, SetTypeMap } from '@mtg/shared';
import { PROMO_SET_TYPES } from '@mtg/shared';
import { db } from '../db/schema.js';
import { fetchArtifactText } from './artifact.js';
import { CARD_DB_BASE } from './config.js';
import { installedCache } from './installed.js';
import { getManifest } from './manifest.js';

// Set code → Scryfall set_type, the signal that tells a normal release from a
// promo product, Secret Lair, token sheet or memorabilia set. The slim card
// rows deliberately don't carry it (it's per-set, not per-card), so it ships as
// its own tiny artifact — a few KB for every set ever printed.
//
// Same lifecycle as the sealed catalog (sealed/store.ts): not part of the
// startup sync, fetched the first time something needs it, cached in one
// IndexedDB row, refreshed only when the served hash moves. Everything here is
// best-effort — with no map the caller falls back to the plain latest printing.

export interface SetTypesRow {
  key: 'current';
  /** sha256 of the uncompressed JSON, matched against the manifest. */
  sha256: string;
  types: SetTypeMap;
}

async function download(meta: CardDbArtifactMeta): Promise<SetTypesRow> {
  const text = await fetchArtifactText(meta, 'set-types');
  const row: SetTypesRow = { key: 'current', sha256: meta.sha256, types: JSON.parse(text) as SetTypeMap };
  await db.setTypes.put(row);
  return row;
}

/**
 * When a load that found nothing because the network failed may try again.
 * Until then the miss is remembered: the promo check runs per printing, per
 * search result, and must not reach for the network each time.
 */
let retryAt = 0;
const RETRY_MS = 60_000;

async function load(): Promise<SetTypeMap | null> {
  retryAt = 0;
  const installed = await db.setTypes.get('current');
  let failed = false;
  if (CARD_DB_BASE) {
    try {
      const meta = (await getManifest()).v2?.sets;
      if (meta && installed?.sha256 !== meta.sha256) return (await download(meta)).types;
    } catch {
      // Offline / older build with no sets artifact → use whatever is cached.
      failed = true;
    }
  }
  if (failed && !installed) retryAt = Date.now() + RETRY_MS;
  return installed?.types ?? null;
}

/**
 * The map held in memory once loaded, for useSetTypes to render from. Dropped
 * with the card data (installed.ts), so a set new in an update gets its type.
 */
export const setTypes = installedCache('cards', load);

/**
 * The set-type map, or null when we've never managed to get one. Refreshes when
 * online and the hash has moved; any failure falls back to the cached copy.
 */
export function loadSetTypes(): Promise<SetTypeMap | null> {
  if (retryAt && Date.now() >= retryAt) {
    retryAt = 0;
    setTypes.drop();
  }
  return setTypes.get();
}

/**
 * Is this printing a promo rather than a normal-set card? Checks the per-card
 * `promo` flag first, then the set's type. An unknown set counts as normal — see
 * PROMO_SET_TYPES on why the safe failure is "show a real printing".
 */
export function isPromoPrinting(p: { set: string; promo?: boolean }, types: SetTypeMap | null): boolean {
  if (p.promo) return true;
  const t = types?.[p.set];
  return t ? PROMO_SET_TYPES.has(t) : false;
}
