import { describe, expect, it } from 'vitest';
import { MANA_TAPPED, type OracleCard } from '../src/card.js';
import {
  compileCardQuery,
  matchesQuery,
  NO_ORACLE_TAGS,
  normalize,
  normalizeName,
  parseSearchQuery,
  pinnedSets,
  rowPrintingSummary,
  toSearchableEntry,
  type OracleTagResolver,
  type PrintingSummary,
} from '../src/querySyntax.js';

// The search grammar, pinned by table: a query on the left, the cards of a
// small pool it must return on the right. The pool is real cards with only the
// fields a term reads, so a row reads the way the search bar would answer it.
//
// Several rows are bugs the changelog records as fixed (`pow>=3` searching card
// names, a green werewolf counted as multicolor, "lions" missing Lion's Eye
// Diamond). They are marked where they sit.

const card = (name: string, over: Partial<OracleCard> = {}): OracleCard => ({
  oracleId: name,
  name,
  manaCost: null,
  cmc: 0,
  typeLine: '',
  oracleText: null,
  colors: [],
  colorIdentity: [],
  rarity: 'common',
  imageSmall: null,
  imageNormal: null,
  defaultScryfallId: name,
  ...over,
});

// The tag dictionary indices the pool's cards carry, and the two subtrees a
// query can ask for: `removal` is a parent tagged on no card at all, which is
// the case that makes the resolver return a closure rather than one id.
const TAG = { removal: 0, burn: 1, exile: 2, ramp: 3, manaDork: 4 } as const;
const tags: OracleTagResolver = (slug) =>
  ({
    removal: new Set([TAG.removal, TAG.burn, TAG.exile]),
    burn: new Set([TAG.burn]),
    'spot-removal': new Set([TAG.exile]),
    ramp: new Set([TAG.ramp, TAG.manaDork]),
  })[slug] ?? null;

