import { db } from './schema.js';

// Typed key/value settings persisted in IndexedDB. Keys used so far:
//   cardDbVersion   — installed card-data version (manifest v2 dataVersion)
//   cardDbUpdatedAt — Scryfall bulk timestamp, shown on the About screen
//   cardDbChunks    — per-chunk {sha256, count} bookkeeping for delta updates
//   cardDbCounts    — expected row counts (integrity check at launch)
//   pricesSha256    — installed prices-artifact hash (compared to manifest)
//   pricesUpdatedAt — ISO date shown as "prices updated <date>"
//   activeTrade     — persisted in-flight trade session (resume prompt)
//   activeSoloTrade — in-flight solo trade's snapshot, both sides (resume prompt)
//   accountSession  — signed-in account {token, username, phase}; the phase says
//     how far this device is into joining it (account/link.ts, the only writer)
//   syncState       — the sync cursor for the account this device joined (the
//     engine moves it; account/link.ts creates and forgets it)
//   accountEnded    — note left when a session ended without a sign-out (link.ts)
//   goblinMode      — unlocks the collection pile view (useGoblinMode.ts)
//   ownProfile      — cached own profile {username, profile}: the header's picture and
//     Share's favorite check (account/ownProfile.ts; replaces ownProfileAvatar)
//   accountLastBackup / accountSyncConflict / accountAutoBackup /
//   accountLastAutoBackupAt — backup bookkeeping (account/session.ts)
//   lastSeenAppVersion — app version the "What's changed" popup has caught the
//     device up to (components/WhatsNewModal.tsx)
//   lastPriceRecordDay / lastPriceSweepDay — daily price recording and the
//     weekly stale-history sweep (price/tracking.ts)

export async function getSetting<T = unknown>(key: string): Promise<T | undefined> {
  const row = await db.settings.get(key);
  return row?.value as T | undefined;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}

export async function deleteSetting(key: string): Promise<void> {
  await db.settings.delete(key);
}
