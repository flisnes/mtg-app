import { stampOf, type RowOf, type SyncTable } from '@mtg/shared';
import { db } from '../db/schema.js';

// Sync outbox staging. Every dataAccess mutation stages the latest state of
// each touched row here, inside the same Dexie transaction (db.outbox must be
// in the transaction scope). The sync engine drains the outbox when signed in;
// signed out it is cheap bookkeeping that a later first-login seed ignores
// (seeding reads the full tables, not the outbox).
//
// One entry per (tbl, rowId) — a newer local change replaces the pending one,
// which is exactly last-write-wins from the server's point of view.
//
// Applying changes RECEIVED from the server must bypass dataAccess entirely
// (write tables directly), so remote rows are never re-staged.

// Which field holds a row's last-write-wins stamp is the registry's to say
// (stampOf): updatedAt everywhere but trades, which never change once completed.

/** Stage an upsert: the row's current full state. */
export async function stagePut<T extends SyncTable>(tbl: T, row: RowOf<T>): Promise<void> {
  await db.outbox.put({ tbl, rowId: row.id, updatedAt: stampOf(tbl, row), row });
}

/** Stage many upserts in one write (bulk imports/seeds). */
export async function stagePutMany<T extends SyncTable>(tbl: T, rows: RowOf<T>[]): Promise<void> {
  if (rows.length === 0) return;
  await db.outbox.bulkPut(rows.map((row) => ({ tbl, rowId: row.id, updatedAt: stampOf(tbl, row), row })));
}

/** Stage a delete (tombstone), stamped now unless the caller needs it later than that. */
export async function stageDelete(tbl: SyncTable, rowId: string, updatedAt = Date.now()): Promise<void> {
  await db.outbox.put({ tbl, rowId, updatedAt, deleted: true });
}