const POOL: Array<{ card: OracleCard; printings?: PrintingSummary }> = [
  {
    card: card('Lightning Bolt', {
      manaCost: '{R}',
      cmc: 1,
      typeLine: 'Instant',
      oracleText: 'Lightning Bolt deals 3 damage to any target.',
      colors: ['R'],
      colorIdentity: ['R'],
      legalities: { modern: 'legal', commander: 'legal', standard: 'not_legal', vintage: 'legal' },
      tags: [TAG.burn],
    }),
    printings: { sets: ['LEA', 'm10'], finishes: ['nonfoil', 'foil'], reprint: true },
  },
  {
    card: card('Shock', {
      manaCost: '{R}',
      cmc: 1,
      typeLine: 'Instant',
      oracleText: 'Shock deals 2 damage to any target.',
      colors: ['R'],
      colorIdentity: ['R'],
      legalities: { modern: 'legal', standard: 'legal' },
      tags: [TAG.burn],
    }),
    printings: { sets: ['m10'], finishes: ['nonfoil'] },
  },
  {
    card: card('Swords to Plowshares', {
      manaCost: '{W}',
      cmc: 1,
      typeLine: 'Instant',
      oracleText: 'Exile target creature. Its controller gains life equal to its power.',
      colors: ['W'],
      colorIdentity: ['W'],
      rarity: 'uncommon',
      legalities: { commander: 'legal', modern: 'not_legal' },
      tags: [TAG.exile],
    }),
    printings: { sets: ['lea'], finishes: ['nonfoil', 'etched'], variants: ['retro'], reprint: true },
  },
  {
    card: card('Counterspell', {
      manaCost: '{U}{U}',
      cmc: 2,
      typeLine: 'Instant',
      oracleText: 'Counter target spell.',
      colors: ['U'],
      colorIdentity: ['U'],
    }),
  },
  {
    card: card('Grizzly Bears', {
      manaCost: '{1}{G}',
      cmc: 2,
      typeLine: 'Creature — Bear',
      colors: ['G'],
      colorIdentity: ['G'],
      power: '2',
      toughness: '2',
    }),
  },
  {
    card: card('Llanowar Elves', {
      manaCost: '{G}',
      cmc: 1,
      typeLine: 'Creature — Elf Druid',
      oracleText: '{T}: Add {G}.',
      colors: ['G'],
      colorIdentity: ['G'],
      power: '1',
      toughness: '1',
      produces: 'G',
      mana: [2, 1, 4],
      tags: [TAG.manaDork],
    }),
  },
  {
    card: card('Goblin Guide', {
      manaCost: '{R}',
      cmc: 1,
      typeLine: 'Creature — Goblin Scout',
      oracleText: 'Haste\nWhenever Goblin Guide attacks, defending player reveals the top card of their library.',
      colors: ['R'],
      colorIdentity: ['R'],
      rarity: 'rare',
      power: '2',
      toughness: '2',
    }),
  },
  {
    card: card('Tarmogoyf', {
      manaCost: '{1}{G}',
      cmc: 2,
      typeLine: 'Creature — Lhurgoyf',
      oracleText: "Tarmogoyf's power is equal to the number of card types among cards in all graveyards.",
      colors: ['G'],
      colorIdentity: ['G'],
      rarity: 'mythic',
      power: '*',
      toughness: '1+*',
    }),
  },
  {
    card: card("Atraxa, Praetors' Voice", {
      manaCost: '{G}{W}{U}{B}',
      cmc: 4,
      typeLine: 'Legendary Creature — Phyrexian Angel Horror',
      oracleText: 'Flying, vigilance, deathtouch, lifelink\nAt the beginning of your end step, proliferate.',
      colors: ['W', 'U', 'B', 'G'],
      colorIdentity: ['W', 'U', 'B', 'G'],
      rarity: 'mythic',
      power: '4',
      toughness: '4',
    }),
  },
  {
    card: card('Kitchen Finks', {
      manaCost: '{1}{G/W}{G/W}',
      cmc: 3,
      typeLine: 'Creature — Ouphe',
      oracleText: 'When Kitchen Finks enters, you gain 2 life.\nPersist',
      colors: ['W', 'G'],
      colorIdentity: ['W', 'G'],
      rarity: 'uncommon',
      power: '3',
      toughness: '2',
    }),
  },
  {
    card: card('Gitaxian Probe', {
      manaCost: '{U/P}',
      cmc: 1,
      typeLine: 'Sorcery',
      oracleText: "Look at target player's hand.\nDraw a card.",
      colors: ['U'],
      colorIdentity: ['U'],
      legalities: { vintage: 'restricted', modern: 'banned' },
    }),
  },
  {
    // Both faces green. Card DBs from before the dedupe repeat the color once
    // per face, which is what used to read as multicolor.
    card: card('Nissa, Vastwood Seer // Nissa, Sage Animist', {
      manaCost: '{2}{G}',
      cmc: 3,
      typeLine: 'Legendary Creature — Elf Scout // Legendary Planeswalker — Nissa',
      oracleText: 'When Nissa, Vastwood Seer enters, you may search your library for a basic Forest card.',
      colors: ['G', 'G'],
      colorIdentity: ['G', 'G'],
      rarity: 'mythic',
      layout: 'transform',
      power: '2',
      toughness: '2',
    }),
  },
  {
    card: card('Fire // Ice', {
      manaCost: '{1}{R} // {1}{U}',
      cmc: 4,
      typeLine: 'Instant // Instant',
      oracleText: 'Fire deals 2 damage divided as you choose among one or two targets.\nTap target permanent.\nDraw a card.',
      colors: ['U', 'R'],
      colorIdentity: ['U', 'R'],
      rarity: 'uncommon',
      layout: 'split',
    }),
  },
  {
    card: card("Lion's Eye Diamond", {
      manaCost: '{0}',
      typeLine: 'Artifact',
      oracleText: 'Discard your hand, Sacrifice Lion\'s Eye Diamond: Add three mana of any one color.',
      rarity: 'mythic',
      reserved: true,
      produces: 'WUBRG',
      mana: [1, 3, 8],
    }),
  },
  {
    card: card('Sol Ring', {
      manaCost: '{1}',
      cmc: 1,
      typeLine: 'Artifact',
      oracleText: '{T}: Add {C}{C}.',
      rarity: 'uncommon',
      produces: 'C',
      mana: [1, 2, 0],
      tags: [TAG.ramp],
    }),
    printings: { sets: ['c21'], finishes: ['nonfoil', 'foil'], hasPromo: true, variants: ['borderless', 'serialized'], reprint: true },
  },
  { card: card('Æther Vial', { manaCost: '{1}', cmc: 1, typeLine: 'Artifact', oracleText: 'At the beginning of your upkeep, you may put a charge counter on Æther Vial.', rarity: 'rare' }) },
  {
    card: card('Ainok Bond-Kin', {
      manaCost: '{1}{W}',
      cmc: 2,
      typeLine: 'Creature — Dog Soldier',
      oracleText: '{1}{W}: Put a +1/+1 counter on Ainok Bond-Kin.',
      colors: ['W'],
      colorIdentity: ['W'],
      power: '2',
      toughness: '1',
    }),
  },
  {
    card: card("Shizo, Death's Storehouse", {
      typeLine: 'Legendary Land',
      oracleText: '{T}: Add {B}.\n{B}, {T}: Target legendary creature gains fear until end of turn.',
      colorIdentity: ['B'],
      rarity: 'rare',
      produces: 'B',
      mana: [0, 1, 0],
    }),
  },
  {
    // A true dual: its only text is the reminder for the mana its types give it.
    card: card('Tundra', {
      typeLine: 'Land — Plains Island',
      oracleText: '({T}: Add {W} or {U}.)',
      colorIdentity: ['W', 'U'],
      rarity: 'rare',
      reserved: true,
      produces: 'WU',
      mana: [0, 1, 0],
    }),
  },
  {
    card: card('Hallowed Fountain', {
      typeLine: 'Land — Plains Island',
      oracleText: "({T}: Add {W} or {U}.)\nAs Hallowed Fountain enters, you may pay 2 life. If you don't, it enters tapped.",
      colorIdentity: ['W', 'U'],
      rarity: 'rare',
      produces: 'WU',
      mana: [0, 1, 2],
    }),
  },
  {
    card: card('Jungle Hollow', {
      typeLine: 'Land',
      oracleText: 'Jungle Hollow enters tapped.\nWhen Jungle Hollow enters, you gain 1 life.\n{T}: Add {B} or {G}.',
      colorIdentity: ['B', 'G'],
      produces: 'BG',
      mana: [0, 1, MANA_TAPPED],
    }),
  },
  {
    card: card('Command Tower', {
      typeLine: 'Land',
      oracleText: "{T}: Add one mana of any color in your commander's color identity.",
      produces: 'WUBRG',
      mana: [0, 1, 0],
    }),
  },
];

