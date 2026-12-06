import { isUncheckedFormat, type Color, type DeckFormat, type Finish, type Format, type OracleCard, type Priced, type Printing, type PrintingVariant, type Rarity } from '@mtg/shared';
import { db } from '../db/schema.js';
import { getPricesByIds, withPrices } from './prices.js';
import { installedCache } from './installed.js';
import { loadOracleTags } from './oracleTags.js';
import { mentionsOtag, NO_VOCABULARY } from './oracleTagVocabulary.js';
import { groupBy } from '../util/groupBy.js';
import { compareCollectorNumbers, priceValue, releaseFields, sortCards, type CardSortPrefs } from '../components/cardSort.js';
import {
  matchesQuery,
  normalizeName,
  parseSearchQuery,
  pinnedSets,
  toSearchableEntry,
  type PrintingSummary,
  type SearchableEntry,
} from '@mtg/shared';

// Card search (beta plan §2, §6). The oracle set (~37k) is small enough to hold
// in memory, which gives fast substring matching (a name-prefix index alone
// would miss "bolt" → "Lightning Bolt") and cheap in-memory filtering. If this
// ever gets slow, the plan's escape hatch is MiniSearch — not needed at 37k.
//
// Queries support Scryfall-style syntax (o:/t:/c:/id:/r:/mv:/f:/mana:/set:/is:/
// otag:, negation with `-`, `or` and parentheses) — see querySyntax.ts. Bare words
// still match names, so plain queries from the import and trade pickers behave
// as before.

export interface SearchFilters {
  color?: Color | '';
  type?: string;
  rarity?: Rarity | '';
  /** Only cards legal (or restricted) in this format; an unchecked format is a no-op. */
  legalIn?: DeckFormat;
  /** Only cards whose color identity fits within this set (Commander). */
  identity?: readonly Color[];
  /** Let these through the identity filter anyway (a second commander widens it). */
  identityExempt?: (card: OracleCard) => boolean;
  /** Only cards this predicate accepts — the "can partner with X" browse, which
   *  replaces the identity filter (the second commander is what widens it). */
  pairOnly?: (card: OracleCard) => boolean;
  /** Owned cards win ties within a best-match tier: "bolt" finds your Lightning
   *  Bolt before Bolt Hound. Ranking only, never membership. */
  preferOwned?: (oracleId: string) => boolean;
}

/**
 * Where a card first appeared. An OracleCard carries no date of its own — its
 * `defaultScryfallId` points at the *newest* printing — so the release sort
 * takes the earliest printing instead, which is the only release date a card
 * you don't own has. Falls out of the index build's existing pass over the
 * printings table, so it costs a string compare per printing and nothing else.
 */
export interface Debut {
  releasedAt: string;
  set: string;
  setName: string;
  collectorNumber: string;
}

/** One set the card DB knows about, for the `set:` completions. */
export interface SetInfo {
  /** Lowercased set code, as `set:` wants it. */
  code: string;
  name: string;
  /** ISO date of the earliest printing we hold from it. */
  releasedAt: string;
  /** How many printings the DB holds from it. */
  count: number;
}

interface PrintingAgg {
  sets: string[];
  finishes: Set<Finish>;
  hasPromo: boolean;
  variants: Set<PrintingVariant>;
  count: number;
}

/** Everything one pass over the two card tables yields. Built together, so its three parts always describe the same rows. */
export interface SearchIndex {
  /** Every oracle card, with match fields pre-normalised. */
  readonly entries: readonly SearchableEntry[];
  /** Every set the card DB holds a printing from, unordered. */
  readonly sets: readonly SetInfo[];
  /** Where each card first appeared, keyed by oracleId. */
  readonly debuts: ReadonlyMap<string, Debut>;
}

