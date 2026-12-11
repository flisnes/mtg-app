import {
  MAX_ROW_QUANTITY,
  SYNC_MAX_ROW_ID,
  TRANSFER_TABLES,
  USER_TABLES,
  clampStr,
  sanitizeRow,
  type CleanCtx,
  type PriceHistory,
  type RowOf,
  type TransferTable,
} from '@mtg/shared';
import { entryKey, exactSlotKey, wishKey } from '../db/dataAccess.js';
import { db, USER_DATA_TABLES, userTable } from '../db/schema.js';
import { recordDay, toCents } from '../price/history.js';
import { sumQty } from '../util/groupBy.js';

// Device-transfer payload: every transferred user-data table, serialized on the
// sending device and re-validated on the receiving one. The card DB is NOT
// included: the receiving device has its own, and user rows reference cards by
// id only.
//
// Which tables travel, and how a row of each is cleaned, is the registry's
// (USER_TABLES in @mtg/shared). A table added there is exported, sanitized and
// restored without an edit here. What lives here is what takes more than one
// row to decide: duplicates, rows that describe the same thing, and rows that
// point at a row which did not make it.
//
// The sending peer is untrusted (no auth on the relay), so, like trade offers
// (trade/validate.ts), every row is sanitized before it touches Dexie.

export const PAYLOAD_VERSION = 1;

/** The rows of every transferred table, by table name. */
export type UserData = { [T in TransferTable]: RowOf<T>[] };

/**
 * A table missing from the payload (a sender older than the feature) reads as
 * empty, so every table is present after sanitizing.
 */
export type TransferPayload = { version: typeof PAYLOAD_VERSION } & UserData;

/** What a received payload contains, for the receiver's confirm screen. */
export interface TransferCounts {
  cards: number;
  collectionEntries: number;
  wishlist: number;
  decks: number;
  trades: number;
}

async function readTable<T extends TransferTable>(tbl: T, into: UserData): Promise<void> {
  into[tbl] = (await userTable(tbl).toArray()) as UserData[T];
}

/** Snapshot every transferred table (USER_DATA_TABLES is what deleteAllUserData clears). */
export async function exportUserData(): Promise<TransferPayload> {
  return db.transaction('r', USER_DATA_TABLES, async () => {
    const data = {} as UserData;
    for (const tbl of TRANSFER_TABLES) await readTable(tbl, data);
    return { version: PAYLOAD_VERSION, ...data };
  });
}

export function countsOf(p: TransferPayload): TransferCounts {
  return {
    cards: sumQty(p.collection),
    collectionEntries: p.collection.length,
    wishlist: p.wishlist.length,
    decks: p.decks.length,
    trades: p.trades.length,
  };
}

// ---------------------------------------------------------------------------
// Sanitization
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;

/**
 * Rows that are the same thing under two ids fold into one, quantities added:
 * the write layer keeps one row per identity, and a payload that breaks that
 * would break every lookup that assumes it. A table not listed is unique on its
 * key and nothing more.
 */
const SAME_THING: { [T in TransferTable]?: { key(row: RowOf<T>): string; fold(into: RowOf<T>, row: RowOf<T>): void } } = {
  // The full row identity (printing, condition, finish, language, special
  // conditions), the same invariant as applyImport.
  collection: {
    key: entryKey,
    fold(into, row) {
      into.quantity = Math.min(MAX_ROW_QUANTITY, into.quantity + row.quantity);
      into.quantityForTrade = Math.min(into.quantityForTrade + row.quantityForTrade, into.quantity);
    },
  },
  // Owning "two Bloomburrow booster boxes" is one row with quantity 2, the
  // invariant addSealedItem keeps locally.
  sealedItems: { key: (item) => item.productId, fold: addQuantity },
  wishlist: { key: (wish) => `${wish.oracleId}|${wishKey(wish)}`, fold: addQuantity },
  // The write layer's own slot identity: two printings of a card, or an owned
  // Island beside the lands-box ones, are separate slots and stay that way.
  deckCards: { key: (slot) => `${slot.deckId}|${exactSlotKey(slot, slot)}`, fold: addQuantity },
};

function addQuantity(into: { quantity: number }, row: { quantity: number }): void {
  into.quantity = Math.min(MAX_ROW_QUANTITY, into.quantity + row.quantity);
}

/**
 * A row that names a row of another table. When that one did not survive (or
 * was never sent), the row either goes with it or lets go of it:
 *
 * - A slot or a behavior without its deck is dropped: nothing would ever read
 *   it and nothing would ever delete it.
 * - A deck whose folder is gone becomes unorganized, not dangling.
 */
const POINTS_AT: { [T in TransferTable]?: { field: keyof RowOf<T> & string; table: TransferTable; orphan: 'drop' | 'unset' } } = {
  decks: { field: 'folderId', table: 'deckFolders', orphan: 'unset' },
  deckCards: { field: 'deckId', table: 'decks', orphan: 'drop' },
  deckBehaviors: { field: 'deckId', table: 'decks', orphan: 'drop' },
};