const ENTRIES = POOL.map((p) => toSearchableEntry(p.card, p.printings));
const ALL = POOL.map((p) => p.card.name).sort();

/** The names a query returns from the pool, sorted, parsed against the pool's tags. */
const find = (query: string, resolver: OracleTagResolver = tags): string[] => {
  const q = compileCardQuery(query, resolver);
  return ENTRIES.filter((e) => q.matches(e))
    .map((e) => e.card.name)
    .sort();
};

const NISSA = 'Nissa, Vastwood Seer // Nissa, Sage Animist';
const ATRAXA = "Atraxa, Praetors' Voice";
const LED = "Lion's Eye Diamond";
const SHIZO = "Shizo, Death's Storehouse";

/** One `it` per row, named by the query, so a failure says which query broke. */
const table = (rows: Array<[query: string, names: string[]]>) => {
  for (const [query, names] of rows) {
    it(query, () => expect(find(query)).toEqual([...names].sort()));
  }
};

describe('name text', () => {
  table([
    ['bolt', ['Lightning Bolt']],
    // Words AND together and need not be adjacent or in order.
    ['bolt lightning', ['Lightning Bolt']],
    // A quoted phrase is one term, so the order counts.
    ['"lightning bolt"', ['Lightning Bolt']],
    ['"bolt lightning"', []],
    ['LIGHTNING', ['Lightning Bolt']],
    ['name:shock', ['Shock']],
    ['n:"grizzly bears"', ['Grizzly Bears']],
    // Changelog: search stops caring about apostrophes, hyphens and commas.
    ['lions', [LED]],
    ["lion's", [LED]],
    ['shizo deaths', [SHIZO]],
    ['"shizo deaths"', [SHIZO]],
    ['bond kin', ['Ainok Bond-Kin']],
    ['bond-kin', ['Ainok Bond-Kin']],
    ['praetors voice', [ATRAXA]],
    // Ligatures and diacritics fold to what a keyboard types.
    ['aether', ['Æther Vial']],
    ['æther', ['Æther Vial']],
    // A split card is findable by either face.
    ['ice fire', ['Fire // Ice']],
    ['sage animist', [NISSA]],
  ]);
});

describe('oracle text and type line', () => {
  table([
    ['o:proliferate', [ATRAXA]],
    ['o:"draw a card"', ['Fire // Ice', 'Gitaxian Probe']],
    ['oracle:haste', ['Goblin Guide']],
    ['text:persist', ['Kitchen Finks']],
    // Changelog: `~` stands for the card's own name.
    ['o:"~ deals 3 damage"', ['Lightning Bolt']],
    ['o:"~ deals"', ['Fire // Ice', 'Lightning Bolt', 'Shock']],
    ['o:"whenever ~ attacks"', ['Goblin Guide']],
    // The name itself still matches, for a query copied off the card.
    ['o:"shock deals 2"', ['Shock']],
    // Each face of a double-faced card is a `~` of its own.
    ['o:"when ~ enters"', ['Jungle Hollow', 'Kitchen Finks', NISSA]],
    // Oracle text keeps its punctuation, or this would be every card with a t in it.
    ['o:{t}', ['Command Tower', 'Hallowed Fountain', 'Jungle Hollow', 'Llanowar Elves', SHIZO, 'Sol Ring', 'Tundra']],
    ['t:goblin', ['Goblin Guide']],
    ['type:legendary', [ATRAXA, NISSA, SHIZO]],
    ['t:"legendary land"', [SHIZO]],
    // Either face's type line.
    ['t:planeswalker', [NISSA]],
    ['t:instant', ['Counterspell', 'Fire // Ice', 'Lightning Bolt', 'Shock', 'Swords to Plowshares']],
  ]);
});