/** Read the oracle set and every printing into the in-memory index. */
async function buildIndex(): Promise<SearchIndex> {
  const [cards, printings] = await Promise.all([db.oracleCards.toArray(), db.printings.toArray()]);
  const byOracle = new Map<string, PrintingAgg>();
  const byDebut = new Map<string, Debut>();
  // The set list falls out of the same pass: the printings table is the only
  // place a set's full name lives, and re-reading 100k rows just to build the
  // `set:` completion list would be absurd when they're already in hand.
  const bySet = new Map<string, SetInfo>();
  for (const p of printings) {
    let agg = byOracle.get(p.oracleId);
    if (!agg) {
      agg = { sets: [], finishes: new Set(), hasPromo: false, variants: new Set(), count: 0 };
      byOracle.set(p.oracleId, agg);
    }
    agg.sets.push(p.set);
    for (const f of p.finishes) agg.finishes.add(f);
    if (p.promo) agg.hasPromo = true;
    for (const v of p.variants ?? []) agg.variants.add(v);
    agg.count++;

    // Same day, two printings: take the lower collector number, so a card that
    // debuted in a set with a showcase sibling sorts at the plain one's spot.
    const debut = byDebut.get(p.oracleId);
    if (
      !debut ||
      p.releasedAt < debut.releasedAt ||
      (p.releasedAt === debut.releasedAt && compareCollectorNumbers(p.collectorNumber, debut.collectorNumber) < 0)
    ) {
      byDebut.set(p.oracleId, {
        releasedAt: p.releasedAt,
        set: p.set,
        setName: p.setName,
        collectorNumber: p.collectorNumber,
      });
    }

    const code = p.set.toLowerCase();
    const known = bySet.get(code);
    if (!known) bySet.set(code, { code, name: p.setName, releasedAt: p.releasedAt, count: 1 });
    else {
      known.count++;
      if (p.releasedAt < known.releasedAt) known.releasedAt = p.releasedAt;
    }
  }
  const entries = cards.map((c) => {
    const agg = byOracle.get(c.oracleId);
    const summary: PrintingSummary | undefined = agg && {
      sets: agg.sets,
      finishes: agg.finishes,
      hasPromo: agg.hasPromo,
      variants: agg.variants,
      reprint: agg.count > 1,
    };
    return toSearchableEntry(c, summary);
  });
  return { entries, sets: [...bySet.values()], debuts: byDebut };
}

/**
 * The index, built on first use and again after a card-data update
 * (installed.ts). Searches that arrive during a build share it, and a build an
 * update overtook is thrown away, so nothing here outlives the rows it was
 * read from. The set list and the debuts ride along for free: Spoilers and the
 * `set:` completions read them here instead of scanning the printings table
 * a second time.
 */
export const searchIndex = installedCache('cards', buildIndex);

const nameLookup = installedCache('cards', async () =>
  buildNameIndex((await searchIndex.get()).entries.map((e) => e.card)),
);

/**
 * Rank for name collisions: real cards (0) beat tokens/emblems/art-series
 * "cards" (1). Many tokens share a name with the real card that makes them
 * (Bloomburrow Offspring, eternalize, etc.), and art-series cards share the
 * card's name too — without a set code to disambiguate, the real card wins.
 */
export function cardPriority(c: OracleCard): number {
  const t = c.typeLine.toLowerCase();
  if (t.startsWith('token') || t.includes('emblem') || t === 'card') return 1;
  return 0;
}

/**
 * Build a normalized-name → all-oracle-cards lookup. Full names come first
 * (ranked so real cards precede tokens/art); DFC/split front faces are appended
 * only for names no full card claimed. The import worker uses the full
 * candidate list to disambiguate by set code.
 */
export function buildNameMultiIndex(cards: OracleCard[]): Map<string, OracleCard[]> {
  const map = new Map<string, OracleCard[]>();
  const add = (key: string, c: OracleCard) => {
    const arr = map.get(key);
    if (arr) arr.push(c);
    else map.set(key, [c]);
  };
  // Pass 1: exact full names.
  const fullNameKeys = new Set<string>();
  for (const c of cards) {
    const n = normalizeName(c.name);
    fullNameKeys.add(n);
    add(n, c);
  }
  // Pass 2: DFC/split front faces only for names not claimed by a full card.
  for (const c of cards) {
    const slash = c.name.indexOf(' // ');
    if (slash !== -1) {
      const front = normalizeName(c.name.slice(0, slash));
      if (!fullNameKeys.has(front)) add(front, c);
    }
  }
  // Real cards ahead of tokens/art so the first candidate is the sensible default.
  for (const arr of map.values()) arr.sort((a, b) => cardPriority(a) - cardPriority(b));
  return map;
}

/**
 * Build a normalized-name → oracle-card lookup (also used by the import
 * worker): exact full names win over DFC/split front faces, and real cards win
 * over tokens/art when a name is shared.
 */
export function buildNameIndex(cards: OracleCard[]): Map<string, OracleCard> {
  const map = new Map<string, OracleCard>();
  for (const [key, arr] of buildNameMultiIndex(cards)) map.set(key, arr[0]!);
  return map;
}

/** Resolve a card name to its oracle card (exact, diacritic-insensitive; also matches DFC front faces and single-slash "Front / Back" spellings). */
export async function resolveOracleByName(name: string): Promise<OracleCard | undefined> {
  const names = await nameLookup.get();
  // Try the full name, then just the front face for "Front / Back" or "Front // Back".
  for (const candidate of [name, name.split(/\s*\/\/?\s*/)[0]!]) {
    const hit = names.get(normalizeName(candidate));
    if (hit) return hit;
  }
  return undefined;
}

