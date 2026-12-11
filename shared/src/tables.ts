import { USERNAME_RE } from './account.js';
import type { CardBehavior, DeckBehavior } from './behavior.js';
import { COLORS, type Color, type Finish } from './card.js';
import { CONDS, FINS, OFFER_LINE_LIMITS, clampQty, sanitizeTradeLines } from './sanitize.js';
import { clampStr } from './strings.js';
import { SYNC_MAX_ROW_ID } from './sync.js';
import {
  CONTAINER_KINDS,
  DECK_BOARDS,
  DECK_FORMATS,
  EVENT_SOURCES,
  MAX_DECK_DESCRIPTION_LENGTH,
  MAX_DECK_NAME_LENGTH,
  REMOVAL_REASONS,
  USER_EVENT_KINDS,
  normalizeCardTags,
  normalizeSpecialConditions,
  sanitizeContainerEmblem,
  type CollectionEntry,
  type Condition,
  type ContainerKind,
  type Deck,
  type DeckBoard,
  type DeckCard,
  type DeckFolder,
  type DeckFormat,
  type EventSource,
  type PriceHistory,
  type RemovalReason,
  type SealedItem,
  type SealedPriceHistory,
  type Trade,
  type UserEvent,
  type UserEventKind,
  type WishlistEntry,
} from './user.js';

// The user-data tables, described once. An entry says how a table is keyed,
// whether its rows sync through the account, whether a device transfer carries
// them, how big they may get, and how each field of a row is cleaned. Both
// ends read it: the client derives its sync list, its sanitizers, the transfer
// payload, the wipe, the seed and the "does this device hold data" count from
// it, and the server its table list and row caps.
//
// The names are the Dexie table names on the client and the `tbl` of a
// SyncChange on the wire.
//
// A field is known because it has a cleaner. Adding one to a row type fails
// the build right here until it gets one, and there is no second list to
// satisfy first: the old shape had a key list beside the sanitizers, and adding
// a key to the list without teaching the sanitizer turned "kept as unknown"
// into "dropped on every pull".

/** Every user-data table and the row it stores. */
export interface UserRows {
  collection: CollectionEntry;
  sealedItems: SealedItem;
  wishlist: WishlistEntry;
  decks: Deck;
  deckCards: DeckCard;
  deckFolders: DeckFolder;
  deckBehaviors: DeckBehavior;
  trades: Trade;
  priceHistories: PriceHistory;
  sealedPriceHistories: SealedPriceHistory;
  events: UserEvent;
}

export type UserTable = keyof UserRows;
export type RowOf<T extends UserTable> = UserRows[T];

// ---------------------------------------------------------------------------
// Cleaners
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;

/** Where a row came from, for the few cleaners that care. */
export interface CleanCtx {
  /**
   * The row is the user's own, coming back from their account. Unset, it is a
   * stranger's (a device transfer, a file) and gets no benefit of the doubt.
   */
  own?: boolean;
  /**
   * Validates a card behavior (sanitizeCardBehavior). Passed in, not imported:
   * it pulls the whole behavior vocabulary (40 kB) into whatever chunk imports
   * it, and this file is in the client's boot chunk for the sync path, which
   * never needs it. Without one a behavior is kept as written.
   */
  cleanBehavior?: (raw: unknown) => CardBehavior | null;
}

interface RowCtx extends CleanCtx {
  /** One clock reading per row, for stamps that have to be invented. */
  now: number;
}

/** A cleaner's answer when the row cannot be kept at all. */
const REJECT: unique symbol = Symbol('reject row');

/**
 * Cleans one field: given the raw value (and the raw row, for the rules that
 * span fields), returns what gets stored. `undefined` leaves the field off the
 * row, REJECT drops the row.
 */
interface Cleaner<V> {
  (value: unknown, raw: Raw, ctx: RowCtx): V | typeof REJECT;
  /**
   * Set on an enum that gains values over time: the values this build knows.
   * See sanitizeSyncedRow for what that buys.
   */
  open?: ReadonlySet<string>;
}

/** One cleaner per field of the row type, optional ones included. */
type Fields<Row> = { [K in keyof Row]-?: Cleaner<Row[K]> };

