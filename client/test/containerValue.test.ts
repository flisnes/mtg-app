import { describe, expect, it } from 'vitest';
import {
  countsAsNeeded,
  countsTowardDeck,
  countsTowardValue,
  DECK_BOARDS,
  type DeckBoard,
  type DeckCard,
  type PriceHistory,
  type UserEvent,
} from '@mtg/shared';
import { containerValue } from '../src/components/ValueSummary.js';
import { buildCollectionValueSeries, containerValueInputs } from '../src/price/collectionValue.js';
import { deckWishlistCandidates } from '../src/db/queries.js';

// "Which slots count" used to be spelled out at each site, and two of them had
// drifted: a deck's header dropped its Considering pile while the value chart
// (and the deck's row on the list page) kept it. The predicates live in one
// place now; these pin the header and the chart to the same answer.

/** Three days of readings ending on today's price, in cents. */
const history = (scryfallId: string, cents: number): PriceHistory => ({
  scryfallId,
  startDay: '2026-10-01',
  eur: [cents, cents, cents],
  usd: [null, null, null],
});

const at = (day: 1 | 2 | 3) => Date.parse(`2026-10-0${day}T12:00:00Z`);

interface Fixture {
  id: string;
  board: DeckBoard;
  quantity: number;
  /** Price per copy, in euros. Absent for a lands-box basic. */
  eur?: number;
  anyBasic?: boolean;
}

// One of everything a deck can hold. The expensive card sits in Considering,
// which is exactly the deck the two totals used to disagree on.
const DECK: Fixture[] = [
  { id: 'bolt', board: 'main', quantity: 2, eur: 1 },
  { id: 'negate', board: 'side', quantity: 1, eur: 0.5 },
  { id: 'legend', board: 'commander', quantity: 1, eur: 3 },
  { id: 'lurrus', board: 'companion', quantity: 1, eur: 2 },
  { id: 'mox', board: 'maybe', quantity: 1, eur: 500 },
  { id: 'goblin', board: 'token', quantity: 3, eur: 0.25 },
  { id: 'island', board: 'main', quantity: 10, anyBasic: true },
];
/** Bolt x2, Negate, the commander and the companion. */
const COUNTED_WORTH = 2 * 1 + 0.5 + 3 + 2;

const slots = (deck: Fixture[]): DeckCard[] =>
  deck.map((f) => ({
    id: `slot-${f.id}`,
    deckId: 'd',
    oracleId: f.id,
    ...(f.anyBasic ? { anyBasic: true } : { scryfallId: `${f.id}-p` }),
    quantity: f.quantity,
    board: f.board,
    updatedAt: 0,
  }));

/** The header's number: every copy owned, priced as the slot's printing. */
function headerWorth(deck: Fixture[]): number {
  const value = containerValue(
    slots(deck).map((s, i) => ({
      ...s,
      owned: s.quantity,
      printing: deck[i]!.eur != null ? { priceEur: deck[i]!.eur!, priceUsd: null } : undefined,
    })),
  );
  return value.owned.eur;
}

/** The chart's last point for the same deck and filing log. */
function chartWorth(deck: Fixture[], log: UserEvent[]): number[] {
  const { entries, events } = containerValueInputs(slots(deck), log);
  const histories = deck.filter((f) => f.eur != null).map((f) => history(`${f.id}-p`, Math.round(f.eur! * 100)));
  const series = buildCollectionValueSeries(entries, events, histories, new Map(), {
    addKind: 'deck.add',
    removeKind: 'deck.remove',
  })!;
  return series.pts.map((p) => Math.round(p.total * 100) / 100);
}

let seq = 0;
const move = (kind: 'deck.add' | 'deck.remove', f: Fixture, day: 1 | 2 | 3, board = f.board): UserEvent => ({
  id: `e${++seq}`,
  ts: at(day),
  updatedAt: 0,
  kind,
  oracleId: f.id,
  ...(f.anyBasic ? {} : { scryfallId: `${f.id}-p` }),
  qty: f.quantity,
  deckId: 'd',
  board,
});

describe('which slots count', () => {
  it('has one answer per question, by zone', () => {
    expect(DECK_BOARDS.filter(countsTowardDeck)).toEqual(['main', 'commander']);
    expect(DECK_BOARDS.filter(countsAsNeeded)).toEqual(['main', 'side', 'commander', 'companion']);
    expect(DECK_BOARDS.filter((board) => countsTowardValue({ board }))).toEqual(['main', 'side', 'commander', 'companion']);
    // A lands-box basic is needed (and always had) but is worth nothing.
    expect(countsTowardValue({ board: 'main', anyBasic: true })).toBe(false);
    // A slot or event written before zones existed was the mainboard.
    expect(countsAsNeeded(undefined)).toBe(true);
  });

  it('the header leaves out tokens, Considering and lands-box basics', () => {
    expect(headerWorth(DECK)).toBe(COUNTED_WORTH);
  });

  it('the chart ends on the header value for a deck with Considering cards', () => {
    // Everything filed on day 2, the Considering pile and the tokens included.
    const log = DECK.map((f) => move('deck.add', f, 2));
    const pts = chartWorth(DECK, log);
    expect(pts[pts.length - 1]).toBe(headerWorth(DECK));
    expect(pts).toEqual([0, COUNTED_WORTH, COUNTED_WORTH]);
  });

  it('agrees with no filing log at all, where the stock is today’s slots', () => {
    const pts = chartWorth(DECK, []);
    expect(pts).toEqual([COUNTED_WORTH, COUNTED_WORTH, COUNTED_WORTH]);
  });

  it('a card promoted out of Considering joins the line the day it moved', () => {
    const mox = DECK.find((f) => f.id === 'mox')!;
    const promoted = DECK.map((f) => (f === mox ? { ...f, board: 'main' as const } : f));
    const log = [
      ...DECK.filter((f) => f !== mox).map((f) => move('deck.add', f, 1)),
      move('deck.add', mox, 1, 'maybe'),
      // A board move is logged as a leave and an arrival.
      move('deck.remove', mox, 3, 'maybe'),
      move('deck.add', mox, 3, 'main'),
    ];
    expect(chartWorth(promoted, log)).toEqual([COUNTED_WORTH, COUNTED_WORTH, COUNTED_WORTH + 500]);
    expect(headerWorth(promoted)).toBe(COUNTED_WORTH + 500);
  });

  it('a card demoted to Considering leaves the line the day it moved', () => {
    const bolt = DECK.find((f) => f.id === 'bolt')!;
    const demoted = DECK.map((f) => (f === bolt ? { ...f, board: 'maybe' as const } : f));
    const log = [move('deck.remove', bolt, 3, 'main'), move('deck.add', bolt, 3, 'maybe')];
    expect(chartWorth(demoted, log)).toEqual([COUNTED_WORTH, COUNTED_WORTH, COUNTED_WORTH - 2]);
    expect(headerWorth(demoted)).toBe(COUNTED_WORTH - 2);
  });

  it('the shopping list asks for the same zones the owned count does', () => {
    const missing = deckWishlistCandidates(
      slots(DECK).map((s) => ({ ...s, oracle: { name: s.oracleId } })),
      { lookup: () => ({ qty: 0, wished: 0 }) } as unknown as Parameters<typeof deckWishlistCandidates>[1],
    );
    expect(missing.map((m) => m.oracleId).sort()).toEqual(['bolt', 'legend', 'lurrus', 'negate']);
  });
});