interface SearchResult {
  cards: Priced<OracleCard>[];
  /**
   * Index-aligned with `cards`: the printing that row stands for. Only present
   * when the query pinned a set (see `expandPrintings`); otherwise the caller's
   * own printing preference decides what each card displays as.
   */
  printings?: (Priced<Printing> | undefined)[];
  /**
   * Index-aligned with `cards`: where that row's cardboard came out. Only
   * present when the results are sorted by release date, because that's the
   * only time the list has to show what it ordered on. A pinned row reports its
   * own printing; every other row reports the card's debut.
   */
  releases?: (ReleaseInfo | undefined)[];
  total: number;
}

/** The release facts a result row can show: the year, and what to call it. */
export interface ReleaseInfo {
  releasedAt: string;
  setName: string;
}

/**
 * Printings of the pinned sets, grouped by oracle card and in collector-number
 * order — so `forest set:blb` lists the set's Forests the way the set numbers
 * them, not the way a UUID sorts.
 */
async function printingsForSets(codes: string[]): Promise<Map<string, Printing[]>> {
  // Codes come out of the parser lowercased; the table stores Scryfall's own
  // casing, which is lowercase today but isn't ours to promise.
  const rows = await db.printings.where('set').anyOfIgnoreCase(codes).toArray();
  // A printing with no art is a row the user can't tell from any other.
  const out = groupBy(
    rows.filter((p) => p.imageSmall || p.imageNormal),
    (p) => p.oracleId,
  );
  for (const list of out.values()) list.sort(byCollectorNumber);
  return out;
}

/** Printing order within a set, with the id as the last resort for a dead heat. */
function byCollectorNumber(a: Printing, b: Printing): number {
  return (
    compareCollectorNumbers(a.collectorNumber, b.collectorNumber) || (a.scryfallId < b.scryfallId ? -1 : 1)
  );
}

/** How well a normalized name matches one name phrase (see searchCards). Names
 *  normalize to words split by single spaces, so a space or either end is a
 *  word boundary. */
export function phraseScore(name: string, phrase: string): number {
  if (name === phrase) return 6;
  let best = 1;
  for (let idx = name.indexOf(phrase); idx !== -1 && best < 5; idx = name.indexOf(phrase, idx + 1)) {
    const starts = idx === 0 || name[idx - 1] === ' ';
    const end = idx + phrase.length;
    const ends = end === name.length || name[end] === ' ';
    best = Math.max(best, starts && ends ? 5 : idx === 0 ? 4 : starts ? 3 : 2);
  }
  return best;
}

/**
 * How the results are ordered. 'relevance' is the default and the only key the
 * card database can rank by on its own; the rest are the ordinary card sorts.
 * The sort runs over the whole match set before the page is sliced off, so
 * "cheapest first" means cheapest of everything that matched, not of page one.
 */
export type SearchSort = Pick<CardSortPrefs, 'key' | 'dir'>;

const DEFAULT_SORT: SearchSort = { key: 'relevance', dir: 'desc' };