describe('colors and color identity', () => {
  table([
    // `c:` is "at least these colors".
    ['c:r', ['Fire // Ice', 'Goblin Guide', 'Lightning Bolt', 'Shock']],
    ['c:red', ['Fire // Ice', 'Goblin Guide', 'Lightning Bolt', 'Shock']],
    ['c:ur', ['Fire // Ice']],
    ['c=r', ['Goblin Guide', 'Lightning Bolt', 'Shock']],
    ['c>=gw', [ATRAXA, 'Kitchen Finks']],
    ['c>gw', [ATRAXA]],
    ['c<=u', [
      'Command Tower', 'Counterspell', 'Gitaxian Probe', 'Hallowed Fountain', 'Jungle Hollow', LED, SHIZO, 'Sol Ring', 'Tundra', 'Æther Vial',
    ]],
    // Changelog: a mono-colored flip card is not multicolor, however its
    // colors are stored.
    ['c:m', [ATRAXA, 'Fire // Ice', 'Kitchen Finks']],
    ['c:multicolor', [ATRAXA, 'Fire // Ice', 'Kitchen Finks']],
    ['c=g', ['Grizzly Bears', 'Llanowar Elves', NISSA, 'Tarmogoyf']],
    ['c:c', ['Command Tower', 'Hallowed Fountain', 'Jungle Hollow', LED, SHIZO, 'Sol Ring', 'Tundra', 'Æther Vial']],
    ['c:colorless t:artifact', [LED, 'Sol Ring', 'Æther Vial']],
    ['c!=c t:creature mv<=1', ['Goblin Guide', 'Llanowar Elves']],
    // `id:` is the other way round: "fits in this identity", Commander-style.
    ['id:r', [
      'Command Tower', 'Goblin Guide', LED, 'Lightning Bolt', 'Shock', 'Sol Ring', 'Æther Vial',
    ]],
    ['id:wu t:land', ['Command Tower', 'Hallowed Fountain', 'Tundra']],
    ['id=wu', ['Hallowed Fountain', 'Tundra']],
    ['id>=wubg', [ATRAXA]],
    ['identity:c t:land', ['Command Tower']],
    ['ci:b t:land', ['Command Tower', SHIZO]],
  ]);
});

describe('rarity, mana value and stats', () => {
  table([
    ['r:mythic', [ATRAXA, LED, NISSA, 'Tarmogoyf']],
    ['r:m', [ATRAXA, LED, NISSA, 'Tarmogoyf']],
    ['r>=rare t:creature', [ATRAXA, 'Goblin Guide', NISSA, 'Tarmogoyf']],
    ['r<uncommon t:instant', ['Counterspell', 'Lightning Bolt', 'Shock']],
    ['rarity:uncommon', ['Fire // Ice', 'Kitchen Finks', 'Sol Ring', 'Swords to Plowshares']],
    ['mv:4', [ATRAXA, 'Fire // Ice']],
    ['cmc=0 t:artifact', [LED]],
    ['manavalue>=4', [ATRAXA, 'Fire // Ice']],
    ['mv<1 -t:land', [LED]],
    ['mv!=1 t:instant', ['Counterspell', 'Fire // Ice']],
    ['cmc:odd t:creature', ['Goblin Guide', 'Kitchen Finks', 'Llanowar Elves', NISSA]],
    ['mv:even t:creature', ['Ainok Bond-Kin', ATRAXA, 'Grizzly Bears', 'Tarmogoyf']],
    // Changelog: `pow` and `tou` exist, so `pow>=3` no longer searches names.
    ['pow>=3', [ATRAXA, 'Kitchen Finks']],
    ['power:2', ['Ainok Bond-Kin', 'Goblin Guide', 'Grizzly Bears', NISSA]],
    ['tou<2', ['Ainok Bond-Kin', 'Llanowar Elves']],
    ['toughness>=4', [ATRAXA]],
    // A `*` is no number: Tarmogoyf matches no comparison, in either direction.
    ['pow>=0 t:lhurgoyf', []],
    ['pow<1 t:lhurgoyf', []],
    ['-pow>=0 t:lhurgoyf', ['Tarmogoyf']],
  ]);
});

describe('mana cost and produced mana', () => {
  table([
    // `m:` is "at least these symbols".
    ['m:uu', ['Counterspell']],
    ['mana:{u}{u}', ['Counterspell']],
    ['m:g t:creature', [ATRAXA, 'Grizzly Bears', 'Llanowar Elves', NISSA, 'Tarmogoyf']],
    ['mana={r}', ['Goblin Guide', 'Lightning Bolt', 'Shock']],
    ['mana>={2}', [NISSA, 'Fire // Ice']],
    ['mana=1g', ['Grizzly Bears', 'Tarmogoyf']],
    // A hybrid symbol is its own symbol, not a green one and a white one.
    ['m:{g/w}', ['Kitchen Finks']],
    ['m:{u/p}', ['Gitaxian Probe']],
    // Both faces of a split card count toward one cost.
    ['m:ur', ['Fire // Ice']],
    ['mana<={r}', [
      'Command Tower', 'Goblin Guide', 'Hallowed Fountain', 'Jungle Hollow', LED, 'Lightning Bolt', SHIZO, 'Shock', 'Tundra',
    ]],
    // Changelog: search by the mana a card makes.
    ['produces:g', ['Command Tower', 'Jungle Hollow', LED, 'Llanowar Elves']],
    ['produces:wu', ['Command Tower', 'Hallowed Fountain', LED, 'Tundra']],
    ['produces=wu', ['Hallowed Fountain', 'Tundra']],
    ['produces:c', ['Sol Ring']],
    ['produces:colorless', ['Sol Ring']],
    ['produces:any', ['Command Tower', LED]],
    // "At most" includes making nothing, the way `c<=u` includes colorless.
    ['produces<=bg is:manasource', ['Jungle Hollow', 'Llanowar Elves', SHIZO]],
    ['produces<=bg t:instant', ['Counterspell', 'Fire // Ice', 'Lightning Bolt', 'Shock', 'Swords to Plowshares']],
    // A bare number counts colors, and {C} is not one.
    ['produces>=3', ['Command Tower', LED]],
    ['produces:2', ['Hallowed Fountain', 'Jungle Hollow', 'Tundra']],
    ['produces=0 t:artifact', ['Sol Ring', 'Æther Vial']],
    ['produces:green t:creature', ['Llanowar Elves']],
  ]);
});

