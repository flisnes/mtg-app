import { beforeEach, describe, expect, it } from 'vitest';
import {
  SYNC_TABLES,
  TRANSFER_TABLES,
  USER_TABLES,
  USER_TABLE_NAMES,
  isSyncTable,
  sanitizeCardBehavior,
  type SyncChange,
  type UserTable,
} from '@mtg/shared';
import { SAMPLE_ROWS, sampleRows } from '../../shared/test/sampleRows.js';
import { db, SYNCED_TABLES, USER_DATA_TABLES, userTable } from '../src/db/schema.js';
import { deleteAllUserData, replaceAllUserData } from '../src/db/userData.js';
import { applyServerChanges, stageEverything } from '../src/sync/engine.js';
import { exportUserData, sanitizeTransferPayload } from '../src/transfer/payload.js';

// Every user-data table, through the two roads a row takes off a device and
// back: the account (staged, pushed, pulled, applied) and a device transfer
// (exported, serialized, sanitized, restored). The sample rows set every field
// each table declares, so a field that one of the roads loses fails here, and
// so does a table one of them forgets. Both happened by hand-kept lists:
// deck folders were exported and never restored, and a new field cost a
// release each time a sanitizer had not heard of it.

const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

async function seed(): Promise<void> {
  for (const tbl of USER_TABLE_NAMES) await userTable(tbl).bulkAdd(sampleRows(tbl) as never[]);
}

/** A table's rows, in key order. */
async function stored(tbl: UserTable): Promise<unknown[]> {
  const key = USER_TABLES[tbl].key;
  const rows = (await userTable(tbl).toArray()) as unknown as Record<string, string>[];
  return rows.sort((a, b) => (a[key]! < b[key]! ? -1 : 1));
}

const sample = (tbl: UserTable): unknown[] => {
  const key = USER_TABLES[tbl].key;
  return (sampleRows(tbl) as unknown as Record<string, string>[]).sort((a, b) => (a[key]! < b[key]! ? -1 : 1));
};

beforeEach(async () => {
  await Promise.all([...db.tables].map((t) => t.clear()));
});

describe('the registry and the database', () => {
  it('name the same tables, keyed the same way', () => {
    for (const tbl of USER_TABLE_NAMES) {
      expect(db.tables.map((t) => t.name)).toContain(tbl);
      expect(db.table(tbl).schema.primKey.keyPath).toBe(USER_TABLES[tbl].key);
    }
    expect(USER_DATA_TABLES.map((t) => t.name)).toEqual(USER_TABLE_NAMES);
    expect(SYNCED_TABLES.map((t) => t.name)).toEqual(SYNC_TABLES);
  });

  it('"delete all my data" empties every one of them', async () => {
    await seed();
    await deleteAllUserData();
    for (const tbl of USER_TABLE_NAMES) expect(await userTable(tbl).count(), tbl).toBe(0);
  });
});