/** Most copies one row may count. */
export const MAX_ROW_QUANTITY = 9999;

const id = (v: unknown): string | null => clampStr(v, SYNC_MAX_ROW_ID);
const qty = (v: unknown, min = 1): number => clampQty(v, MAX_ROW_QUANTITY, min);

/** A stamp as stored, or `now` for one that is missing or nonsense. */
function at(v: unknown, now: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : now;
}

/** Stored price value: integer cents, bounded; anything unparseable is null. */
function cents(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(10_000_000, Math.max(0, Math.round(n))) : null;
}

const requiredId: Cleaner<string> = (v) => id(v) ?? REJECT;
const optionalId: Cleaner<string | undefined> = (v) => id(v) ?? undefined;
const quantity: Cleaner<number> = (v) => qty(v);
const stamp: Cleaner<number> = (v, _raw, ctx) => at(v, ctx.now);
const flag: Cleaner<true | undefined> = (v) => (v === true ? true : undefined);

/** A non-empty string, cut to `max`; anything else leaves the field off. */
const text =
  (max: number): Cleaner<string | undefined> =>
  (v) =>
    typeof v === 'string' && v ? v.slice(0, max) : undefined;

/** The same, with a fallback for a row that must say something. */
const textOr =
  (max: number, fallback: string): Cleaner<string> =>
  (v) =>
    typeof v === 'string' && v ? v.slice(0, max) : fallback;

/** A user-typed name: blank counts as missing. */
const nameOr =
  (max: number, fallback: string): Cleaner<string> =>
  (v) =>
    typeof v === 'string' && v.trim() ? v.slice(0, max) : fallback;

/** A value from a fixed list, else the fallback (or nothing). */
function oneOf<T extends string>(known: ReadonlySet<string>, fallback: T): Cleaner<T>;
function oneOf<T extends string>(known: ReadonlySet<string>): Cleaner<T | undefined>;
function oneOf<T extends string>(known: ReadonlySet<string>, fallback?: T): Cleaner<T | undefined> {
  return (v) => (known.has(v as string) ? (v as T) : fallback);
}

/** Mark a cleaner's enum as one that grows (see Cleaner.open). */
function open<V>(known: ReadonlySet<string>, clean: Cleaner<V>): Cleaner<V> {
  return Object.assign((v: unknown, raw: Raw, ctx: RowCtx) => clean(v, raw, ctx), { open: known });
}

/** oneOf, for an enum that grows. */
function openOneOf<T extends string>(known: ReadonlySet<string>, fallback: T): Cleaner<T>;
function openOneOf<T extends string>(known: ReadonlySet<string>): Cleaner<T | undefined>;
function openOneOf<T extends string>(known: ReadonlySet<string>, fallback?: T): Cleaner<T | undefined> {
  return open(known, oneOf<T>(known, fallback as T));
}

/**
 * A field the row type declares and a device transfer leaves behind on
 * purpose. Exported so the round-trip test can tell "not carried" from "lost".
 */
export const notCarried: Cleaner<undefined> = () => undefined;

const COLOR_SET: ReadonlySet<string> = new Set<string>(COLORS);
const FORMATS: ReadonlySet<string> = new Set<string>(DECK_FORMATS);
const BOARDS: ReadonlySet<string> = new Set<string>(DECK_BOARDS);
const CONTAINERS: ReadonlySet<string> = new Set<string>(CONTAINER_KINDS);
const KINDS: ReadonlySet<string> = new Set<string>(USER_EVENT_KINDS);
const REASONS: ReadonlySet<string> = new Set<string>(REMOVAL_REASONS);
const SOURCES: ReadonlySet<string> = new Set<string>(EVENT_SOURCES);

/** Long enough for any enum value we would ever mint; short enough that a
 *  variant can never smuggle a paragraph. */
const MAX_VARIANT_LENGTH = 40;

function isVariant(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_VARIANT_LENGTH;
}

