import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OracleCard, Printing } from '@mtg/shared';
import { db } from '../src/db/schema.js';
import { changeInstalled, installedCache, installedGeneration, onInstalledChange } from '../src/cardDb/installed.js';
import { resolveOracleByName, searchCards, searchIndex } from '../src/cardDb/search.js';

// The owner of "the installed card data changed" (cardDb/installed.ts): the
// one lock every write goes through, and the cache every reader keeps its
// value in. Then the search index on top of it, against real tables, for the
// bug the module exists to rule out: a build that an import overtook being
// kept as if it were current.

/** A promise and its resolver, to hold a build or a write open from the test. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** What an import does, as far as a cache can tell. */
const changed = (...parts: ('cards' | 'prices')[]) =>
  changeInstalled(async (touching) => {
    for (const part of parts) touching(part);
  });

describe('installedCache', () => {
  it('builds on first use and hands the same value to everyone after', async () => {
    const build = vi.fn(async () => ({ n: 1 }));
    const cache = installedCache('cards', build);
    expect(build).not.toHaveBeenCalled();
    expect(cache.peek()).toBeUndefined();

    const first = await cache.get();
    expect(await cache.get()).toBe(first);
    expect(cache.peek()).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('shares one build between callers that arrive while it runs', async () => {
    const gate = deferred<string>();
    const build = vi.fn(() => gate.promise);
    const cache = installedCache('cards', build);

    const waiting = [cache.get(), cache.get(), cache.get()];
    gate.resolve('index');
    expect(await Promise.all(waiting)).toEqual(['index', 'index', 'index']);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('is dropped when its part changes, and only then', async () => {
    let n = 0;
    const cards = installedCache('cards', async () => `cards-${++n}`);
    const prices = installedCache('prices', async () => `prices-${++n}`);
    expect(await cards.get()).toBe('cards-1');
    expect(await prices.get()).toBe('prices-2');

    // The daily price file: the search index has no reason to go.
    await changed('prices');
    expect(cards.peek()).toBe('cards-1');
    expect(prices.peek()).toBeUndefined();
    expect(await prices.get()).toBe('prices-3');

    await changed('cards');
    expect(cards.peek()).toBeUndefined();
    expect(prices.peek()).toBe('prices-3');
    expect(await cards.get()).toBe('cards-4');
  });

  it('tells subscribers when a value lands and when it is dropped', async () => {
    const cache = installedCache('cards', async () => 'v');
    const seen: (string | undefined)[] = [];
    const stop = cache.subscribe(() => seen.push(cache.peek()));

    await cache.get();
    await changed('cards');
    await changed('cards'); // nothing held: nothing to say
    cache.drop(); // likewise
    await cache.get();
    stop();
    await changed('cards');
    expect(seen).toEqual(['v', undefined, 'v']);
  });

  it('neither keeps nor hands out a value the data changed under', async () => {
    const reads = [deferred<string>(), deferred<string>()];
    let call = 0;
    const cache = installedCache('cards', () => reads[call++]!.promise);

    const waiting = cache.get();
    // The import ends while the first build is still reading.
    await changed('cards');
    // Someone who asks now must not get a second build racing the first.
    const late = cache.get();
    reads[0]!.resolve('read before the import');
    await Promise.resolve();
    expect(cache.peek()).toBeUndefined();

    reads[1]!.resolve('read after the import');
    expect(await waiting).toBe('read after the import');
    expect(await late).toBe('read after the import');
    expect(cache.peek()).toBe('read after the import');
    expect(call).toBe(2);
  });

  it('does not remember a failed build', async () => {
    const build = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('disk')).mockResolvedValueOnce('ok');
    const cache = installedCache('cards', build);

    await expect(cache.get()).rejects.toThrow('disk');
    expect(cache.peek()).toBeUndefined();
    expect(await cache.get()).toBe('ok');
  });

  it('can be dropped for a reason of the caller own', async () => {
    let n = 0;
    const cache = installedCache('cards', async () => ++n);
    expect(await cache.get()).toBe(1);
    cache.drop();
    expect(cache.peek()).toBeUndefined();
    expect(await cache.get()).toBe(2);
  });
});

describe('changeInstalled', () => {
  it('lets one job at a time write', async () => {
    const log: string[] = [];
    const first = deferred();
    const a = changeInstalled(async () => {
      log.push('a starts');
      await first.promise;
      log.push('a ends');
    });
    const b = changeInstalled(async () => {
      log.push('b starts');
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['a starts']);
    first.resolve();
    await Promise.all([a, b]);
    expect(log).toEqual(['a starts', 'a ends', 'b starts']);
  });

  it('settles as the job does, and a failed job does not hold the next one up', async () => {
    await expect(
      changeInstalled(async () => {
        throw new Error('chunk 404');
      }),
    ).rejects.toThrow('chunk 404');
    expect(await changeInstalled(async () => 'next')).toBe('next');
  });

  it('tells the readers of what a job touched when it ends, and nobody else', async () => {
    const heard: string[] = [];
    const stop = [
      onInstalledChange('cards', () => heard.push('cards')),
      onInstalledChange('prices', () => heard.push('prices')),
    ];
    const before = { cards: installedGeneration('cards'), prices: installedGeneration('prices') };
    const gate = deferred();

    const job = changeInstalled(async (touching) => {
      touching('prices');
      await gate.promise;
    });
    await Promise.resolve();
    await Promise.resolve();
    // Not while it is still writing: a cache rebuilt now would read half an import.
    expect(heard).toEqual([]);
    gate.resolve();
    await job;
    expect(heard).toEqual(['prices']);
    expect(installedGeneration('prices')).toBe(before.prices + 1);
    expect(installedGeneration('cards')).toBe(before.cards);

    await changeInstalled(async () => {});
    expect(heard).toEqual(['prices']);
    for (const s of stop) s();
  });

  it('still tells them when the job fails: what landed before the error is real', async () => {
    const heard = vi.fn();
    const stop = onInstalledChange('cards', heard);
    await changeInstalled(async (touching) => {
      touching('cards');
      throw new Error('died on chunk 40 of 512');
    }).catch(() => {});
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the search index', () => {
  const card = (oracleId: string, name: string) =>
    ({
      oracleId,
      name,
      manaCost: null,
      cmc: 1,
      typeLine: 'Instant',
      oracleText: null,
      colors: [],
      colorIdentity: [],
      rarity: 'common',
      imageSmall: null,
      imageNormal: null,
      defaultScryfallId: `s-${oracleId}`,
    }) as OracleCard;
  const printing = (oracleId: string, set: string) =>
    ({
      scryfallId: `s-${oracleId}`,
      oracleId,
      set,
      setName: set.toUpperCase(),
      collectorNumber: '1',
      lang: 'en',
      finishes: ['nonfoil'],
      releasedAt: '2026-01-01',
      imageSmall: null,
      imageNormal: null,
    }) as Printing;

  /** What the import worker does to the tables, and what sync.ts says about it. */
  const importCards = (rows: { card: OracleCard; printing: Printing }[]) =>
    changeInstalled(async (touching) => {
      touching('cards');
      await db.oracleCards.bulkPut(rows.map((r) => r.card));
      await db.printings.bulkPut(rows.map((r) => r.printing));
    });
  const names = async (query: string) => (await searchCards(query)).cards.map((c) => c.name);

  beforeEach(async () => {
    await changeInstalled(async (touching) => {
      touching('cards');
      await Promise.all([db.oracleCards.clear(), db.printings.clear()]);
    });
    await importCards([{ card: card('o-bolt', 'Lightning Bolt'), printing: printing('o-bolt', 'm10') }]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is read once however many searches arrive together', async () => {
    const read = vi.spyOn(db.oracleCards, 'toArray');
    expect(await Promise.all([names('bolt'), names('bolt'), names('lightning')])).toEqual([
      ['Lightning Bolt'],
      ['Lightning Bolt'],
      ['Lightning Bolt'],
    ]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('finds an imported card without a reload, by search, by name and by set', async () => {
    expect(await names('shock')).toEqual([]);
    await importCards([{ card: card('o-shock', 'Shock'), printing: printing('o-shock', 'm21') }]);

    expect(await names('shock')).toEqual(['Shock']);
    expect((await resolveOracleByName('Shock'))?.oracleId).toBe('o-shock');
    expect(searchIndex.peek()!.sets.map((s) => s.code).sort()).toEqual(['m10', 'm21']);
  });

  it('an import during an index build ends with an index that contains the imported cards', async () => {
    // Hold the build open after it has read the tables: on a phone the 150k
    // rows take long enough that an import can finish in the meantime.
    const read = db.printings.toArray.bind(db.printings);
    const hasRead = deferred();
    const hold = deferred();
    vi.spyOn(db.printings, 'toArray').mockImplementationOnce((async () => {
      const rows = await read();
      hasRead.resolve();
      await hold.promise;
      return rows;
    }) as never);

    const during = names('shock');
    await hasRead.promise;
    await importCards([{ card: card('o-shock', 'Shock'), printing: printing('o-shock', 'm21') }]);
    hold.resolve();

    // The search that was waiting on the overtaken build is answered from a
    // new one, and what is kept afterwards is that new one.
    expect(await during).toEqual(['Shock']);
    expect(searchIndex.peek()!.entries.map((e) => e.card.name).sort()).toEqual(['Lightning Bolt', 'Shock']);
    expect(await names('shock')).toEqual(['Shock']);
    expect((await resolveOracleByName('Shock'))?.oracleId).toBe('o-shock');
  });
});
