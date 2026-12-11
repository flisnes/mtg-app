import { describe, expect, it } from 'vitest';
import {
  SYNC_MAX_ROW_BYTES,
  SYNC_TABLES,
  TRANSFER_TABLES,
  USER_TABLES,
  USER_TABLE_NAMES,
  isSyncTable,
  notCarried,
  sanitizeCardBehavior,
  sanitizeRow,
  sanitizeSyncedRow,
  stampOf,
  type SyncTable,
  type UserTable,
} from '../src/index.js';
import { SAMPLE_ROWS, sampleRows } from './sampleRows.js';

// The table registry (src/tables.ts). What these pin:
//
// - which tables sync and which travel, as the wire has them today;
// - every field a table declares survives the strict path (a device transfer)
//   and the sync path, proven on a sample row that sets it;
// - a field nobody declared is dropped from a stranger's row and kept on the
//   user's own, and the same for a value of an open enum.

type Cleaner = ((...args: unknown[]) => unknown) & { open?: ReadonlySet<string> };
const fieldsOf = (tbl: UserTable) => USER_TABLES[tbl].fields as unknown as Record<string, Cleaner>;
const carriedFields = (tbl: UserTable) =>
  Object.entries(fieldsOf(tbl))
    .filter(([, clean]) => clean !== notCarried)
    .map(([name]) => name);

/** A stranger's row: behaviors are validated, nothing unknown is kept. */
const STRANGER = { cleanBehavior: sanitizeCardBehavior };

describe('the tables', () => {
  it('are these, in this order', () => {
    // The order is the order a transfer payload lists them in and a first seed stages them in.
    expect(USER_TABLE_NAMES).toEqual([
      'collection',
      'sealedItems',
      'wishlist',
      'decks',
      'deckCards',
      'deckFolders',
      'deckBehaviors',
      'trades',
      'priceHistories',
      'sealedPriceHistories',
      'events',
    ]);
  });

  it('sync everything but the price readings, which are derived on each device', () => {
    // Taking a table off this list is a protocol change: the server refuses a
    // table it does not know, and every device stops hearing about its rows.
    expect(SYNC_TABLES).toEqual(['collection', 'sealedItems', 'wishlist', 'decks', 'deckCards', 'deckFolders', 'deckBehaviors', 'trades', 'events']);
    expect(USER_TABLE_NAMES.filter((t) => !isSyncTable(t))).toEqual(['priceHistories', 'sealedPriceHistories']);
  });

  it('all travel in a device transfer', () => {
    expect(TRANSFER_TABLES).toEqual(USER_TABLE_NAMES);
  });

  it('cap a synced row per table, with room for a big trade', () => {
    expect(SYNC_MAX_ROW_BYTES).toEqual({
      collection: 4_000,
      sealedItems: 4_000,
      wishlist: 4_000,
      decks: 16_000,
      deckCards: 4_000,
      deckFolders: 4_000,
      deckBehaviors: 4_000,
      trades: 256_000,
      events: 4_000,
    });
  });

  it('leave these enums open to values a newer build mints', () => {
    // Closing one makes every older device coerce the new value to a default
    // and, once it edits the row, push the default back to the account.
    const open = Object.fromEntries(
      USER_TABLE_NAMES.map((tbl) => [tbl, Object.keys(fieldsOf(tbl)).filter((name) => fieldsOf(tbl)[name]!.open)] as const).filter(
        ([, names]) => names.length,
      ),
    );
    expect(open).toEqual({
      collection: ['condition', 'finish'],
      wishlist: ['condition', 'finish'],
      decks: ['format'],
      deckCards: ['condition', 'finish', 'board'],
      events: ['kind', 'condition', 'finish', 'reason', 'board', 'source'],
    });
  });

  it('only know a table by its own name', () => {
    expect(isSyncTable('collection')).toBe(true);
    expect(isSyncTable('priceHistories')).toBe(false);
    expect(isSyncTable('linenBinders')).toBe(false);
    // Names every object answers to are not tables.
    expect(isSyncTable('constructor')).toBe(false);
    expect(isSyncTable('__proto__')).toBe(false);
    expect(isSyncTable(undefined)).toBe(false);
  });
});

