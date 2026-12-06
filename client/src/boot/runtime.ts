import { db } from '../db/schema.js';
import { getSetting, setSetting } from '../db/settings.js';
import { loadEndpoints, serverKnown } from '../endpoints.js';
import { hasUsableLocalDb, prepareInitialDownload } from '../cardDb/sync.js';
import { APP_VERSION } from '../version.js';
import { logError } from '../errorLog.js';
import { maybeFetchMatches } from '../account/notifications.js';
import { initSyncEngine } from '../sync/engine.js';
import { initAgentBridge } from '../agent/status.js';
import { recordSealedPrices } from '../price/sealedTracking.js';
import { ensureRates } from '../price/rates.js';
import { clearLegacyOcrCache } from '../scan/ocrLegacyCache.js';
import { startImageCacheUpkeep } from '../util/imageCache.js';
import { afterPaint } from '../util/afterPaint.js';
import { runChores, type Chore } from '../util/chores.js';
import { readLocal, writeLocal } from '../util/localStore.js';
import { requestPersistentStorage, STORAGE_PERSIST_ASKED_KEY } from '../util/persistStorage.js';
import { createBoot } from './boot.js';

// The real steps behind the boot sequence (boot.ts), and the one instance the
// app runs on. main.tsx starts it; App.tsx renders from its state.

/**
 * Ask the browser not to evict this origin's storage. Waits for onboarding: a
 * brand-new visitor has nothing to lose yet, and Firefox shows a prompt.
 */
async function keepStorage(): Promise<void> {
  if (!(await getSetting<boolean>('onboardingComplete'))) return;
  await requestPersistentStorage(navigator.storage, {
    read: () => readLocal(STORAGE_PERSIST_ASKED_KEY),
    write: (v) => writeLocal(STORAGE_PERSIST_ASKED_KEY, v),
  });
}

// Each chore stands alone: one that throws does not take the others with it
// (util/chores.ts). The collection's own daily prices are not here, because
// they wait on the snapshot: see DailyPriceRecorder in App.tsx.
const LAUNCH_CHORES: readonly Chore[] = [
  // Record today's price for every unopened product on the sealed shelf.
  ['sealed-prices', recordSealedPrices],
  // Top up today's exchange rates if the display currency needs any
  // (no-op when prices are shown in the currency Scryfall already quotes).
  ['rates', ensureRates],
  // Signed-in: start the sync engine (live push + outbox drain), then
  // refresh trade-match notifications (throttled).
  ['sync', initSyncEngine],
  ['matches', maybeFetchMatches],
  // Agent connections (Settings): no-op unless the pref is on.
  ['agent-bridge', initAgentBridge],
  // Trim the card-image cache back to this device's budget (Settings →
  // Card images); the service worker only enforces the build-time ceiling.
  ['image-cache', startImageCacheUpkeep],
  ['keep-storage', keepStorage],
  // Once per device: drop the trained data older versions cached.
  ['ocr-legacy-cache', clearLegacyOcrCache],
];

const log = (kind: string, err: unknown): void =>
  logError(kind, err instanceof Error ? err.message : String(err), err instanceof Error ? err.stack : undefined);

export const boot = createBoot({
  serverKnown,
  loadEndpoints,
  openDatabase: () => db.open(),
  hasCardData: hasUsableLocalDb,
  planDownload: prepareInitialDownload,
  online: () => navigator.onLine,
  readOnboarded: async () => !!(await getSetting<boolean>('onboardingComplete')),
  saveOnboarded: () => {
    void setSetting('onboardingComplete', true);
    // Stamped here, not lazily in useWhatsNew: this is the one moment that
    // unambiguously means "brand-new install, nothing to catch up on" (see
    // WhatsNewModal.tsx for the other half of this).
    void setSetting('lastSeenAppVersion', APP_VERSION);
  },
  // Everything in the list reads the same IndexedDB the first screen is
  // querying, so it waits for the browser to go idle (util/afterPaint.ts).
  startChores: () => afterPaint(() => runChores(LAUNCH_CHORES, (name, err) => log(`chore:${name}`, err))),
  logFailure: (where, err) => log(`boot:${where}`, err),
});