export async function searchCards(
  query: string,
  filters: SearchFilters = {},
  limit = 60,
  sort: SearchSort = DEFAULT_SORT,
  /**
   * Let a `set:` term take over the result rows: one row per printing in that
   * set instead of one per card, showing the set's own printing rather than the
   * user's preferred one. Opt-in, because a picker that keys its rows by oracle
   * card can't hold two rows for the same card.
   */
  expandPrintings = false,
): Promise<SearchResult> {
  // `otag:` resolves its slug at parse time, against the vocabulary loaded
  // here. Settles instantly once loaded, and is skipped for the many searches
  // that never mention a tag.
  const [index, tags] = await Promise.all([searchIndex.get(), mentionsOtag(query) ? loadOracleTags() : NO_VOCABULARY]);
  const parsed = parseSearchQuery(query.trim(), tags.resolve);
  const pins = expandPrintings ? pinnedSets(parsed) : null;
  const pinned = pins ? await printingsForSets(pins) : null;
  const legalIn = filters.legalIn && !isUncheckedFormat(filters.legalIn) ? (filters.legalIn as Format) : undefined;

  const matches: Array<{ card: OracleCard; score: number; printing?: Printing }> = [];
  for (const entry of index.entries) {
    if (filters.color && !entry.card.colors.includes(filters.color)) continue;
    if (filters.rarity && entry.card.rarity !== filters.rarity) continue;
    if (filters.type && !entry.lowerType.includes(filters.type.toLowerCase())) continue;
    if (legalIn && entry.card.legalities) {
      // Cards imported before legality data existed pass (no data ≠ illegal).
      const status = entry.card.legalities[legalIn];
      if (status !== 'legal' && status !== 'restricted') continue;
    }
    if (
      filters.identity &&
      !entry.card.colorIdentity.every((c) => filters.identity!.includes(c)) &&
      !filters.identityExempt?.(entry.card)
    )
      continue;
    if (filters.pairOnly && !filters.pairOnly(entry.card)) continue;
    if (!matchesQuery(entry, parsed)) continue;

    // Rank: exact > whole word > prefix > word-start > substring > scattered
    // words. A whole word anywhere beats a bare prefix, so "bolt" ranks
    // Lightning Bolt with Bolt Hound, ahead of Boltwave. Terms other than name
    // text don't affect ranking, only membership; an OR query ranks by its
    // best-matching branch. Owning the card is worth half a tier: a tiebreak.
    let score = 0;
    for (const phrase of parsed.namePhrases) score = Math.max(score, phraseScore(entry.normName, phrase));
    if (score && filters.preferOwned?.(entry.card.oracleId)) score += 0.5;
    // Pinned to a set: the card's printings *in that set* are the rows. A card
    // that matched but has nothing showable there still gets its one plain row.
    const prints = pinned?.get(entry.card.oracleId);
    if (prints?.length) for (const printing of prints) matches.push({ card: entry.card, score, printing });
    else matches.push({ card: entry.card, score });
  }

  const ordered = await orderMatches(matches, sort, index.debuts);
  const page = ordered.slice(0, limit);

  // Prices are joined only for the returned page, not the whole match set. A
  // pinned printing carries its own price — a Secret Lair Forest is not a
  // Foundations one.
  let printings: (Priced<Printing> | undefined)[] | undefined;
  if (pinned) {
    const priced = await withPrices(
      page.map((m) => m.printing).filter((p): p is Printing => !!p),
      (p) => p.scryfallId,
    );
    const byId = new Map(priced.map((p) => [p.scryfallId, p]));
    printings = page.map((m) => (m.printing ? byId.get(m.printing.scryfallId) : undefined));
  }

  // Page-sized map lookups, and only for the sort that shows them.
  const releases =
    sort.key === 'released'
      ? page.map((m): ReleaseInfo | undefined => m.printing ?? index.debuts.get(m.card.oracleId))
      : undefined;

  return {
    cards: await withPrices(page.map((m) => m.card), (c) => c.defaultScryfallId),
    ...(printings ? { printings } : {}),
    ...(releases ? { releases } : {}),
    total: matches.length,
  };
}

/**
 * Order the whole match set. Best-match is its own comparator (relevance isn't
 * a field on a card), everything else goes through the shared card sort so
 * search orders results exactly the way the collection orders entries.
 *
 * Sorting by price needs a price for every match, not just the page — but
 * prices live in 16 already-cached shard blobs, so that's a map lookup per
 * card rather than a second trip to IndexedDB.
 */
async function orderMatches<T extends { card: OracleCard; score: number; printing?: Printing }>(
  matches: T[],
  sort: SearchSort,
  debuts: ReadonlyMap<string, Debut>,
): Promise<T[]> {
  // A card that expanded into several printings keeps them together and in
  // collector order, whatever the outer sort is.
  const tie = (a: T, b: T) =>
    a.card.name.localeCompare(b.card.name) ||
    (a.printing && b.printing ? byCollectorNumber(a.printing, b.printing) : 0);
  if (sort.key === 'relevance' || sort.key === 'change' || sort.key === 'changePct' || sort.key === 'added' || sort.key === 'updated') {
    // The four owned-list keys have no meaning for a card that isn't yours;
    // a stored preference that leaks in falls back to best-match.
    const mul = sort.key === 'relevance' && sort.dir === 'asc' ? -1 : 1;
    return [...matches].sort((a, b) => (b.score - a.score) * mul || tie(a, b));
  }
  const idOf = (m: T) => m.printing?.scryfallId ?? m.card.defaultScryfallId;
  const prices = sort.key === 'price' ? await getPricesByIds(matches.map(idOf)) : null;
  // A row a `set:` term pinned to one printing sorts by that printing — it is
  // the card the row is showing. Everything else sorts by the card's debut,
  // which the index build (already run to produce these matches) left behind.
  const byDebut = sort.key === 'released' ? debuts : null;
  return sortCards(
    matches,
    (m) => {
      const p = prices?.get(idOf(m));
      return {
        name: m.card.name,
        cmc: m.card.cmc,
        price: p ? priceValue({ priceEur: p.eur, priceUsd: p.usd }) : null,
        ...(byDebut ? releaseFields(m.printing ?? byDebut.get(m.card.oracleId)) : {}),
      };
    },
    sort,
  );
}