describe('through the account', () => {
  /** Everything this device holds, as the changes another device would pull. */
  async function pushed(): Promise<SyncChange[]> {
    // An async scope, as the sign-in flow has: Dexie only follows native awaits inside one.
    await db.transaction('rw', [...SYNCED_TABLES, db.outbox], async () => {
      await stageEverything();
    });
    const outbox = await db.outbox.toArray();
    return wire(outbox).map((c, i) => ({ ...c, seq: i + 1 }));
  }

  it('a first seed stages every row of every synced table, and nothing else', async () => {
    await seed();
    const changes = await pushed();
    for (const tbl of SYNC_TABLES) {
      expect(changes.filter((c) => c.tbl === tbl).map((c) => c.rowId).sort(), tbl).toEqual(SAMPLE_ROWS[tbl].map((r) => r.id).sort());
    }
    expect(changes).toHaveLength(SYNC_TABLES.reduce((n, tbl) => n + SAMPLE_ROWS[tbl].length, 0));
    // Each change is stamped with its row's own stamp, wherever the table keeps it.
    expect(changes.find((c) => c.tbl === 'trades')!.updatedAt).toBe(SAMPLE_ROWS.trades[0]!.completedAt);
    expect(changes.find((c) => c.rowId === 'e1')!.updatedAt).toBe(SAMPLE_ROWS.collection[0]!.updatedAt);
  });

  it('every field of every synced table comes back on another device', async () => {
    await seed();
    const changes = await pushed();
    await Promise.all([...db.tables].map((t) => t.clear())); // the other device

    expect(await applyServerChanges(changes)).toBeNull();
    for (const tbl of SYNC_TABLES) expect(await stored(tbl), tbl).toStrictEqual(sample(tbl));
    // What does not sync did not travel.
    for (const tbl of USER_TABLE_NAMES.filter((t) => !isSyncTable(t))) expect(await userTable(tbl).count(), tbl).toBe(0);
  });

  it('a newer local row is not overwritten, whichever field holds the stamp', async () => {
    await seed();
    const changes = (await pushed()).map((c) => ({ ...c, updatedAt: c.updatedAt - 1 }));
    await db.outbox.clear();
    // The same rows, a moment older and with a mark on them: none may land.
    const marked = changes.map((c) => ({ ...c, row: { ...(c.row as object), fromTheFuture: 'older copy' } }));
    await applyServerChanges(marked);
    for (const tbl of SYNC_TABLES) expect(await stored(tbl), tbl).toStrictEqual(sample(tbl));
  });

  it('a tombstone removes the row from any synced table', async () => {
    await seed();
    const tombstones = (await pushed()).map(({ row: _row, ...c }) => ({ ...c, updatedAt: c.updatedAt + 1, deleted: true as const }));
    await db.outbox.clear();
    await applyServerChanges(tombstones);
    for (const tbl of SYNC_TABLES) expect(await userTable(tbl).count(), tbl).toBe(0);
  });
});

describe('through a device transfer', () => {
  it('exports every transferred table, in the registry’s order', async () => {
    await seed();
    const payload = await exportUserData();
    expect(Object.keys(payload)).toEqual(['version', ...TRANSFER_TABLES]);
    for (const tbl of TRANSFER_TABLES) expect(payload[tbl], tbl).toHaveLength(SAMPLE_ROWS[tbl].length);
  });

  it('every field of every table comes back on the receiving device', async () => {
    await seed();
    const sent = wire(await exportUserData());
    await Promise.all([...db.tables].map((t) => t.clear())); // the receiving device

    const received = sanitizeTransferPayload(sent, sanitizeCardBehavior)!;
    await replaceAllUserData(received);
    for (const tbl of TRANSFER_TABLES) expect(await stored(tbl), tbl).toStrictEqual(sample(tbl));
  });

  it('replaces what the receiving device held, in every table', async () => {
    for (const tbl of USER_TABLE_NAMES) {
      const key = USER_TABLES[tbl].key;
      await userTable(tbl).bulkAdd(sampleRows(tbl).map((row) => ({ ...row, [key]: `stale-${(row as unknown as Record<string, string>)[key]}` })) as never[]);
    }
    await replaceAllUserData(sanitizeTransferPayload({ version: 1 }, sanitizeCardBehavior)!);
    for (const tbl of USER_TABLE_NAMES) expect(await userTable(tbl).count(), tbl).toBe(0);
  });

  it('a payload from before a table existed restores the rest', async () => {
    await seed();
    const { deckFolders: _f, deckBehaviors: _b, sealedItems: _s, sealedPriceHistories: _h, ...older } = wire(await exportUserData());
    const received = sanitizeTransferPayload(older, sanitizeCardBehavior)!;
    expect(received.deckFolders).toEqual([]);
    expect(received.collection).toStrictEqual(sample('collection'));
    // The deck arrives; the folder it sat in did not, so it is simply unfiled.
    expect(received.decks.find((d) => d.id === 'd1')).not.toHaveProperty('folderId');
    expect(received.deckCards).toHaveLength(SAMPLE_ROWS.deckCards.length);
  });
});