describe('sets, formats and is:', () => {
  table([
    // Set codes compare lowercased on both sides.
    ['set:lea', ['Lightning Bolt', 'Swords to Plowshares']],
    ['s:M10', ['Lightning Bolt', 'Shock']],
    ['e:c21', ['Sol Ring']],
    ['edition:m10 -set:lea', ['Shock']],
    ['f:modern', ['Lightning Bolt', 'Shock']],
    ['format:standard', ['Shock']],
    ['legal:edh', ['Lightning Bolt', 'Swords to Plowshares']],
    // Restricted is playable, banned is not.
    ['f:vintage', ['Gitaxian Probe', 'Lightning Bolt']],
    ['-f:modern o:"draw a card"', ['Fire // Ice', 'Gitaxian Probe']],
    ['is:transform', [NISSA]],
    ['is:dfc', [NISSA]],
    ['is:split', ['Fire // Ice']],
    ['is:vanilla', ['Grizzly Bears']],
    ['is:bear', ['Grizzly Bears']],
    ['is:commander', [ATRAXA, NISSA]],
    ['is:permanent mv=1', ['Goblin Guide', 'Llanowar Elves', 'Sol Ring', 'Æther Vial']],
    ['is:spell mv=0', [LED]],
    ['is:historic -t:creature', [LED, SHIZO, 'Sol Ring', 'Æther Vial']],
    ['is:hybrid', ['Kitchen Finks']],
    ['is:phyrexian', ['Gitaxian Probe']],
    ['is:reserved', [LED, 'Tundra']],
    // A true dual's only text is reminder text; a shockland has more.
    ['is:dual', ['Tundra']],
    ['is:shockland', ['Hallowed Fountain']],
    // Changelog: `is:tapland` is "always", so the shockland is not one.
    ['is:tapland', ['Jungle Hollow']],
    ['is:untappedsource t:land', ['Command Tower', 'Hallowed Fountain', SHIZO, 'Tundra']],
    ['is:manasource -t:land', [LED, 'Llanowar Elves', 'Sol Ring']],
    ['is:foil', ['Lightning Bolt', 'Sol Ring']],
    ['is:etched', ['Swords to Plowshares']],
    ['is:promo', ['Sol Ring']],
    ['is:reprint', ['Lightning Bolt', 'Sol Ring', 'Swords to Plowshares']],
    ['is:borderless', ['Sol Ring']],
    ['is:retro', ['Swords to Plowshares']],
    ['is:variant', ['Sol Ring', 'Swords to Plowshares']],
    ['-is:variant set:lea', ['Lightning Bolt']],
    ['IS:Reserved', [LED, 'Tundra']],
  ]);
});

describe('oracle tags', () => {
  table([
    ['otag:burn', ['Lightning Bolt', 'Shock']],
    // The subtree: `removal` itself is tagged on nothing.
    ['otag:removal', ['Lightning Bolt', 'Shock', 'Swords to Plowshares']],
    ['oracletag:ramp', ['Llanowar Elves', 'Sol Ring']],
    ['function:ramp t:creature', ['Llanowar Elves']],
    ['otag=burn', ['Lightning Bolt', 'Shock']],
    ['OTAG:Burn', ['Lightning Bolt', 'Shock']],
    // The spaced spelling of a hyphenated slug, like Scryfall.
    ['otag:"spot removal"', ['Swords to Plowshares']],
    ['-otag:removal t:instant', ['Counterspell', 'Fire // Ice']],
    ['otag:burn or otag:ramp', ['Lightning Bolt', 'Llanowar Elves', 'Shock', 'Sol Ring']],
  ]);

  it('reads an unknown slug as name text, like a mistyped is:', () => {
    expect(find('otag:nope')).toEqual([]);
    expect(parseSearchQuery('otag:nope', tags).root).toEqual({ kind: 'name', value: 'otag nope', negate: false });
  });

  it('only accepts : and = as the operator', () => {
    expect(parseSearchQuery('otag>=burn', tags).root).toMatchObject({ kind: 'name' });
  });

  it('resolves against the vocabulary it is handed and nothing else', () => {
    // The same string, parsed twice. What it means is decided by the argument,
    // so there is no order of loading that can change an earlier parse.
    expect(find('otag:burn', NO_ORACLE_TAGS)).toEqual([]);
    expect(parseSearchQuery('otag:burn', NO_ORACLE_TAGS).root).toEqual({ kind: 'name', value: 'otag burn', negate: false });
    expect(find('otag:burn', tags)).toEqual(['Lightning Bolt', 'Shock']);
    const other: OracleTagResolver = (slug) => (slug === 'burn' ? new Set([TAG.exile]) : null);
    expect(find('otag:burn', other)).toEqual(['Swords to Plowshares']);
    expect(find('otag:burn', NO_ORACLE_TAGS)).toEqual([]);
  });

  it('asks the resolver for the normalised slug', () => {
    const asked: string[] = [];
    const spy: OracleTagResolver = (slug) => {
      asked.push(slug);
      return null;
    };
    parseSearchQuery('otag:Burn otag:"Spot  Removal" function:card-advantage', spy);
    expect(asked).toEqual(['burn', 'spot-removal', 'card-advantage']);
  });

  it('matches no card that carries no tags', () => {
    expect(find('otag:removal t:creature')).toEqual([]);
  });
});

