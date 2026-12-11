import { CARD_BEHAVIOR_VERSION, sanitizeCardBehavior, type RowOf, type TradeLine, type UserTable } from '../src/index.js';

// Rows that between them set every field each user-data table declares, in the
// shape the app stores them. The round-trip tests (shared/test/tables.test.ts
// and client/test/userTables.test.ts) send these through sync and through a
// device transfer and expect them back unchanged, and they fail a field that
// has a cleaner and no sample here: a new field proves its round trip by
// getting a value below.
//
// The rows hang together (the slots and the behavior name deck d1, which sits
// in folder f1), because a transfer drops a row whose deck did not come along.

const line: TradeLine = {
  oracleId: 'o1',
  scryfallId: 's1',
  name: 'Goblin Guide',
  quantity: 2,
  condition: 'LP',
  finish: 'foil',
  lang: 'de',
};

export const SAMPLE_ROWS: { [T in UserTable]: RowOf<T>[] } = {
  collection: [
    {
      id: 'e1',
      oracleId: 'o1',
      scryfallId: 's1',
      condition: 'LP',
      finish: 'foil',
      lang: 'de',
      quantity: 4,
      quantityForTrade: 2,
      special: ['altered', 'signed'],
      createdAt: 1000,
      updatedAt: 2000,
    },
  ],
  sealedItems: [
    {
      id: 'i1',
      productId: 'p1',
      name: 'Bloomburrow Play Booster Box',
      set: 'blb',
      setName: 'Bloomburrow',
      tcgplayerId: '541234',
      quantity: 2,
      createdAt: 1100,
      updatedAt: 2100,
    },
  ],
  wishlist: [
    { id: 'w1', oracleId: 'o1', scryfallId: 's1', condition: 'NM', finish: 'etched', lang: 'ja', quantity: 3, createdAt: 1200, updatedAt: 2200 },
    { id: 'w2', oracleId: 'o2', scryfallId: null, quantity: 1, createdAt: 1300, updatedAt: 1300 },
  ],
  decks: [
    {
      id: 'd1',
      name: 'Goblins',
      kind: 'deck',
      format: 'commander',
      description: 'Mountains and bad ideas.',
      folderId: 'f1',
      archivedAt: 1700,
      emblem: { type: 'symbol', symbol: 'r', color: 'red' },
      createdAt: 1400,
      updatedAt: 2400,
    },
    { id: 'd2', name: 'Trade binder', kind: 'binder', emblem: { type: 'set', set: 'blb' }, createdAt: 1500, updatedAt: 2500 },
  ],
  deckCards: [
    {
      id: 'c1',
      deckId: 'd1',
      oracleId: 'o1',
      scryfallId: 's1',
      condition: 'NM',
      finish: 'foil',
      lang: 'en',
      unfiled: true,
      tags: ['Draw', 'Ramp'],
      chosenColor: 'R',
      quantity: 2,
      board: 'side',
      updatedAt: 2600,
    },
    { id: 'c2', deckId: 'd1', oracleId: 'o2', anyBasic: true, tags: ['Mana base'], quantity: 24, board: 'main', updatedAt: 2700 },
  ],
  deckFolders: [{ id: 'f1', name: 'Commander', createdAt: 1600, updatedAt: 2800 }],
  deckBehaviors: [
    {
      id: 'd1:o1',
      deckId: 'd1',
      oracleId: 'o1',
      behavior: sanitizeCardBehavior({
        v: CARD_BEHAVIOR_VERSION,
        rules: [{ on: 'etb', steps: [{ op: 'draw', x: { kind: 'fixed', n: 1 } }] }],
      })!,
      updatedAt: 2900,
    },
  ],
  trades: [{ id: 't1', completedAt: 3000, partner: 'some_user', given: [line], received: [{ ...line, oracleId: 'o2', name: 'Island', finish: 'nonfoil' }] }],
  priceHistories: [
    { scryfallId: 's1', startDay: '2026-01-01', eur: [100, null, 120], usd: [110, 115, null], eurFoil: [300, 310], usdFoil: [320] },
  ],
  sealedPriceHistories: [{ productId: 'p1', startDay: '2026-01-01', eur: [9000, 9100], usd: [9500, null] }],
  events: [
    {
      id: 'ev1',
      ts: 3100,
      updatedAt: 3200,
      kind: 'collection.remove',
      oracleId: 'o1',
      scryfallId: 's1',
      qty: 2,
      condition: 'NM',
      finish: 'foil',
      lang: 'en',
      special: ['signed'],
      priceEurCents: 150,
      reason: 'sold',
      deckId: 'd1',
      deckName: 'Goblins',
      deckKind: 'box',
      board: 'main',
      tradeId: 't1',
      source: 'import',
      batchId: 'b1',
      batchLabel: 'CSV import',
      reconcile: true,
    },
    { id: 'ev2', ts: 3300, updatedAt: 3300, kind: 'wish.add', oracleId: 'o2', scryfallId: null, priceEurCents: null },
  ],
};

/** A fresh copy, the way rows come off the wire. */
export const sampleRows = <T extends UserTable>(tbl: T): RowOf<T>[] => JSON.parse(JSON.stringify(SAMPLE_ROWS[tbl])) as RowOf<T>[];