function isPlainObject(v: unknown): v is Raw {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A missing or unknown kind is a deck: that is every row written before storage existed. */
const isDeck = (raw: Raw): boolean => !CONTAINERS.has(raw.kind as string) || raw.kind === 'deck';

/** An "any printing" basic pins no edition and asks nothing of your copies. */
const isAnyBasic = (raw: Raw): boolean => raw.anyBasic === true;

/** Only for a slot that names a printing: the flag wins if a sender sends both. */
const unlessAnyBasic =
  <V>(clean: Cleaner<V>): Cleaner<V | undefined> =>
  (v, raw, ctx) =>
    isAnyBasic(raw) ? undefined : clean(v, raw, ctx);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** About 11 years of daily readings per card. */
const MAX_HISTORY_DAYS = 4000;

const laneDays = (v: unknown): number => (Array.isArray(v) ? Math.min(v.length, MAX_HISTORY_DAYS) : 0);
/** How many days a history row covers: its longer lane, and both come out that long. */
const historyDays = (raw: Raw): number => Math.max(laneDays(raw.eur), laneDays(raw.usd));

const startDay: Cleaner<string> = (v) => (typeof v === 'string' && DAY_RE.test(v) ? v : REJECT);

/** A row with no reading at all is not worth keeping. */
const lane: Cleaner<(number | null)[]> = (v, raw) => {
  const days = historyDays(raw);
  if (!days) return REJECT;
  const vals = Array.isArray(v) ? v : [];
  return Array.from({ length: days }, (_, i) => cents(vals[i]));
};

/** Foil readings ride along where they exist, never longer than the nonfoil window. */
const foilLane: Cleaner<(number | null)[] | undefined> = (v, raw) =>
  Array.isArray(v) && v.length ? v.slice(0, historyDays(raw)).map((c) => cents(c)) : undefined;

// ---------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------

interface TableBase<Row> {
  /** The field a row is stored under, and unique on. */
  key: keyof Row & string;
  /** Carried by a device transfer. */
  transferred: boolean;
  /**
   * Most rows of this table a transfer may bring. Belt and braces: the chunk
   * limit already bounds a payload to about 30 MB, this keeps one table from
   * hogging it.
   */
  maxRows: number;
  fields: Fields<Row>;
}

/** A table whose rows sync through the account, one SyncChange per row. */
interface SyncedTable<Row> extends TableBase<Row> {
  synced: true;
  /** The sync protocol addresses a row by its id. */
  key: 'id' & keyof Row;
  /** The field holding the row's last-write-wins stamp. */
  stamp: keyof Row & string;
  /**
   * The server's cap on one row's JSON, in UTF-8 bytes. A budget per shape:
   * generous headroom over what the app can write (under 600 bytes for
   * everything except trades), tight enough that the row count bounds the
   * bytes. One cap for every table once let any row be 32 kB.
   */
  maxRowBytes: number;
}

/** A table that stays on the device (and in transfers): derived data. */
interface LocalTable<Row> extends TableBase<Row> {
  synced: false;
}

export const USER_TABLES = {
  collection: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 200_000,
    fields: {
      id: requiredId,
      oracleId: requiredId,
      scryfallId: requiredId,
      condition: openOneOf<Condition>(CONDS, 'NM'),
      finish: openOneOf<Finish>(FINS, 'nonfoil'),
      lang: textOr(10, 'en'),
      quantity,
      quantityForTrade: (v, raw) => Math.min(qty(v, 0), qty(raw.quantity)),
      // Altered, signed, misprint. Normalized, not defaulted: an ordinary copy
      // carries no field at all, and the fixed order keeps two devices that
      // ticked the same boxes on the same row.
      special: (v) => normalizeSpecialConditions(v),
      createdAt: stamp,
      updatedAt: stamp,
    },
  },

  // An unopened sealed product. Unlike a collection row it has no oracleId or
  // scryfallId to require (a booster box is not a card), so the hard
  // requirements are the row id and the product it was added from. Name and set
  // are denormalized copies kept so an item stays readable when the sealed
  // catalog is absent or has dropped the product; a sender that omits them gets
  // a placeholder, not a discarded row.
  sealedItems: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 20_000,
    fields: {
      id: requiredId,
      productId: requiredId,
      name: nameOr(200, 'Sealed product'),
      set: (v) => (typeof v === 'string' && v ? v.slice(0, 20).toLowerCase() : ''),
      setName: text(200),
      tcgplayerId: optionalId,
      quantity,
      createdAt: stamp,
      updatedAt: stamp,
    },
  },

  wishlist: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 20_000,
    fields: {
      id: requiredId,
      oracleId: requiredId,
      // null is "any printing".
      scryfallId: id,
      // The wanted condition, finish and language are optional: anything that
      // is not a known value stays off, which reads as "any". (A collection row
      // has to pick a concrete default instead.)
      condition: openOneOf<Condition>(CONDS),
      finish: openOneOf<Finish>(FINS),
      lang: text(10),
      quantity,
      createdAt: stamp,
      // Rows from before v0.11 have no updatedAt; createdAt is the best stamp they have.
      updatedAt: (v, raw, ctx) => at(v !== undefined ? v : raw.createdAt, ctx.now),
    },
  },

  decks: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    // Carries a user-typed name and description (MAX_DECK_NAME/DESCRIPTION_LENGTH).
    maxRowBytes: 16_000,
    transferred: true,
    maxRows: 2_000,
    fields: {
      id: requiredId,
      name: nameOr(MAX_DECK_NAME_LENGTH, 'Untitled deck'),
      // Closed on purpose: a container kind indexes CONTAINER_META on every
      // screen, and an unknown one would throw where an unknown format degrades.
      kind: oneOf<ContainerKind>(CONTAINERS, 'deck'),
      // Only decks carry a format. Inventing 'casual' for a binder would make
      // the row look like a deck to anything reading format.
      format: open(FORMATS, (v, raw) => (!isDeck(raw) ? undefined : FORMATS.has(v as string) ? (v as DeckFormat) : 'casual')),
      description: text(MAX_DECK_DESCRIPTION_LENGTH),
      // Folders are for decks; a stray folderId on a binder or box is dropped.
      folderId: (v, raw) => (isDeck(raw) ? (id(v) ?? undefined) : undefined),
      // Deck-only too. A bad stamp means "not archived": inventing one would
      // archive a live deck on the receiving device.
      archivedAt: (v, raw) => (isDeck(raw) && Number(v) > 0 ? Number(v) : undefined),
      // The list emblem (art crop, mana symbol or set symbol). Every kind wears one.
      emblem: (v) => sanitizeContainerEmblem(v),
      createdAt: stamp,
      updatedAt: stamp,
    },
  },

  deckCards: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 200_000,
    fields: {
      id: requiredId,
      deckId: requiredId,
      oracleId: requiredId,
      anyBasic: flag,
      scryfallId: unlessAnyBasic(optionalId),
      // What the slot asks of the copy filling it, optional like a wish's.
      condition: open(CONDS, unlessAnyBasic(oneOf<Condition>(CONDS))),
      finish: open(FINS, unlessAnyBasic(oneOf<Finish>(FINS))),
      lang: unlessAnyBasic(text(10)),
      // "The card is not in the deck right now" only means something on a slot
      // that names a copy.
      unfiled: unlessAnyBasic(flag),
      // Tags have nothing to do with the printing: a lands-box basic can still
      // be tagged "Mana base".
      tags: (v) => normalizeCardTags(v),
      // A commander's chosen color (Prismatic Piper and friends): a real color or nothing.
      chosenColor: oneOf<Color>(COLOR_SET),
      quantity,
      board: openOneOf<DeckBoard>(BOARDS, 'main'),
      updatedAt: stamp,
    },
  },

  deckFolders: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 500,
    fields: {
      id: requiredId,
      name: nameOr(MAX_DECK_NAME_LENGTH, 'Untitled folder'),
      createdAt: stamp,
      updatedAt: stamp,
    },
  },

  // An authored card behavior, per deck.
  deckBehaviors: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    // MAX_BEHAVIOR_RULES x MAX_BEHAVIOR_STEPS of the widest step shape is a
    // shade over 1 kB, so this is the usual generous headroom.
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 100_000,
    fields: {
      id: requiredId,
      deckId: requiredId,
      oracleId: requiredId,
      // With a sanitizer (a transfer) the behavior is validated strictly, all
      // the way down, and a row whose behavior does not survive is dropped
      // whole: an empty behavior is how "no behavior" is stored anyway (the row
      // is deleted), so keeping the row would only make a deck look authored.
      //
      // Without one (the sync path) it is stored as the other device wrote it,
      // grammar and all. Readers sanitize when they load it
      // (dataAccess.deckBehaviorMap), so a rule this build cannot read plays as
      // nothing here and as itself once the build catches up. Rebuilding it on
      // arrival is how five repair releases came to be (behaviorGrammarF
      // through behaviorGrammarDevotion, see REPAIRS in the client's engine).
      behavior: (v, _raw, ctx) => {
        if (ctx.cleanBehavior) return ctx.cleanBehavior(v) ?? REJECT;
        return isPlainObject(v) && Array.isArray(v.rules) ? (v as unknown as CardBehavior) : REJECT;
      },
      updatedAt: stamp,
    },
  },

  trades: {
    key: 'id',
    synced: true,
    // A completed trade never changes.
    stamp: 'completedAt',
    // The outlier: the relay allows 500 lines a side, so a big trade is about
    // 1000 self-contained lines at 200 bytes each. It once shared a 32 kB cap,
    // which silently refused any trade over about 160 lines.
    maxRowBytes: 256_000,
    transferred: true,
    maxRows: 10_000,
    fields: {
      id: requiredId,
      completedAt: stamp,
      partner: (v) => (typeof v === 'string' && USERNAME_RE.test(v) ? v : null),
      given: (v) => sanitizeTradeLines(v, OFFER_LINE_LIMITS),
      received: (v) => sanitizeTradeLines(v, OFFER_LINE_LIMITS),
    },
  },

  // Daily price readings per collection printing. Local, derived data: the
  // account does not hold it, a transfer brings it along so the charts survive
  // a move.
  priceHistories: {
    key: 'scryfallId',
    synced: false,
    transferred: true,
    maxRows: 100_000,
    fields: {
      scryfallId: requiredId,
      startDay,
      eur: lane,
      usd: lane,
      eurFoil: foilLane,
      usdFoil: foilLane,
      // The monthly deep history is the server's, and refetched.
      monthly: notCarried,
    },
  },

  // The same for the sealed shelf, keyed by product. A box has no foil lanes.
  sealedPriceHistories: {
    key: 'productId',
    synced: false,
    transferred: true,
    maxRows: 20_000,
    fields: {
      productId: requiredId,
      startDay,
      eur: lane,
      usd: lane,
      eurFoil: notCarried,
      usdFoil: notCarried,
      monthly: notCarried,
    },
  },

  events: {
    key: 'id',
    synced: true,
    stamp: 'updatedAt',
    maxRowBytes: 4_000,
    transferred: true,
    maxRows: 500_000,
    fields: {
      id: requiredId,
      ts: stamp,
      // Equals ts until the user edits the price or the reason.
      updatedAt: (v, raw, ctx) => at(v !== undefined ? v : raw.ts, ctx.now),
      // An event of no known kind is dropped, except on the user's own rows,
      // where it is a kind this build predates: kept, and shown as a plain
      // "Changed" line by describeEvent until the build that knows it arrives.
      kind: open(KINDS, (v, _raw, ctx) => (KINDS.has(v as string) || (ctx.own && isVariant(v)) ? (v as UserEventKind) : REJECT)),
      oracleId: requiredId,
      // null on "any printing" wish events.
      scryfallId: (v) => (v !== undefined ? id(v) : undefined),
      qty: (v) => (v !== undefined ? qty(v) : undefined),
      condition: openOneOf<Condition>(CONDS),
      finish: openOneOf<Finish>(FINS),
      lang: text(10),
      special: (v) => normalizeSpecialConditions(v),
      priceEurCents: (v) => (v !== undefined ? cents(v) : undefined),
      reason: openOneOf<RemovalReason>(REASONS),
      deckId: optionalId,
      deckName: text(200),
      // Closed, like a container's kind.
      deckKind: oneOf<ContainerKind>(CONTAINERS),
      board: openOneOf<DeckBoard>(BOARDS),
      tradeId: optionalId,
      // Provenance and batch grouping. Dropping these used to shatter an
      // import, a scan or a bulk deck add into one row per card once it came
      // back from the server, and lost its "Imported / Scanned" label along
      // with the ability to undo it as one entry.
      source: openOneOf<EventSource>(SOURCES),
      batchId: optionalId,
      batchLabel: text(200),
      reconcile: flag,
    },
  },
} satisfies { [T in UserTable]: SyncedTable<UserRows[T]> | LocalTable<UserRows[T]> };

