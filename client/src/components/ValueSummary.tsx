import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { countsTowardValue, type ContainerKind, type DeckBoard } from '@mtg/shared';
import { db } from '../db/schema.js';
import { containerKind } from '../deck/containers.js';
import { getOracleCardsByIds, getPrintingsByIds } from '../db/queries.js';
import { useContainers, useJoinedCollection, useJoinedWishes } from '../db/collectionSnapshot.js';
import { useOwnershipIndex } from '../db/useOwnership.js';
import { addToTotal, formatTotal, pricedForFinish, type PriceTotal } from './CardSorting.js';
import { getCachedSealedPrices } from '../sealed/store.js';
import { sealedPriceOf } from '../sealed/product.js';

type PriceSource = { priceEur: number | null; priceUsd: number | null } | undefined;

// Compact "total value" readout for page headers. It sits in the empty space
// beside a page's options menu, so it costs no extra vertical room.

export function HeaderValue({
  label = 'Value',
  value,
  note,
  onClick,
  title,
}: {
  label?: string;
  value: string | undefined;
  /** Second line under the amount, for context the amount leaves out. */
  note?: string;
  /** Makes the readout a button — e.g. the collection's value chart. */
  onClick?: () => void;
  /** Hover text; defaults to spelling the readout out. */
  title?: string;
}) {
  const hint = title ?? (value ? `${label}: ${value}${note ? ` (${note})` : ''}` : undefined);
  const body = (
    <>
      <span className="header-value-label">{label}</span>
      <span className="header-value-amount">{value ?? '…'}</span>
      {note && <span className="header-value-note">{note}</span>}
    </>
  );
  if (!onClick) {
    return (
      <div className="header-value" title={hint}>
        {body}
      </div>
    );
  }
  return (
    <button type="button" className="header-value header-value-button" title={hint} onClick={onClick}>
      {body}
    </button>
  );
}

/** Total value of the collection (or just the copies marked for trade).
 *  Summed off the shared joined rows, so the header and the list underneath it
 *  ride the same single card join instead of each running their own. */
export function useCollectionValue(onlyTrade = false): PriceTotal | undefined {
  const rows = useJoinedCollection();
  return useMemo(() => {
    if (!rows) return undefined;
    const total: PriceTotal = { eur: 0, usd: 0 };
    for (const r of rows) {
      const qty = onlyTrade ? r.entry.quantityForTrade : r.entry.quantity;
      if (qty > 0) addToTotal(total, qty, pricedForFinish(r.printing, r.entry.finish), r.oracle);
    }
    return total;
  }, [rows, onlyTrade]);
}

/** Total value of the whole wishlist, whatever the list is filtered to. An
 *  "any printing" wish is priced as the printing it displays as: pass the
 *  page's useDisplayPrintings map so that lookup runs once, not twice. */
export function useWishlistValue(shown: Map<string, PriceSource>): PriceTotal | undefined {
  const rows = useJoinedWishes();
  return useMemo(() => {
    if (!rows) return undefined;
    const total: PriceTotal = { eur: 0, usd: 0 };
    for (const r of rows) addToTotal(total, r.entry.quantity, r.printing ?? shown.get(r.entry.oracleId), r.oracle);
    return total;
  }, [rows, shown]);
}

/**
 * Value of the unopened sealed products on the shelf. A PriceTotal like every
 * other value in the app: TCGplayer quotes the USD side, Cardmarket the EUR
 * side, and formatTotal converts both into whatever the user displays in.
 *
 * `unpriced` counts boxes neither market quotes, so a total can admit what it
 * left out instead of quietly under-reporting.
 */
export function useSealedValue(): { total: PriceTotal; unpriced: number; boxes: number } | undefined {
  return useLiveQuery(async () => {
    const total: PriceTotal = { eur: 0, usd: 0 };
    const items = await db.sealedItems.toArray();
    if (items.length === 0) return { total, unpriced: 0, boxes: 0 };
    const prices = await getCachedSealedPrices();
    let unpriced = 0;
    let boxes = 0;
    for (const item of items) {
      boxes += item.quantity;
      const price = sealedPriceOf(prices, item.productId);
      if (!price) unpriced += item.quantity;
      else addToTotal(total, item.quantity, price);
    }
    return { total, unpriced, boxes };
  }, []);
}

// ---- Deck / binder / box value ----
// A container is worth two different numbers and only one of them is real money:
// what the copies you actually have are worth, and what the whole list would
// cost. Owned leads everywhere; the gap follows as context.

export interface ContainerValue {
  /** Value of the copies of these cards you hold in the collection. */
  owned: PriceTotal;
  /** Value of every slot, owned or not. */
  listed: PriceTotal;
}