describe('negation, or and parentheses', () => {
  table([
    ['-t:land -t:creature -t:instant', ['Gitaxian Probe', LED, 'Sol Ring', 'Æther Vial']],
    ['t:instant -c:r', ['Counterspell', 'Swords to Plowshares']],
    ['t:creature -goblin c:r', []],
    ['-"lightning bolt" otag:burn', ['Shock']],
    ['t:goblin or t:elf', ['Goblin Guide', 'Llanowar Elves', NISSA]],
    ['t:goblin OR t:elf', ['Goblin Guide', 'Llanowar Elves', NISSA]],
    // AND binds tighter than OR: goblins, or elves that cost one.
    ['t:goblin or t:elf mv<=1', ['Goblin Guide', 'Llanowar Elves']],
    ['t:elf mv<=1 or t:goblin', ['Goblin Guide', 'Llanowar Elves']],
    ['(t:goblin or t:elf) mv>=3', [NISSA]],
    ['mv>=3 (t:goblin or t:elf)', [NISSA]],
    ['t:creature -(t:goblin or t:elf) c=g', ['Grizzly Bears', 'Tarmogoyf']],
    ['-(c:g or c:r or c:w or c:u) -t:land', [LED, 'Sol Ring', 'Æther Vial']],
    ['t:goblin and c:r', ['Goblin Guide']],
    ['((t:goblin))', ['Goblin Guide']],
    ['(t:instant (c:r or c:w)) or t:goblin', ['Goblin Guide', 'Lightning Bolt', 'Shock', 'Swords to Plowshares', 'Fire // Ice']],
    // Quoted, `or` and `and` are words again.
    ['o:"one or two targets"', ['Fire // Ice']],
    ['"or"', [ATRAXA, 'Swords to Plowshares', SHIZO]],
    // A negated bare word is a name term, not an operator.
    ['-or t:instant', ['Counterspell', 'Fire // Ice', 'Lightning Bolt', 'Shock']],
  ]);
});

describe('half-typed input', () => {
  // The parse runs on every keystroke, so nothing here may throw or blank the list.
  table([
    ['', ALL],
    ['   ', ALL],
    // A known field with no value yet filters nothing.
    ['o:', ALL],
    // Two-character operators too: this used to blank the list for the one
    // keystroke between `mv>=` and `mv>=3`, as a name search for "mv".
    ['mv>=', ALL],
    ['pow<=', ALL],
    ['cmc!=', ALL],
    ['-mv>=', ALL],
    ['t:goblin mv<=', ['Goblin Guide']],
    ['t:goblin o:', ['Goblin Guide']],
    ['otag:', ALL],
    // An unclosed quote is closed for you.
    ['"lightning bo', ['Lightning Bolt']],
    ['o:"draw a', ['Fire // Ice', 'Gitaxian Probe']],
    ['t:"', ALL],
    // An unclosed group runs to the end; a stray `)` is skipped.
    ['(t:goblin or t:elf', ['Goblin Guide', 'Llanowar Elves', NISSA]],
    ['t:goblin) c:r', ['Goblin Guide']],
    [') t:goblin', ['Goblin Guide']],
    // A dangling `or` does not widen the query back to everything.
    ['t:goblin or', ['Goblin Guide']],
    ['or t:goblin', ['Goblin Guide']],
    ['t:goblin or or t:elf', ['Goblin Guide', 'Llanowar Elves', NISSA]],
    ['()', ALL],
    ['() t:goblin', ['Goblin Guide']],
    ['-()', ALL],
    ['and', ALL],
    // A lone `-` is the one that is not dropped: it is name text for a
    // literal "-", so it cannot turn into a match-everything (see normalizeName).
    ['-', []],
  ]);

  it('reports a query that filters nothing as empty', () => {
    for (const q of ['', '  ', 'o:', 'mv>=', 'pow<=', '()', 'or', 'and', '-()']) {
      expect(compileCardQuery(q, tags).isEmpty, JSON.stringify(q)).toBe(true);
    }
    for (const q of ['bolt', 't:goblin', '-t:land', 'o:"draw', 'otag:burn', '-']) {
      expect(compileCardQuery(q, tags).isEmpty, JSON.stringify(q)).toBe(false);
    }
  });
});