// ---------------------------------------------------------------------------
// What the registry answers
// ---------------------------------------------------------------------------

/** The tables whose rows sync through the account. */
export type SyncTable = { [T in UserTable]: (typeof USER_TABLES)[T]['synced'] extends true ? T : never }[UserTable];

/** Every user-data table: what "delete all my data" empties. */
export const USER_TABLE_NAMES = Object.keys(USER_TABLES) as UserTable[];

export const SYNC_TABLES: readonly SyncTable[] = USER_TABLE_NAMES.filter((t): t is SyncTable => USER_TABLES[t].synced);

/** The tables a device transfer carries. */
export type TransferTable = { [T in UserTable]: (typeof USER_TABLES)[T]['transferred'] extends true ? T : never }[UserTable];

export const TRANSFER_TABLES: readonly TransferTable[] = USER_TABLE_NAMES.filter(
  (t): t is TransferTable => USER_TABLES[t].transferred,
);

const SYNC_TABLE_SET: ReadonlySet<unknown> = new Set(SYNC_TABLES);

/** Whether this build syncs a table of that name (a SyncChange's `tbl` is whatever the other end sent). */
export const isSyncTable = (name: unknown): name is SyncTable => SYNC_TABLE_SET.has(name);

/** Per-row JSON size cap by synced table (see SyncedTable.maxRowBytes). */
export const SYNC_MAX_ROW_BYTES = Object.fromEntries(SYNC_TABLES.map((t) => [t, USER_TABLES[t].maxRowBytes])) as Record<
  SyncTable,
  number