describe.each(USER_TABLE_NAMES)('%s', (tbl) => {
  const fields = fieldsOf(tbl);
  const key = USER_TABLES[tbl].key;

  it('has a sample for every field it carries, and a cleaner for every field sampled', () => {
    const sampled = [...new Set(SAMPLE_ROWS[tbl].flatMap((row) => Object.keys(row)))].sort();
    // A name on the left only: the field has a cleaner and no sample row sets
    // it, so nothing proves it survives. Add it to shared/test/sampleRows.ts.
    // On the right only: a row sets a field the registry has no cleaner for.
    expect(carriedFields(tbl).sort()).toEqual(sampled);
  });

  it('keeps every field of a well-formed row from a stranger', () => {
    for (const [i, row] of sampleRows(tbl).entries()) {
      expect(sanitizeRow(tbl, row, STRANGER)).toStrictEqual(SAMPLE_ROWS[tbl][i]);
    }
  });

  it('drops a field nobody declared from a stranger’s row', () => {
    const row = { ...sampleRows(tbl)[0]!, fromTheFuture: 1 };
    expect(sanitizeRow(tbl, row, STRANGER)).toStrictEqual(SAMPLE_ROWS[tbl][0]);
  });

  it('refuses a row without its key, and anything that is not a row', () => {
    const { [key]: _key, ...keyless } = sampleRows(tbl)[0] as unknown as Record<string, unknown>;
    expect(sanitizeRow(tbl, keyless, STRANGER)).toBeNull();
    expect(sanitizeRow(tbl, { ...keyless, [key]: '' }, STRANGER)).toBeNull();
    expect(sanitizeRow(tbl, null, STRANGER)).toBeNull();
    expect(sanitizeRow(tbl, 'row', STRANGER)).toBeNull();
    expect(sanitizeRow(tbl, [SAMPLE_ROWS[tbl][0]], STRANGER)).toBeNull();
  });

  it('leaves behind what a transfer does not carry', () => {
    const left = Object.keys(fields).filter((name) => fields[name] === notCarried);
    const row = { ...sampleRows(tbl)[0]!, ...Object.fromEntries(left.map((name) => [name, [1, 2]])) };
    expect(sanitizeRow(tbl, row, STRANGER)).toStrictEqual(SAMPLE_ROWS[tbl][0]);
  });
});