describe('terms that do not parse fall back to name text', () => {
  // A typo narrows the search visibly instead of being silently dropped.
  const nameOf = (query: string) => parseSearchQuery(query, tags).root;
  const cases: Array<[query: string, value: string]> = [
    ['foo:bar', 'foo bar'],
    ['is:nonsense', 'is nonsense'],
    ['mv:abc', 'mv abc'],
    ['pow:x', 'pow x'],
    ['c:xyz', 'c xyz'],
    ['r:shiny', 'r shiny'],
    ['f:kitchen', 'f kitchen'],
    ['mana:{', 'mana'],
    ['o>=draw', 'o draw'],
    ['set>=znr', 'set znr'],
    ['cmc>=even', 'cmc even'],
    ['produces:xyz', 'produces xyz'],
    // Only `>=` and `<=` with nothing after them are half-typed; this is a typo.
    ['mv>==', 'mv'],
  ];
  for (const [query, value] of cases) {
    it(query, () => expect(nameOf(query)).toEqual({ kind: 'name', value, negate: false }));
  }

  it('keeps the minus on a fallen-back term', () => {
    expect(nameOf('-is:nonsense')).toEqual({ kind: 'name', value: 'is nonsense', negate: true });
  });

  it('so a mistyped keyword finds nothing rather than everything', () => {
    expect(find('is:nonsense')).toEqual([]);
    expect(find('pow:x')).toEqual([]);
  });
});

describe('parsed shape', () => {
  it('maps `:` to the comparison each field means by it', () => {
    expect(parseSearchQuery('c:rg', tags).root).toMatchObject({ kind: 'colorset', field: 'colors', op: '>=', set: ['R', 'G'] });
    expect(parseSearchQuery('id:rg', tags).root).toMatchObject({ kind: 'colorset', field: 'colorIdentity', op: '<=' });
    expect(parseSearchQuery('mv:3', tags).root).toMatchObject({ kind: 'cmc', op: '=', value: 3 });
    expect(parseSearchQuery('pow:3', tags).root).toMatchObject({ kind: 'stat', field: 'power', op: '=', value: 3 });
    expect(parseSearchQuery('r:rare', tags).root).toMatchObject({ kind: 'rarity', op: '=' });
    expect(parseSearchQuery('m:2uu', tags).root).toMatchObject({ kind: 'mana', op: '>=', generic: 2 });
    expect(parseSearchQuery('produces:wu', tags).root).toMatchObject({ kind: 'produces', op: '>=', letters: ['W', 'U'], count: null });
    expect(parseSearchQuery('produces:2', tags).root).toMatchObject({ kind: 'produces', op: '=', letters: null, count: 2 });
  });

  it('builds the tree the precedence rules describe', () => {
    expect(parseSearchQuery('a or b c', tags).root).toMatchObject({
      kind: 'or',
      children: [
        { kind: 'name', value: 'a' },
        { kind: 'and', children: [{ kind: 'name', value: 'b' }, { kind: 'name', value: 'c' }] },
      ],
    });
    expect(parseSearchQuery('-(a or b)', tags).root).toMatchObject({ kind: 'not', child: { kind: 'or' } });
    // A lone child is not wrapped.
    expect(parseSearchQuery('(a)', tags).root).toEqual({ kind: 'name', value: 'a', negate: false });
  });

  it('is null when nothing filters', () => {
    expect(parseSearchQuery('', tags).root).toBeNull();
    expect(matchesQuery(ENTRIES[0]!, parseSearchQuery('', tags))).toBe(true);
  });
});

describe('name phrases for ranking', () => {
  const phrases = (query: string) => parseSearchQuery(query, tags).namePhrases;

  it('joins the name words of a branch in query order', () => {
    expect(phrases('lightning bolt')).toEqual(['lightning bolt']);
    expect(phrases('lightning t:instant bolt')).toEqual(['lightning bolt']);
    expect(phrases('"lightning bolt" c:r')).toEqual(['lightning bolt']);
  });

  it('gives one phrase per OR branch', () => {
    expect(phrases('bolt or shock')).toEqual(['bolt', 'shock']);
    expect(phrases('(bolt or shock) deals')).toEqual(['bolt deals', 'shock deals']);
  });

  it('leaves out negated text and anything inside a negated group', () => {
    expect(phrases('bolt -shock')).toEqual(['bolt']);
    expect(phrases('-(bolt or shock)')).toEqual([]);
    expect(phrases('t:instant')).toEqual([]);
    expect(phrases('')).toEqual([]);
  });

  it('counts a fallen-back term as name text', () => {
    expect(phrases('otag:nope bolt')).toEqual(['otag nope bolt']);
  });

  it('caps the alternatives it ranks against', () => {
    const many = 'a or b or c or d or e or f or g or h or i or j';
    expect(phrases(many)).toHaveLength(8);
    // Ranking degrades; matching does not.
    expect(find('goblin or elves or bears or bolt or shock or tundra or vial or finks or probe or tarmogoyf')).toHaveLength(10);
  });
});