>;

/** A synced row's last-write-wins stamp; 0 for a row that has none. */
export function stampOf(tbl: SyncTable, row: object): number {
  const v = (row as Raw)[USER_TABLES[tbl].stamp];
  return typeof v === 'number' ? v : 0;
}

/** The registry as the generic code below reads it. */
const FIELDS = Object.fromEntries(
  USER_TABLE_NAMES.map((t) => [t, USER_TABLES[t].fields as Record<string, Cleaner<unknown>>]),
) as Record<UserTable, Record<string, Cleaner<unknown>>>;

const FIELD_LISTS = Object.fromEntries(USER_TABLE_NAMES.map((t) => [t, Object.entries(FIELDS[t])])) as Record<
  UserTable,
  [string, Cleaner<unknown>][]
>;

/**
 * Rebuild a row from the fields this build knows, each one cleaned: ids
 * required and bounded, enums enforced, quantities clamped. Returns null for a
 * row that cannot be kept. Anything not declared in the registry is dropped,
 * which is right for a stranger's row (a transfer peer is unauthenticated) and
 * wrong for the user's own: those go through sanitizeSyncedRow.
 *
 * Row by row only. What takes more than one row (duplicates, merges, a slot
 * whose deck did not survive) is the transfer's business.
 */
export function sanitizeRow<T extends UserTable>(tbl: T, raw: unknown, ctx: CleanCtx = {}): RowOf<T> | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Raw;
  const rowCtx: RowCtx = { ...ctx, now: Date.now() };
  const out: Raw = {};
  for (const [name, clean] of FIELD_LISTS[tbl]) {
    const v = clean(row[name], row, rowCtx);
    if (v === REJECT) return null;
    if (v !== undefined) out[name] = v;
  }
  return out as unknown as RowOf<T>;
}

