import { beforeEach, describe, expect, it } from 'vitest';
import { compileCardQuery, toSearchableEntry, type OracleCard, type OracleTagDictionary } from '@mtg/shared';
import { db } from '../src/db/schema.js';
import { changeInstalled } from '../src/cardDb/installed.js';
import { loadOracleTags, oracleTags } from '../src/cardDb/oracleTags.js';
import { mentionsOtag, NO_VOCABULARY, oracleTagsFrom } from '../src/cardDb/oracleTagVocabulary.js';

// The tag vocabulary as a value (oracleTagVocabulary.ts) and the store that
// decides which one is current (oracleTags.ts). The parse takes the vocabulary
// as an argument, so what these pin is that a caller is always handed one, and
// that it is a new object exactly when the vocabulary changed.

/** What a card-data update does to everything cached off the card data. */
const cardDataChanged = () => changeInstalled(async (touching) => void touching('cards'));

// A slice shaped like the real thing: `removal` is tagged on no card and has
// children, `burn` sits under two parents (the hierarchy is a DAG), and the
// cycle tags hang off a `cycle` root without all sharing its prefix.
const DICTIONARY: OracleTagDictionary = [
  ['removal'], // 0
  ['removal-destroy', [0]], // 1
  ['burn', [0, 3], ['direct-damage']], // 2
  ['damage', [], ['removal']], // 3: its alias collides with a real slug
  ['burn-creature', [2]], // 4
  ['cycle'], // 5
  ['cycle-shockland', [5]], // 6
  ['tricycle-land', [5]], // 7
  ['ramp', [], ['mana-ramp']], // 8
  ['pinger', [3]], // 9
];
const ids = (set: ReadonlySet<number> | null) => (set ? [...set].sort((a, b) => a - b) : null);

describe('oracleTagsFrom', () => {
  const tags = oracleTagsFrom(DICTIONARY);

  it('resolves a slug to itself and everything under it', () => {
    expect(ids(tags.resolve('removal'))).toEqual([0, 1, 2, 4]);
    expect(ids(tags.resolve('burn'))).toEqual([2, 4]);
    expect(ids(tags.resolve('burn-creature'))).toEqual([4]);
    // Reached through `damage` as well as `removal`: once, not twice.
    expect(ids(tags.resolve('damage'))).toEqual([2, 3, 4, 9]);
  });

  it('resolves an alias, and never lets one displace a real slug', () => {
    expect(ids(tags.resolve('direct-damage'))).toEqual([2, 4]);
    expect(ids(tags.resolve('mana-ramp'))).toEqual([8]);
    // `damage` claims the alias `removal`, which is another tag's own name.
    expect(ids(tags.resolve('removal'))).toEqual([0, 1, 2, 4]);
  });

  it('answers null for a slug it does not have', () => {
    expect(tags.resolve('nope')).toBeNull();
    expect(tags.resolve('')).toBeNull();
    // Slugs are lowercase; normalising the user's spelling is the parser's job.
    expect(tags.resolve('Removal')).toBeNull();
  });

  it('hands back the same set for the same slug', () => {
    expect(tags.resolve('removal')).toBe(tags.resolve('removal'));
  });

  it('terminates on a hierarchy with a loop in it', () => {
    const looped = oracleTagsFrom([['a', [1]], ['b', [0]]]);
    expect(ids(looped.resolve('a'))).toEqual([0, 1]);
  });

  it('names the cycles a card is in, by membership rather than prefix', () => {
    expect(tags.cyclesOf([1, 6])).toEqual(['cycle-shockland']);
    expect(tags.cyclesOf([7, 8])).toEqual(['tricycle-land']);
    // The root itself names no cycle to show.
    expect(tags.cyclesOf([5])).toEqual([]);
    expect(tags.cyclesOf([0, 2])).toEqual([]);
    expect(tags.cyclesOf(undefined)).toEqual([]);
  });

  it('offers the broadest tags first when nothing is typed after the colon', () => {
    const c = tags.completions('t:land otag:')!;
    expect(c.head).toBe('t:land otag:');
    // damage and removal stand for four tags each, cycle for three, burn for two.
    expect(c.slugs.slice(0, 4)).toEqual(['damage', 'removal', 'cycle', 'burn']);
    expect(c.slugs).toHaveLength(DICTIONARY.length);
  });

  it('ranks slugs that start with the fragment above ones that contain it', () => {
    expect(tags.completions('otag:burn')!.slugs).toEqual(['burn-creature']);
    expect(tags.completions('otag:cycle')!.slugs).toEqual(['cycle-shockland', 'tricycle-land']);
    expect(tags.completions('otag:r')!.slugs.slice(0, 3)).toEqual(['removal', 'ramp', 'removal-destroy']);
    expect(tags.completions('-function:REM')).toEqual({ head: '-function:', slugs: ['removal', 'removal-destroy'] });
    expect(tags.completions('(oracletag=pin')!.slugs).toEqual(['pinger']);
  });

  it('offers nothing unless the query ends in a tag term', () => {
    expect(tags.completions('otag:burn t:instant')).toBeNull();
    expect(tags.completions('bolt')).toBeNull();
    expect(tags.completions('notag:')).toBeNull();
    expect(tags.completions('otag:zzz')).toEqual({ head: 'otag:', slugs: [] });
  });
});