/** One slot of a container, plus how many copies of that card the collection holds. */
interface ValueSlot {
  oracleId: string;
  quantity: number;
  /** The zone the slot sits in: tokens and Considering are worth nothing here. */
  board?: DeckBoard;
  /** Copies of this oracle card owned, across every printing. */
  owned: number;
  /** "Any printing" basic land — free, and no claim on the collection. */
  anyBasic?: boolean;
  printing?: PriceSource;
  oracle?: PriceSource;
}

function emptyValue(): ContainerValue {
  return { owned: { eur: 0, usd: 0 }, listed: { eur: 0, usd: 0 } };
}

function addValue(into: ContainerValue, from: ContainerValue): void {
  into.owned.eur += from.owned.eur;
  into.owned.usd += from.owned.usd;
  into.listed.eur += from.listed.eur;
  into.listed.usd += from.listed.usd;
}

/**
 * Split a container's slots into what you own and what the full list is worth.
 * Which slots count is decided here and nowhere else (countsTowardValue), so the
 * deck's header and its row on the list page cannot answer differently.
 */
export function containerValue(slots: ValueSlot[]): ContainerValue {
  const value = emptyValue();
  // Tokens and Considering are not the deck, and "any printing" basics are worth
  // nothing on either side of the ledger: you never bought them for this deck.
  const counted = slots.filter(countsTowardValue);
  // One copy in the collection covers one slot, so spend a pool per oracle card:
  // the same card in a mainboard and a sideboard isn't two copies you own.
  const pool = new Map<string, number>();
  for (const s of counted) if (!pool.has(s.oracleId)) pool.set(s.oracleId, s.owned);
  for (const s of counted) {
    addToTotal(value.listed, s.quantity, s.printing, s.oracle);
    const have = Math.min(pool.get(s.oracleId) ?? 0, s.quantity);
    if (have > 0) {
      pool.set(s.oracleId, (pool.get(s.oracleId) ?? 0) - have);
      addToTotal(value.owned, have, s.printing, s.oracle);
    }
  }
  return value;
}

/** What the copies you're missing would add on top of the owned value. */
export function missingValue({ owned, listed }: ContainerValue): PriceTotal {
  return { eur: Math.max(0, listed.eur - owned.eur), usd: Math.max(0, listed.usd - owned.usd) };
}

interface ContainersValue {
  /** Value per container, keyed by its row id. */
  byId: Map<string, ContainerValue>;
  /** Every container of the kind added up. */
  total: ContainerValue;
}

/** Value of every deck, binder or box of one kind — per row and in total. */
export function useContainersValue(kind: ContainerKind): ContainersValue | undefined {
  const { containers, slots: allSlots } = useContainers();
  const ownership = useOwnershipIndex();
  const picked = useMemo(() => {
    if (!containers || !allSlots) return undefined;
    const rows = containers.filter((d) => containerKind(d) === kind);
    const ids = new Set(rows.map((d) => d.id));
    return { rows, cards: allSlots.filter((c) => ids.has(c.deckId)) };
  }, [containers, allSlots, kind]);
  // Still a live query: the slots need the card + price join, and a card-DB or
  // price update should re-price them even though no slot moved.
  return useLiveQuery(async () => {
    if (!picked || !ownership) return undefined;
    const { rows, cards } = picked;
    const [oracleMap, printMap] = await Promise.all([
      getOracleCardsByIds(cards.map((c) => c.oracleId)),
      getPrintingsByIds(cards.map((c) => c.scryfallId).filter((s): s is string => !!s)),
    ]);
    const slots = new Map<string, ValueSlot[]>();
    for (const c of cards) {
      const list = slots.get(c.deckId) ?? [];
      list.push({
        oracleId: c.oracleId,
        quantity: c.quantity,
        board: c.board,
        owned: ownership.lookup(c.oracleId).qty,
        ...(c.anyBasic ? { anyBasic: true } : {}),
        // A slot asking for a foil is worth the foil price, not the nonfoil one.
        printing: c.scryfallId ? pricedForFinish(printMap.get(c.scryfallId), c.finish ?? 'nonfoil') : undefined,
        oracle: oracleMap.get(c.oracleId),
      });
      slots.set(c.deckId, list);
    }
    const byId = new Map<string, ContainerValue>();
    const total = emptyValue();
    for (const row of rows) {
      // Owned copies are pooled per container, so a card filed in two boxes (or
      // brewed into three decks) counts in each — same as the card counts do.
      const value = containerValue(slots.get(row.id) ?? []);
      byId.set(row.id, value);
      addValue(total, value);
    }
    return { byId, total };
  }, [picked, ownership]);
}

/** Format a live total for the header, or undefined while it loads. */
export function headerValue(total: PriceTotal | undefined): string | undefined {
  return total ? formatTotal(total) : undefined;
}

/** Format a total, or undefined when there is nothing worth showing (or no data yet). */
export function valueText(total: PriceTotal | undefined): string | undefined {
  if (!total || (total.eur <= 0 && total.usd <= 0)) return undefined;
  return formatTotal(total);
}