// ---------------------------------------------------------------------------
// The sync receive path: the same cleaners, one crucial difference
// ---------------------------------------------------------------------------
//
// A transfer peer is a stranger, so rebuilding its rows from the fields we know
// is exactly right. An incoming *sync* row is the user's own data coming back
// from their own account, and rebuilding it is not validation but data loss:
// devices update whenever they next open the app, so an older build is always
// still out there pulling rows a newer one wrote. It rebuilds them without the
// field it has never heard of, advances its cursor past the only change that
// carried it, and cannot know what it dropped. That cost four releases
// (v0.75.1, v0.129.3, v0.134.7, v0.135.3), each one a full-account re-pull.
//
// So on the sync path a field this build doesn't know rides through untouched.
// The row is still corrected field by field everywhere we DO know better, and
// the server bounds the whole row (maxRowBytes), so an unknown field can be
// junk but never unbounded junk.

/** Keys that would rewrite the object's prototype rather than sit on it. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Copy over the keys `clean` never mentioned, one level down, where there is
 *  no field list to consult (a deck's emblem, which grew `color` in v0.133.2). */
function keepUnmentioned(raw: Raw, clean: Raw): Raw {
  let out: Raw | undefined;
  for (const k of Object.keys(raw)) {
    if (Object.hasOwn(clean, k) || UNSAFE_KEYS.has(k)) continue;
    (out ??= { ...clean })[k] = raw[k];
  }
  return out ?? clean;
}

