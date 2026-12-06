import { expect, test } from 'vitest';
// The tag vocabulary is an input to everything in this package that parses a
// query: a card group, a keep rule, a criteria string. No module holds one, so
// the same deck built with and without a vocabulary answers differently and
// neither build can leak into the other.
//
//   npx vitest run sim/test/tags-input.test.ts
import type { OracleCard } from '../../shared/src/card.js';
import { NO_ORACLE_TAGS, type OracleTagResolver } from '../../shared/src/querySyntax.js';
import { resolveGroup, type GroupRow } from '../src/groups.js';
import type { SimGoal } from '../src/goals.js';
import { buildSimDeck, type DeckRow, type SimDeck } from '../src/simDeck.js';

const card = (o: Partial<OracleCard> & { name: string }): OracleCard =>
  ({
    oracleId: o.name,
    typeLine: 'Sorcery',
    cmc: 2,
    manaCost: '{1}{G}',
    oracleText: null,
    colorIdentity: ['G'],
    colors: ['G'],
    rarity: 'common',
    ...o,
  }) as OracleCard;

const RAMP = 7;
const DRAW = 9;
const FOREST = card({ name: 'Forest', typeLine: 'Basic Land — Forest', cmc: 0, manaCost: '', produces: 'G', mana: [0, 1, 0] });
const CULTIVATE = card({ name: 'Cultivate', tags: [RAMP] });
const HARMONIZE = card({ name: 'Harmonize', tags: [DRAW] });
const BEAR = card({ name: 'Grizzly Bears', typeLine: 'Creature — Bear', power: '2', toughness: '2' });
const CMDR = card({ name: 'Ramp Commander', typeLine: 'Legendary Creature — Elf', tags: [RAMP] });

const tags: OracleTagResolver = (slug) => (slug === 'ramp' ? new Set([RAMP]) : slug === 'draw' ? new Set([DRAW]) : null);

const rows: (GroupRow & DeckRow)[] = [
  { quantity: 36, board: 'main', oracle: FOREST },
  { quantity: 4, board: 'main', oracle: CULTIVATE },
  { quantity: 3, board: 'main', oracle: HARMONIZE },
  { quantity: 56, board: 'main', oracle: BEAR },
  { quantity: 1, board: 'commander', oracle: CMDR },
];

test('a card group counts by tag against the vocabulary it is given', () => {
  expect(resolveGroup(rows, 'otag:ramp', tags)).toEqual({ copies: 4, names: ['Cultivate'], inCommandZone: 1, unknown: 0 });
  expect(resolveGroup(rows, 'otag:ramp or otag:draw', tags).copies).toBe(7);
  expect(resolveGroup(rows, '-otag:ramp t:sorcery', tags).names).toEqual(['Harmonize']);
});

test('with no vocabulary the term is name text and matches nothing', () => {
  expect(resolveGroup(rows, 'otag:ramp', NO_ORACLE_TAGS)).toEqual({ copies: 0, names: [], inCommandZone: 0, unknown: 0 });
  // And asking again with one is not coloured by having asked without.
  expect(resolveGroup(rows, 'otag:ramp', tags).copies).toBe(4);
});

const keeps = (deck: SimDeck) => deck.cards.filter((c) => c.keeps).map((c) => c.name);
const matched = (deck: SimDeck, q: string) => {
  const f = deck.filters.find((x) => x.q === q)!;
  return deck.cards.filter((_c, i) => f.match[i] === 1).map((c) => c.name);
};

test('a keep query resolves otag: against the tags the deck is built with', () => {
  const deck = buildSimDeck(rows, undefined, 'otag:ramp', undefined, undefined, undefined, 8, tags);
  expect(keeps(deck)).toEqual(['Cultivate', 'Ramp Commander']);
  // The default is no vocabulary, which is what the rigs and the golden suite build on.
  expect(keeps(buildSimDeck(rows, undefined, 'otag:ramp'))).toEqual([]);
  expect(keeps(buildSimDeck(rows, undefined, 't:land'))).toEqual(['Forest']);
});

test('a criteria string resolves otag: the same way', () => {
  const goals: SimGoal[] = [{ id: 'g', turn: 4, terms: [{ kind: 'cast', n: 1, q: 'otag:draw' }] }];
  const withTags = buildSimDeck(rows, undefined, undefined, undefined, undefined, goals, 8, tags);
  expect(matched(withTags, 'otag:draw')).toEqual(['Harmonize']);
  const without = buildSimDeck(rows, undefined, undefined, undefined, undefined, goals, 8);
  expect(matched(without, 'otag:draw')).toEqual([]);
});