describe.each([...SYNC_TABLES])('%s, coming back from the account', (tbl: SyncTable) => {
  const fields = fieldsOf(tbl);

  it('keeps every field of a row this build wrote', () => {
    for (const [i, row] of sampleRows(tbl).entries()) {
      expect(sanitizeSyncedRow(tbl, row)).toStrictEqual(SAMPLE_ROWS[tbl][i]);
    }
  });

  it('keeps a field a newer build added, and still cleans the ones it knows', () => {
    const row = { ...sampleRows(tbl)[0]!, fromTheFuture: { any: ['shape'] }, id: 'x'.repeat(500) };
    const clean = sanitizeSyncedRow(tbl, row) as unknown as Record<string, unknown>;
    expect(clean.fromTheFuture).toEqual({ any: ['shape'] });
    expect(clean.id).toHaveLength(128);
  });

  it('never takes a key that would rewrite the prototype', () => {
    const row = JSON.parse(JSON.stringify(sampleRows(tbl)[0]).replace(/^\{/, '{"__proto__":{"polluted":true},"constructor":1,'));
    const clean = sanitizeSyncedRow(tbl, row) as unknown as Record<string, unknown>;
    expect(Object.keys(clean).sort()).toEqual(Object.keys(SAMPLE_ROWS[tbl][0]!).sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('has a stamp on every row', () => {
    for (const row of SAMPLE_ROWS[tbl]) {
      const stamp = stampOf(tbl, row);
      expect(stamp).toBeGreaterThan(0);
      expect(stamp).toBe((row as unknown as Record<string, unknown>)[USER_TABLES[tbl].stamp]);
    }
    expect(stampOf(tbl, {})).toBe(0);
  });

  const open = Object.keys(fields).filter((name) => fields[name]!.open);
  it.each(open)('keeps a value of %s that a newer build minted, and a stranger’s is not trusted', (name) => {
    const sample = sampleRows(tbl).find((row) => name in row) as unknown as Record<string, unknown>;
    expect(sample, `no sample row sets ${tbl}.${name}`).toBeDefined();
    const row = { ...sample, [name]: 'minted-later' };
    expect((sanitizeSyncedRow(tbl, row) as unknown as Record<string, unknown>)[name]).toBe('minted-later');
    // The strict path falls back to a value it knows, leaves the field off, or
    // (an event of no known kind) refuses the row.
    const strict = sanitizeRow(tbl, row, STRANGER) as unknown as Record<string, unknown> | null;
    expect(strict?.[name]).not.toBe('minted-later');
    // Junk is not a variant: too long, or not a string at all.
    for (const junk of ['x'.repeat(41), '', 42, { nested: true }]) {
      const got = sanitizeSyncedRow(tbl, { ...sample, [name]: junk }) as unknown as Record<string, unknown> | null;
      expect(got?.[name]).not.toEqual(junk);
    }
  });
});

describe('rules that span fields', () => {
  it('a binder or a box carries no format, folder or archive stamp', () => {
    const deck = sampleRows('decks')[0]!;
    const binder = sanitizeRow('decks', { ...deck, kind: 'binder' })!;
    expect(binder).not.toHaveProperty('format');
    expect(binder).not.toHaveProperty('folderId');
    expect(binder).not.toHaveProperty('archivedAt');
    expect(binder.emblem).toEqual(deck.emblem);
    // A row from before storage existed has no kind, and is a deck.
    const { kind: _kind, format: _format, ...old } = deck;
    expect(sanitizeRow('decks', old)).toMatchObject({ kind: 'deck', format: 'casual', folderId: 'f1' });
  });

  it('an "any printing" basic names no printing and asks nothing of a copy', () => {
    const named = sampleRows('deckCards')[0]!;
    const basic = sanitizeRow('deckCards', { ...named, anyBasic: true })!;
    expect(basic).toStrictEqual({ id: 'c1', deckId: 'd1', oracleId: 'o1', anyBasic: true, tags: ['Draw', 'Ramp'], chosenColor: 'R', quantity: 2, board: 'side', updatedAt: 2600 });
    // The same on the sync path, for the values this build knows.
    expect(sanitizeSyncedRow('deckCards', { ...named, anyBasic: true })).toStrictEqual(basic);
  });

  it('the tradelist count never exceeds the copies', () => {
    expect(sanitizeRow('collection', { ...sampleRows('collection')[0]!, quantity: 3, quantityForTrade: 99 })!.quantityForTrade).toBe(3);
  });

  it('a row with no edit stamp borrows the one it was made with', () => {
    const { updatedAt: _w, ...wish } = sampleRows('wishlist')[0]!;
    expect(sanitizeRow('wishlist', wish)!.updatedAt).toBe(wish.createdAt);
    const { updatedAt: _e, ...event } = sampleRows('events')[0]!;
    expect(sanitizeRow('events', event)!.updatedAt).toBe(event.ts);
    // Invented stamps agree with each other: one clock reading per row.
    const invented = sanitizeRow('wishlist', { ...wish, createdAt: 'yesterday' })!;
    expect(invented.updatedAt).toBe(invented.createdAt);
  });

  it('price lanes come out the same length, foil never longer', () => {
    const h = sanitizeRow('priceHistories', { scryfallId: 's1', startDay: '2026-01-01', eur: [1, 2, 3], usd: [4], eurFoil: [5, 6, 7, 8, 9] })!;
    expect(h).toStrictEqual({ scryfallId: 's1', startDay: '2026-01-01', eur: [1, 2, 3], usd: [4, null, null], eurFoil: [5, 6, 7] });
    expect(sanitizeRow('priceHistories', { scryfallId: 's1', startDay: '2026-01-01', eur: [], usd: [] })).toBeNull();
    expect(sanitizeRow('priceHistories', { scryfallId: 's1', startDay: 'January', eur: [1], usd: [1] })).toBeNull();
  });

  it('a behavior is validated for a stranger and kept whole for the user', () => {
    const row = { ...sampleRows('deckBehaviors')[0]!, behavior: { v: 1, rules: [{ on: 'a trigger from the future', steps: [] }] } };
    expect(sanitizeSyncedRow('deckBehaviors', row)!.behavior).toEqual(row.behavior);
    expect(sanitizeRow('deckBehaviors', { ...row, behavior: { v: 999, rules: [] } }, STRANGER)).toBeNull();
    expect(sanitizeSyncedRow('deckBehaviors', { ...row, behavior: 'draw a card' })).toBeNull();
  });
});