describe('NO_VOCABULARY', () => {
  it('resolves nothing, names no cycle and suggests nothing', () => {
    expect(NO_VOCABULARY.resolve('removal')).toBeNull();
    expect(NO_VOCABULARY.cyclesOf([6])).toEqual([]);
    expect(NO_VOCABULARY.completions('otag:')).toBeNull();
  });
});

describe('mentionsOtag', () => {
  it('spots the field and both aliases, with either operator', () => {
    for (const q of ['otag:removal', 'bolt -otag:burn', 'function:ramp', 'ORACLETAG=draw', 't:land (otag:']) {
      expect(mentionsOtag(q), q).toBe(true);
    }
    for (const q of ['', 'bolt', 't:land', 'otag', 'o:tag']) expect(mentionsOtag(q), q).toBe(false);
  });
});

describe('the current vocabulary', () => {
  const bolt = toSearchableEntry({ name: 'Lightning Bolt', oracleId: 'bolt', typeLine: 'Instant', tags: [4] } as OracleCard);
  const install = (dictionary: OracleTagDictionary) => db.oracleTags.put({ key: 'current', sha256: 'x', dictionary });

  beforeEach(async () => {
    await db.oracleTags.clear();
    await cardDataChanged();
  });

  it('starts unloaded', () => {
    expect(oracleTags.peek()).toBeUndefined();
  });

  it('hands the loaded vocabulary to whoever awaits it', async () => {
    await install(DICTIONARY);
    const tags = await loadOracleTags();
    // No order to get wrong: the parse runs against what the load returned.
    expect(compileCardQuery('otag:removal', tags.resolve).matches(bolt)).toBe(true);
    expect(compileCardQuery('otag:ramp', tags.resolve).matches(bolt)).toBe(false);
    expect(oracleTags.peek()).toBe(tags);
  });

  it('loads once: a second caller gets the same object', async () => {
    await install(DICTIONARY);
    const [a, b] = await Promise.all([loadOracleTags(), loadOracleTags()]);
    expect(a).toBe(b);
    expect(await loadOracleTags()).toBe(a);
  });

  it('tells subscribers when a vocabulary lands and when it is dropped', async () => {
    await install(DICTIONARY);
    const seen: boolean[] = [];
    const stop = oracleTags.subscribe(() => seen.push(oracleTags.peek() !== undefined));
    await loadOracleTags();
    await cardDataChanged();
    await cardDataChanged(); // already dropped: nothing to say
    stop();
    await loadOracleTags();
    expect(seen).toEqual([true, false]);
  });

  it('makes a new vocabulary after a card-data update, so a memo on it re-runs', async () => {
    await install(DICTIONARY);
    const before = await loadOracleTags();
    await cardDataChanged();
    expect(oracleTags.peek()).toBeUndefined();
    await install([['burn-creature'], ['x'], ['x'], ['x'], ['draw']]);
    const after = await loadOracleTags();
    expect(after).not.toBe(before);
    expect(compileCardQuery('otag:draw', after.resolve).matches(bolt)).toBe(true);
    // A query parsed earlier keeps meaning what it meant then.
    expect(compileCardQuery('otag:draw', before.resolve).matches(bolt)).toBe(false);
  });

  it('remembers that there is none, without mistaking that for not having looked', async () => {
    expect(oracleTags.peek()).toBeUndefined();
    expect(await loadOracleTags()).toBe(NO_VOCABULARY);
    // The empty vocabulary is an answer, and "has not looked" is not one: the
    // hook renders NO_VOCABULARY for both, so nothing downstream re-parses,
    // but only the second makes it ask.
    expect(oracleTags.peek()).toBe(NO_VOCABULARY);
    await install(DICTIONARY);
    expect(await loadOracleTags()).toBe(NO_VOCABULARY);
    await cardDataChanged();
    expect(oracleTags.peek()).toBeUndefined();
    expect(ids((await loadOracleTags()).resolve('burn'))).toEqual([2, 4]);
  });
});