describe('pinnedSets', () => {
  const pins = (query: string) => pinnedSets(parseSearchQuery(query, tags));

  it('pins a set term the whole query hangs on', () => {
    expect(pins('set:blb')).toEqual(['blb']);
    expect(pins('forest set:BLB')).toEqual(['blb']);
    expect(pins('(t:land set:blb) c:g')).toEqual(['blb']);
  });

  it('pins an OR only when every branch pins', () => {
    expect(pins('set:m10 or set:m11')).toEqual(['m10', 'm11']);
    expect(pins('forest (set:m10 or set:m11)')).toEqual(['m10', 'm11']);
    expect(pins('set:m10 or t:goblin')).toBeNull();
  });

  it('pins nothing through a negation', () => {
    expect(pins('-set:blb')).toBeNull();
    expect(pins('-(set:blb)')).toBeNull();
    expect(pins('forest')).toBeNull();
    expect(pins('')).toBeNull();
  });
});

describe('normalising', () => {
  it('normalize lowercases and strips diacritics, and keeps punctuation', () => {
    expect(normalize('Lim-Dûl')).toBe('lim-dul');
    expect(normalize('Jötun Grunt')).toBe('jotun grunt');
    expect(normalize('{T}: Add {G}.')).toBe('{t}: add {g}.');
  });

  it('normalizeName also drops apostrophes and turns other marks into spaces', () => {
    expect(normalizeName("Lion's Eye Diamond")).toBe('lions eye diamond');
    expect(normalizeName('Lion’s Eye Diamond')).toBe('lions eye diamond');
    expect(normalizeName("Shizo, Death's Storehouse")).toBe('shizo deaths storehouse');
    expect(normalizeName('Ainok Bond-Kin')).toBe('ainok bond kin');
    expect(normalizeName('Æther Vial')).toBe('aether vial');
    expect(normalizeName('Fire // Ice')).toBe('fire ice');
    expect(normalizeName('  Bolt  ')).toBe('bolt');
  });

  it('keeps a name that is nothing but punctuation', () => {
    expect(normalizeName('_____')).toBe('_____');
    expect(normalizeName('-')).toBe('-');
  });
});

describe('toSearchableEntry', () => {
  it('replaces each face name with ~ in the oracle text', () => {
    const e = toSearchableEntry(
      card('Fire // Ice', { oracleText: 'Fire deals 2 damage.\nIce taps target permanent.' }),
    );
    expect(e.normOracleTilde).toBe('~ deals 2 damage.\n~ taps target permanent.');
    expect(e.normOracle).toBe('fire deals 2 damage.\nice taps target permanent.');
  });

  it('has no printing facts when the caller offers none', () => {
    const e = toSearchableEntry(card('Shock'));
    expect([...e.sets]).toEqual([]);
    expect([...e.finishes]).toEqual([]);
    expect(e.hasPromo).toBe(false);
    expect(e.reprint).toBe(false);
    const q = compileCardQuery('set:m10 or is:foil or is:promo or is:reprint or is:variant', tags);
    expect(q.matches(e)).toBe(false);
  });
});

describe('rowPrintingSummary: a row of a list is one copy', () => {
  // Changelog: `set:` works in your own lists, on the printing the row is.
  const bolt = POOL[0]!.card;
  const m10 = { set: 'M10', finishes: ['nonfoil', 'foil'] as const, promo: false, variants: ['borderless'] as const };
  const row = (printing: Parameters<typeof rowPrintingSummary>[0], finish?: Parameters<typeof rowPrintingSummary>[1]) =>
    toSearchableEntry(bolt, rowPrintingSummary(printing, finish));
  const hit = (query: string, e: ReturnType<typeof row>) => compileCardQuery(query, tags).matches(e);

  it('matches set: against the row own printing only', () => {
    expect(hit('set:m10', row(m10))).toBe(true);
    // Lightning Bolt was in LEA, but this copy is not from it.
    expect(hit('set:lea', row(m10))).toBe(false);
  });

  it('matches is:foil against the finish the row is in', () => {
    expect(hit('is:foil', row(m10, 'nonfoil'))).toBe(false);
    expect(hit('is:nonfoil', row(m10, 'nonfoil'))).toBe(true);
    expect(hit('is:foil', row(m10, 'foil'))).toBe(true);
    // With no finish on the row, what the printing was sold in.
    expect(hit('is:foil', row(m10))).toBe(true);
  });

  it('carries the printing variants and never claims a reprint', () => {
    expect(hit('is:borderless', row(m10))).toBe(true);
    expect(hit('is:reprint', row(m10))).toBe(false);
  });

  it('matches no set for a row that pins no printing', () => {
    expect(hit('set:m10', row(undefined, 'foil'))).toBe(false);
    expect(hit('is:foil', row(undefined, 'foil'))).toBe(true);
    expect(hit('bolt', row(undefined))).toBe(true);
  });
});