const OWN: CleanCtx = { own: true };

/**
 * Sanitize one row that arrived from the user's own account. Three things ride
 * through here that sanitizeRow rebuilds:
 *
 * - A field this build has never heard of, i.e. one with no cleaner. Declared
 *   fields always take their cleaner's value, so every deliberate
 *   normalization still holds (a binder keeps losing a stray `format`).
 * - A value of an open enum this build has never seen. It is not junk but a
 *   variant this build predates (the Considering and Companion boards in
 *   v0.188.0, four formats in v0.187.0), and the readers fall back gracefully:
 *   a format with no rules checks nothing, a slot in a zone this build has no
 *   section for stays out of sight, a finish without a label shows its raw
 *   name. Before this every such value was coerced to a default, so an older
 *   device that edited the row pushed the default back and the account lost it
 *   for good.
 * - A card behavior whole, grammar and all (see deckBehaviors.behavior).
 *
 * Together they are what lets a device on an older build hold a newer device's
 * rows without losing anything, so a release that adds a field, a zone, a
 * format or a rule kind needs no repair that re-pulls the whole account.
 *
 * Two things this deliberately does not cover, both because "the cleaner
 * dropped this" and "the cleaner never knew this" look the same once a value is
 * gone:
 *
 * - Arrays. A new field on a *trade line* is still dropped: lines can be merged
 *   or discarded, so a positional merge would pair up the wrong ones. Trades
 *   never change once completed, so it has never cost anything.
 * - A new *variant* of a nested value, e.g. a fourth ContainerEmblem `type`. An
 *   older sanitizeContainerEmblem returns undefined for one it cannot parse,
 *   which is what it returns for junk. New fields are safe; a new variant of an
 *   existing shape still wants a thought.
 */
export function sanitizeSyncedRow<T extends SyncTable>(tbl: T, raw: unknown): RowOf<T> | null {
  const clean = sanitizeRow(tbl, raw, OWN);
  if (!clean || !isPlainObject(raw)) return clean;
  const fields = FIELDS[tbl];
  const cleanRec = clean as unknown as Raw;
  let out: Raw | undefined;
  for (const k of Object.keys(raw)) {
    if (UNSAFE_KEYS.has(k)) continue;
    const rawVal = raw[k];
    if (!Object.hasOwn(fields, k)) {
      (out ??= { ...cleanRec })[k] = rawVal;
      continue;
    }
    const known = fields[k]!.open;
    if (known && isVariant(rawVal) && !known.has(rawVal)) {
      (out ??= { ...cleanRec })[k] = rawVal;
      continue;
    }
    const cleanVal = cleanRec[k];
    if (isPlainObject(rawVal) && isPlainObject(cleanVal)) {
      const merged = keepUnmentioned(rawVal, cleanVal);
      if (merged !== cleanVal) (out ??= { ...cleanRec })[k] = merged;
    }
  }
  return (out ?? cleanRec) as unknown as RowOf<T>;
}
