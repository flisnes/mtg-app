import { expect, test } from 'vitest';
// The one assembly of a run's input (src/analysisInput.ts): which rules play,
// which tokens load, what a seven is kept on, which settings the games run
// under. The golden suite pins the bytes that come out of it; these say what
// each input is for, with decks small enough to check by eye.
//
//   npx vitest run sim/test/analysis-input.test.ts
import type { CardBehavior } from '../../shared/src/behavior.js';
import type { OracleCard } from '../../shared/src/card.js';
import type { OracleTagResolver } from '../../shared/src/querySyntax.js';
import { analysisTokenIds, assembleAnalysis, DEFAULT_KEEP, type AnalysisInput } from '../src/analysisInput.js';
import { NO_DEFAULTS, type ShippedDefaults } from '../src/defaults.js';
import { DEFAULT_KEEP_MAX, DEFAULT_KEEP_MIN, defaultSimOptions, SIM_MAX_TURN } from '../src/simConfig.js';
import type { DeckRow, SimDeck } from '../src/simDeck.js';

const card = (o: Partial<OracleCard> & { name: string }): OracleCard =>
  ({
    oracleId: `a:${o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    typeLine: 'Sorcery',
    cmc: 2,
    manaCost: '{1}{G}',
    oracleText: null,
    colorIdentity: ['G'],
    colors: ['G'],
    rarity: 'common',
    ...o,
  }) as OracleCard;
const n = (k: number) => ({ kind: 'fixed' as const, n: k });
const b = (...rules: CardBehavior['rules']): CardBehavior => ({ v: 1, rules });

const FOREST = card({ name: 'Forest', typeLine: 'Basic Land — Forest', cmc: 0, manaCost: '', produces: 'G', mana: [0, 1, 0] });
const PATHWAY = card({ name: 'Pathway', typeLine: 'Sorcery // Land', layout: 'modal_dfc', produces: 'G', mana: [0, 1, 0] });
const DIVINATION = card({ name: 'Divination' });
const HARMONIZE = card({ name: 'Harmonize' });
const OVERLORD = card({ name: 'Overlord', typeLine: 'Creature — Avatar', power: '6', toughness: '5' });
const BEAR = card({ name: 'Grizzly Bears', typeLine: 'Creature — Bear', power: '2', toughness: '2', tags: [7] });
const SIDE = card({ name: 'Sideboard Engine' });

const EVERYWHERE_ID = '77872673-2806-41ee-bc4c-57fbc488a40f';
const MOLOID_ID = '26457778-9e7e-4de8-b5a9-78990b1fca13';
const EVERYWHERE = card({ oracleId: EVERYWHERE_ID, name: 'Everywhere', typeLine: 'Token Land', cmc: 0, manaCost: null, produces: 'WUBRG', mana: [0, 1, 0] });
const MOLOID = card({ oracleId: MOLOID_ID, name: 'Moloid', typeLine: 'Token Creature — Minion', cmc: 0, manaCost: null, power: '1', toughness: '1' });

const draw = (k: number) => b({ on: 'play', steps: [{ op: 'draw', x: n(k) }] });
const makes = (tid: string, tn: string) => b({ on: 'etb', steps: [{ op: 'token', x: n(1), tk: 'card', tid, tn }] });

/** What ships, by name: a rule for two cards of the deck, one for a token, one for a card the deck does not hold. */
const SHIPPED: ShippedDefaults = {
  behaviors: new Map([
    ['Divination', draw(2)],
    ['Overlord', makes(EVERYWHERE_ID, 'Everywhere')],
    ['Moloid', b({ on: 'attack', steps: [{ op: 'mill', x: n(1) }] })],
    ['Not In The Deck', makes(MOLOID_ID, 'Moloid')],
  ]),
  idle: new Map(),
};

const rows: DeckRow[] = [
  { quantity: 36, board: 'main', oracle: FOREST },
  { quantity: 4, board: 'main', oracle: PATHWAY },
  { quantity: 10, board: 'main', oracle: DIVINATION },
  { quantity: 9, board: 'main', oracle: HARMONIZE },
  { quantity: 40, board: 'main', oracle: BEAR },
  { quantity: 1, board: 'commander', oracle: OVERLORD },
  { quantity: 3, board: 'side', oracle: SIDE },
];

const input = (over: Partial<AnalysisInput> = {}): AnalysisInput => ({ rows, defaults: SHIPPED, format: 'commander', onPlay: true, ...over });
const named = (deck: SimDeck, name: string) => deck.cards.find((c) => c.name === name);
const keeps = (deck: SimDeck) => deck.cards.filter((c) => c.keeps && !c.token).map((c) => c.name);

test('a shipped rule plays for a card nobody wrote one for, and is counted apart', () => {
  const { deck } = assembleAnalysis(input());
  expect(named(deck, 'Divination')!.behavior).not.toBeNull();
  expect(named(deck, 'Harmonize')!.behavior).toBeNull();
  expect(deck.coverage.defaults).toBe(10);
  expect(deck.coverage.authored).toBe(0);
  // And with nothing shipped the same deck is the card database's reading.
  const bare = assembleAnalysis(input({ defaults: NO_DEFAULTS })).deck;
  expect(named(bare, 'Divination')!.behavior).toBeNull();
  expect(bare.coverage.defaults).toBe(0);
});

test("the owner's rule wins over the shipped one", () => {
  const mine = new Map([[DIVINATION.oracleId, draw(3)]]);
  const { deck } = assembleAnalysis(input({ behaviors: mine }));
  expect(deck.coverage.authored).toBe(10);
  expect(deck.coverage.defaults).toBe(0);
  // Three cards, not the shipped two: the step the engine will run.
  expect(JSON.stringify(named(deck, 'Divination')!.behavior)).toContain('"n":3');
  expect(JSON.stringify(named(assembleAnalysis(input()).deck, 'Divination')!.behavior)).toContain('"n":2');
});

test('the tokens to load are the ones the rules that play name, shipped rules included', () => {
  expect(analysisTokenIds(input())).toEqual([EVERYWHERE_ID]);
  // A shipped rule for a card the deck does not hold asks for nothing.
  expect(analysisTokenIds(input())).not.toContain(MOLOID_ID);
  // An owner's rule naming a token joins the list; one replacing the Overlord's drops its token.
  expect(analysisTokenIds(input({ behaviors: new Map([[BEAR.oracleId, makes(MOLOID_ID, 'Moloid')]]) }))).toEqual([MOLOID_ID, EVERYWHERE_ID].sort());
  expect(analysisTokenIds(input({ behaviors: new Map([[OVERLORD.oracleId, draw(1)]]) }))).toEqual([]);
  expect(analysisTokenIds(input({ defaults: NO_DEFAULTS }))).toEqual([]);
});

test('a named token is built once its card is supplied, and makes nothing before', () => {
  const key = `card:${EVERYWHERE_ID}`;
  const before = assembleAnalysis(input()).deck;
  expect(before.tokens[key]).toBeUndefined();
  expect(named(before, 'Everywhere')).toBeUndefined();

  const after = assembleAnalysis(input({ tokenOracles: new Map([[EVERYWHERE_ID, EVERYWHERE]]) })).deck;
  const token = after.cards[after.tokens[key]!]!;
  expect(token.name).toBe('Everywhere');
  expect(token.token).toBe(true);
  // A token is never in the library, so the deck is the same ninety-nine.
  expect(after.library.length).toBe(before.library.length);
});

test('a token found by name gets the rule shipped for it', () => {
  const mine = new Map([[BEAR.oracleId, makes(MOLOID_ID, 'Moloid')]]);
  const tokenOracles = new Map([[MOLOID_ID, MOLOID]]);
  const { deck } = assembleAnalysis(input({ behaviors: mine, tokenOracles }));
  expect(deck.cards[deck.tokens[`card:${MOLOID_ID}`]!]!.behavior).not.toBeNull();
  // Not one of the library's cards, so it is in neither coverage count.
  expect(deck.coverage.authored).toBe(40);
  expect(deck.coverage.defaults).toBe(10);
  const bare = assembleAnalysis(input({ behaviors: mine, tokenOracles, defaults: NO_DEFAULTS })).deck;
  expect(bare.cards[bare.tokens[`card:${MOLOID_ID}`]!]!.behavior).toBeNull();
});

test('the keep rule puts its query in the deck and its bounds in the settings', () => {
  const unasked = assembleAnalysis(input());
  expect(keeps(unasked.deck)).toEqual(['Forest', 'Pathway']);
  expect([unasked.opts.keepMin, unasked.opts.keepMax]).toEqual([DEFAULT_KEEP_MIN, DEFAULT_KEEP_MAX]);

  // The page's default asks the same question out loud.
  const asked = assembleAnalysis(input({ keep: DEFAULT_KEEP }));
  expect(keeps(asked.deck)).toEqual(keeps(unasked.deck));
  expect([asked.opts.keepMin, asked.opts.keepMax]).toEqual([DEFAULT_KEEP_MIN, DEFAULT_KEEP_MAX]);

  const bears = assembleAnalysis(input({ keep: { query: 't:bear', min: 1, max: 7 } }));
  expect(keeps(bears.deck)).toEqual(['Grizzly Bears']);
  expect([bears.opts.keepMin, bears.opts.keepMax]).toEqual([1, 7]);
  // The bounds are the keep rule's to set, whatever the settings say.
  const both = assembleAnalysis(input({ keep: { query: 't:bear', min: 1, max: 7 }, settings: { keepMin: 3, keepMax: 4 } }));
  expect([both.opts.keepMin, both.opts.keepMax]).toEqual([1, 7]);
});

test("the settings go over the format's defaults", () => {
  expect(assembleAnalysis(input()).opts).toEqual(defaultSimOptions('commander', true));
  expect(assembleAnalysis(input({ format: undefined, onPlay: false })).opts).toEqual(defaultSimOptions(undefined, false));
  const { opts } = assembleAnalysis(input({ settings: { spend: 'curve', opponents: 0, games: 2000 } }));
  expect(opts).toEqual({ ...defaultSimOptions('commander', true), spend: 'curve', opponents: 0, games: 2000 });
});

test('a goal is cut to the turn the games stop at', () => {
  const goals = [{ id: 'late', turn: 12, terms: [{ kind: 'mana' as const, n: 8 }] }];
  const eight = assembleAnalysis(input({ goals }));
  expect(eight.opts.maxTurn).toBe(SIM_MAX_TURN);
  expect(eight.deck.goals[0]!.turn).toBe(SIM_MAX_TURN);
  const ten = assembleAnalysis(input({ goals, settings: { maxTurn: 10 } }));
  expect(ten.opts.maxTurn).toBe(10);
  expect(ten.deck.goals[0]!.turn).toBe(10);
});

test('otag: resolves against the vocabulary handed in, and is name text without one', () => {
  const tags: OracleTagResolver = (slug) => (slug === 'bear' ? new Set([7]) : null);
  const keep = { query: 'otag:bear', min: 1, max: 7 };
  expect(keeps(assembleAnalysis(input({ keep, tags })).deck)).toEqual(['Grizzly Bears']);
  expect(keeps(assembleAnalysis(input({ keep })).deck)).toEqual([]);
});

test('a slot outside the deck is not dealt, but its rule still counts toward the tokens to load', () => {
  const mine = new Map([[SIDE.oracleId, makes(MOLOID_ID, 'Moloid')]]);
  const { deck } = assembleAnalysis(input({ behaviors: mine }));
  expect(named(deck, 'Sideboard Engine')).toBeUndefined();
  expect(deck.library.length).toBe(99);
  // Asked for and harmless: nothing in the deck can make it.
  expect(analysisTokenIds(input({ behaviors: mine }))).toContain(MOLOID_ID);
});