function rawRows(v: unknown, cap: number): Raw[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, cap).filter((r): r is Raw => !!r && typeof r === 'object');
}

/**
 * One table of a payload: each row cleaned, unique on the table's key, checked
 * against the table it points at, and folded into the row it duplicates.
 * `keysOf` answers which keys of another table survived.
 */
function sanitizeTable(tbl: TransferTable, raw: unknown, ctx: CleanCtx, keysOf: (tbl: TransferTable) => ReadonlySet<string>): Raw[] {
  const def = USER_TABLES[tbl];
  const pointsAt = POINTS_AT[tbl];
  const targets = pointsAt && keysOf(pointsAt.table);
  const same = SAME_THING[tbl] as { key(row: Raw): string; fold(into: Raw, row: Raw): void } | undefined;

  const out: Raw[] = [];
  const keys = new Set<string>();
  const byIdentity = new Map<string, Raw>();
  for (const r of rawRows(raw, def.maxRows)) {
    const row = sanitizeRow(tbl, r, ctx) as Raw | null;
    if (!row) continue;
    const key = row[def.key] as string;
    if (keys.has(key)) continue;
    if (pointsAt && targets) {
      const target = row[pointsAt.field];
      const dangling = typeof target === 'string' && !targets.has(target);
      if (dangling && pointsAt.orphan === 'drop') continue;
      if (dangling) delete row[pointsAt.field];
    }
    keys.add(key);
    if (same) {
      const identity = same.key(row);
      const existing = byIdentity.get(identity);
      if (existing) {
        same.fold(existing, row);
        continue;
      }
      byIdentity.set(identity, row);
    }
    out.push(row);
  }
  return out;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Legacy row-per-day senders only. */
const MAX_PRICE_SNAPSHOTS = 500_000;

/**
 * Senders from before the compact history ship row-per-day priceSnapshots; fold
 * them into histories so upgrading through a transfer loses nothing.
 */
function historiesFromSnapshots(raw: unknown): PriceHistory[] {
  const byCard = new Map<string, { day: string; eur: number | null; usd: number | null }[]>();
  for (const r of rawRows(raw, MAX_PRICE_SNAPSHOTS)) {
    const scryfallId = clampStr(r.scryfallId, SYNC_MAX_ROW_ID);
    const day = typeof r.day === 'string' && DAY_RE.test(r.day) ? r.day : null;
    if (!scryfallId || !day) continue;
    const snap = {
      day,
      eur: toCents(typeof r.eur === 'number' ? r.eur : null),
      usd: toCents(typeof r.usd === 'number' ? r.usd : null),
    };
    const arr = byCard.get(scryfallId);
    if (arr) arr.push(snap);
    else byCard.set(scryfallId, [snap]);
  }
  const out: PriceHistory[] = [];
  byCard.forEach((list, scryfallId) => {
    if (out.length >= USER_TABLES.priceHistories.maxRows) return;
    list.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const first = list[0]!;
    const h: PriceHistory = { scryfallId, startDay: first.day, eur: [first.eur], usd: [first.usd] };
    for (let i = 1; i < list.length; i++) recordDay(h, list[i]!.day, list[i]!.eur, list[i]!.usd);
    out.push(h);
  });
  return out;
}

/**
 * Validate a received payload. Returns null only if the envelope itself is not
 * a payload; individually bad rows are dropped, duplicates merged. Behaviors go
 * through cleanBehavior (sanitizeCardBehavior; see CleanCtx for why it is
 * passed in).
 */
export function sanitizeTransferPayload(raw: unknown, cleanBehavior: NonNullable<CleanCtx['cleanBehavior']>): TransferPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Raw;
  if (p.version !== PAYLOAD_VERSION) return null;

  const ctx: CleanCtx = { cleanBehavior };
  // A table is sanitized the first time anything asks for it, so the one a row
  // points at is always done before the rows that point.
  const done = new Map<TransferTable, { rows: Raw[]; keys: ReadonlySet<string> }>();
  const table = (tbl: TransferTable): { rows: Raw[]; keys: ReadonlySet<string> } => {
    let t = done.get(tbl);
    if (!t) {
      const rows = sanitizeTable(tbl, p[tbl], ctx, (other) => table(other).keys);
      t = { rows, keys: new Set(rows.map((row) => row[USER_TABLES[tbl].key] as string)) };
      done.set(tbl, t);
    }
    return t;
  };
  const data = Object.fromEntries(TRANSFER_TABLES.map((tbl) => [tbl, table(tbl).rows])) as unknown as UserData;

  if (!data.priceHistories.length && Array.isArray(p.priceSnapshots)) {
    data.priceHistories = historiesFromSnapshots(p.priceSnapshots);
  }
  // Legacy senders also include a `watchlist` table; it is obsolete (the whole
  // collection is tracked automatically) and simply ignored.

  return { version: PAYLOAD_VERSION, ...data };
}
