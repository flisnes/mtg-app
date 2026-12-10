import { forgetSyncCursor, getAccountSession } from '../account/link.js';
import { db, USER_DATA_TABLES } from './schema.js';
import type { TransferPayload } from '../transfer/payload.js';

/** What a wipe touches: the tables, the outbox, and the settings row holding the sync cursor. */
const WIPE_SCOPE = [...USER_DATA_TABLES, db.outbox, db.settings];

/**
 * Empty every user-data table and the outbox, and forget the sync cursor with
 * them. The cursor says "this device holds the account up to here"; left
 * behind, the next sign-in to the same account resumed from it and pulled
 * nothing, so a wiped device stayed empty and believed it was in sync.
 */
async function clearUserDataTables(): Promise<void> {
  await Promise.all([...USER_DATA_TABLES, db.outbox].map((t) => t.clear()));
  await forgetSyncCursor();
}

/**
 * Replace every user-data table with a device transfer's (already sanitized)
 * contents, atomically. Card DB and settings are kept — transferred rows
 * reference cards by id only, resolved against this device's card DB. The
 * sync outbox is cleared: the replaced rows no longer exist to push. So is the
 * sync cursor: what it described is gone, and signing in afterwards must ask
 * which side wins, not resume.
 */
export async function replaceAllUserData(data: Omit<TransferPayload, 'version'>): Promise<void> {
  // Wipe-and-replace stages no tombstones, so doing it while signed in would
  // silently diverge from the synced account. The UI hides the receive option
  // when signed in; guard here too, in case a user signs in while a received
  // payload is waiting at the review step.
  if (await getAccountSession()) {
    throw new Error('Sign out before replacing this device’s data from another device.');
  }
  await db.transaction('rw', WIPE_SCOPE, async () => {
    await clearUserDataTables();
    await Promise.all([
      db.collection.bulkAdd(data.collection),
      db.sealedItems.bulkAdd(data.sealedItems),
      db.wishlist.bulkAdd(data.wishlist),
      db.decks.bulkAdd(data.decks),
      db.deckCards.bulkAdd(data.deckCards),
      // deckFolders was serialized and sanitized but never restored, so a
      // transfer silently unfiled every deck on the receiving device.
      db.deckFolders.bulkAdd(data.deckFolders),
      db.deckBehaviors.bulkAdd(data.deckBehaviors),
      db.trades.bulkAdd(data.trades),
      db.priceHistories.bulkAdd(data.priceHistories),
      db.sealedPriceHistories.bulkAdd(data.sealedPriceHistories),
      db.events.bulkAdd(data.events),
    ]);
  });
}

/** Wipe every user-data table (Settings: "delete all my data"). Card DB is kept. */
export async function deleteAllUserData(): Promise<void> {
  await db.transaction('rw', WIPE_SCOPE, () => clearUserDataTables());
}
