import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardDbManifest, OracleCard, Printing } from '@mtg/shared';
import { db } from '../src/db/schema.js';
import { getSetting, setSetting } from '../src/db/settings.js';
import { changeInstalled } from '../src/cardDb/installed.js';
import type { ImportRequest, WorkerResponse } from '../src/cardDb/messages.js';

// Card-data runs (cardDb/sync.ts) as the entry points see them: a plan handed
// out by a check, executed whenever its caller gets round to it. What these pin
// is that two of them never download the same thing, whoever started them and
// however old the plan is, and that a run tells the caches what it touched.
//
// The import worker is stood in for by a fake that does the real one's
// bookkeeping (rows, chunk hashes, price hash, version) and none of its
// downloading, so "what did the run ask the worker for" is the whole question.

// config.ts reads the endpoint when it is first imported, so it has to be in
// the environment before sync.ts is.
vi.stubEnv('VITE_CARD_DB_URL', 'https://cards.test/');
const { checkForBackgroundUpdate, hasUsableLocalDb, owed, prepareInitialDownload } = await import('../src/cardDb/sync.js');
const { refreshPricesNow } = await import('../src/cardDb/priceRefresh.js');
const { searchCards, searchIndex } = await import('../src/cardDb/search.js');

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---- the served manifest --------------------------------------------------

const chunk = (key: string, sha256: string) => ({ key, url: `${key}-${sha256}.json.gz`, bytes: 1000, sha256, count: 1 });
const prices = (sha256: string) => ({ url: `prices-${sha256}.json.gz`, bytes: 300, sha256, count: 1 });

type V2 = NonNullable<CardDbManifest['v2']>;
const SERVED: V2 = {
  dataVersion: 'data-2',
  chunks: { oracle: [chunk('00', 'o00-new'), chunk('01', 'o01-same')], printings: [chunk('00', 'p00-new')] },
  prices: prices('prices-new'),
};
let served: V2 = SERVED;

vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({
    ok: true,
    json: async () => ({ cardDbVersion: '2026-12-05', latestAppVersion: '0.0.0', pricesUpdatedAt: '2026-12-06', v2: served }),
  })),
);

// ---- the import worker ----------------------------------------------------

const card = (oracleId: string, name: string) =>
  ({ oracleId, name, typeLine: 'Instant', colors: [], colorIdentity: [], defaultScryfallId: `s-${oracleId}` }) as unknown as OracleCard;
const printing = (oracleId: string) =>
  ({ scryfallId: `s-${oracleId}`, oracleId, set: 'tst', setName: 'Test', collectorNumber: '1', finishes: [], releasedAt: '2026-01-01' }) as unknown as Printing;

/** Every request a worker was started with, in order. */
let requests: ImportRequest[] = [];
/** Set to hold the next worker open until the test lets it finish. */
let hold: Promise<void> | null = null;
/** Set to make the next worker die after its chunks landed. */
let failNext: string | null = null;

async function doImport(req: ImportRequest): Promise<void> {
  await hold;
  const chunks = (await getSetting<Record<string, Record<string, { sha256: string; count: number }>>>('cardDbChunks')) ?? {};
  for (const task of req.chunks) {
    // One row per chunk, named after the hash it came from.
    if (task.artifact === 'oracle') await db.oracleCards.put(card(`${task.key}-card`, `Card ${task.sha256}`));
    else await db.printings.put(printing(`${task.key}-card`));
    chunks[task.artifact] = { ...chunks[task.artifact], [task.key]: { sha256: task.sha256, count: task.count } };
  }
  await setSetting('cardDbChunks', chunks);
  if (failNext) {
    const message = failNext;
    failNext = null;
    throw new Error(message);
  }
  if (req.prices) await setSetting('pricesSha256', req.prices.sha256);
  if (req.stampVersion !== false) await setSetting('cardDbVersion', req.dataVersion);
}

class FakeWorker {
  onmessage: ((e: { data: WorkerResponse }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  postMessage(req: ImportRequest): void {
    requests.push(req);
    doImport(req).then(
      () => this.onmessage?.({ data: { type: 'done' } }),
      (err: Error) => this.onmessage?.({ data: { type: 'error', message: err.message } }),
    );
  }
  terminate(): void {}
}
vi.stubGlobal('Worker', FakeWorker);

/** Hold the next worker open; the returned function lets it finish. */
function holdWorker(): () => void {
  let release!: () => void;
  hold = new Promise<void>((r) => (release = r));
  return () => {
    hold = null;
    release();
  };
}

// ---- what is installed ----------------------------------------------------

/** A usable install one update behind SERVED: two chunks and the prices have moved. */
async function installOld(): Promise<void> {
  await changeInstalled(async (touching) => {
    touching('cards');
    touching('prices');
    await Promise.all([db.oracleCards.clear(), db.printings.clear(), db.settings.clear()]);
    await db.oracleCards.bulkPut([card('00-card', 'Card o00-old'), card('01-card', 'Card o01-same')]);
    await db.printings.bulkPut([printing('00-card'), printing('01-card')]);
    await setSetting('cardDbVersion', 'data-1');
    await setSetting('pricesSha256', 'prices-old');
    await setSetting('cardDbChunks', {
      oracle: { '00': { sha256: 'o00-old', count: 1 }, '01': { sha256: 'o01-same', count: 1 } },
      printings: { '00': { sha256: 'p00-old', count: 1 } },
    });
  });
}

const noProgress = () => {};
const keys = (req: ImportRequest) => req.chunks.map((c) => `${c.artifact}/${c.key}`);

beforeEach(async () => {
  requests = [];
  hold = null;
  failNext = null;
  served = SERVED;
  await installOld();
});

describe('owed', () => {
  const installed = {
    chunks: {
      oracle: { '00': { sha256: 'o00-old', count: 1 }, '01': { sha256: 'o01-same', count: 1 } },
      printings: { '00': { sha256: 'p00-old', count: 1 } },
    },
    pricesSha: 'prices-old',
    actualOracle: 2,
    actualPrintings: 2,
  };

  it('is the chunks whose hash moved, and the prices when theirs did', () => {
    const all = owed(SERVED, installed, 'all');
    expect(all.chunks.map((c) => `${c.artifact}/${c.key}`)).toEqual(['oracle/00', 'printings/00']);
    expect(all.prices?.sha256).toBe('prices-new');
    expect(all.stampVersion).toBe(true);
    expect(owed(SERVED, { ...installed, pricesSha: 'prices-new' }, 'all').prices).toBeNull();
  });

  it('never includes card chunks in a prices run, and does not let it claim their version', () => {
    const run = owed(SERVED, installed, 'prices');
    expect(run.chunks).toEqual([]);
    expect(run.prices?.sha256).toBe('prices-new');
    expect(run.stampVersion).toBe(false);
    // With the cards already current, the same run may stamp it.
    const current = { ...installed, chunks: { oracle: { '00': SERVED.chunks.oracle[0]!, '01': SERVED.chunks.oracle[1]! }, printings: { '00': SERVED.chunks.printings[0]! } } };
    expect(owed(SERVED, current, 'prices').stampVersion).toBe(true);
  });

  it('believes no bookkeeping over empty tables', () => {
    const wiped = owed(SERVED, { ...installed, pricesSha: 'prices-new', actualOracle: 0 }, 'all');
    expect(wiped.chunks).toHaveLength(3);
    expect(wiped.prices?.sha256).toBe('prices-new');
  });
});

describe('a card-data run', () => {
  it('downloads what the check found, prices riding along', async () => {
    const upd = await checkForBackgroundUpdate(true);
    expect(upd.kind).toBe('card-data');
    if (upd.kind !== 'card-data') return;
    expect(upd.sizeBytes).toBe(2300);
    await upd.run(noProgress);

    expect(requests).toHaveLength(1);
    expect(keys(requests[0]!)).toEqual(['oracle/00', 'printings/00']);
    expect(requests[0]!.prices?.sha256).toBe('prices-new');
    expect(requests[0]!.stampVersion).toBe(true);
    expect((await checkForBackgroundUpdate(true)).kind).toBe('none');
  });

  it('started twice costs one download: the second waits, then finds nothing owed', async () => {
    // The banner and Settings' "Check now", each holding its own plan.
    const banner = await checkForBackgroundUpdate(true);
    const settings = await checkForBackgroundUpdate(true);
    if (banner.kind !== 'card-data' || settings.kind !== 'card-data') throw new Error('expected card data');

    const release = holdWorker();
    const first = banner.run(noProgress);
    const second = settings.run(noProgress);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    release();
    await Promise.all([first, second]);

    expect(requests).toHaveLength(1);
  });

  it('leaves nothing for a plan that sat unanswered while another run landed it', async () => {
    const banner = await checkForBackgroundUpdate(true);
    if (banner.kind !== 'card-data') throw new Error('expected card data');
    const settings = await checkForBackgroundUpdate(true);
    if (settings.kind !== 'card-data') throw new Error('expected card data');
    await settings.run(noProgress);
    expect(requests).toHaveLength(1);

    // Tapped an hour later. Also the prices-only run that came with it.
    await banner.run(noProgress);
    await banner.prices!.run(noProgress);
    expect(requests).toHaveLength(1);
  });

  it('picks up only what a failed run left behind', async () => {
    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    failNext = 'prices checksum mismatch: download corrupt';
    await expect(upd.run(noProgress)).rejects.toThrow('checksum mismatch');

    // Its chunks landed; the prices and the version stamp did not.
    await upd.run(noProgress);
    expect(requests).toHaveLength(2);
    expect(keys(requests[1]!)).toEqual([]);
    expect(requests[1]!.prices?.sha256).toBe('prices-new');
    expect(await getSetting('cardDbVersion')).toBe('data-2');
  });

  it('drops the search index, so a search right after finds the new card', async () => {
    expect((await searchCards('o00-old')).total).toBe(1);
    const before = searchIndex.peek();
    expect(before).toBeDefined();

    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    await upd.run(noProgress);

    expect(searchIndex.peek()).toBeUndefined();
    expect((await searchCards('o00-new')).cards.map((c) => c.name)).toEqual(['Card o00-new']);
    expect((await searchCards('o00-old')).total).toBe(0);
  });

  it('drops it after a failed run too: the chunks that landed are real', async () => {
    await searchCards('card');
    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    failNext = 'died';
    await upd.run(noProgress).catch(() => {});

    expect(searchIndex.peek()).toBeUndefined();
    expect((await searchCards('o00-new')).total).toBe(1);
  });
});

describe('a prices-only run', () => {
  it('taken while card chunks are owed leaves them owed and the version alone', async () => {
    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    await upd.prices!.run(noProgress);

    expect(requests).toHaveLength(1);
    expect(keys(requests[0]!)).toEqual([]);
    expect(requests[0]!.stampVersion).toBe(false);
    expect(await getSetting('cardDbVersion')).toBe('data-1');

    // The card data is still on offer, now without the prices.
    const after = await checkForBackgroundUpdate(true);
    expect(after.kind).toBe('card-data');
    if (after.kind !== 'card-data') return;
    expect(after.prices).toBeUndefined();
    await after.run(noProgress);
    expect(keys(requests[1]!)).toEqual(['oracle/00', 'printings/00']);
    expect(requests[1]!.prices).toBeNull();
  });

  it('keeps the search index: no card changed', async () => {
    await searchCards('card');
    const before = searchIndex.peek();
    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    await upd.prices!.run(noProgress);
    expect(searchIndex.peek()).toBe(before);
  });

  it('asked for from two screens at once is one price file, and both hear it landed', async () => {
    const release = holdWorker();
    const both = Promise.all([refreshPricesNow(), refreshPricesNow()]);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    release();

    expect(await both).toEqual([true, true]);
    expect(requests).toHaveLength(1);
    expect(await refreshPricesNow()).toBe(false);
  });

  it('for a trade waits behind a card-data run and then has nothing left to fetch', async () => {
    const upd = await checkForBackgroundUpdate(true);
    if (upd.kind !== 'card-data') throw new Error('expected card data');
    const release = holdWorker();
    const background = upd.run(noProgress);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const trade = refreshPricesNow();
    release();

    await background;
    expect(await trade).toBe(true);
    expect(requests).toHaveLength(1);
  });
});

describe('the first install', () => {
  it('resumed with every piece on disk still runs, to stamp the version', async () => {
    // Interrupted after the last chunk and the prices, before the stamp.
    served = { ...SERVED, chunks: { oracle: [chunk('00', 'o00-old'), chunk('01', 'o01-same')], printings: [chunk('00', 'p00-old')] }, prices: prices('prices-old') };
    await db.settings.delete('cardDbVersion');
    expect(await hasUsableLocalDb()).toBe(false);

    // The shared manifest is a minute old at most; ask past it.
    await checkForBackgroundUpdate(true);
    const plan = await prepareInitialDownload();
    expect(plan.kind).toBe('download');
    if (plan.kind !== 'download') return;
    expect(plan.sizeBytes).toBe(0);
    expect(plan.resuming).toBe(true);
    await plan.run(noProgress);

    expect(requests).toHaveLength(1);
    expect(keys(requests[0]!)).toEqual([]);
    expect(requests[0]!.prices).toBeNull();
    expect(await hasUsableLocalDb()).toBe(true);
  });

  it('takes everything when the tables are empty, whatever the bookkeeping says', async () => {
    await changeInstalled(async (touching) => {
      touching('cards');
      await Promise.all([db.oracleCards.clear(), db.printings.clear()]);
    });
    await checkForBackgroundUpdate(true);
    const plan = await prepareInitialDownload();
    if (plan.kind !== 'download') throw new Error('expected a download');
    expect(plan.resuming).toBe(false);
    expect(plan.sizeBytes).toBe(3300);
    await plan.run(noProgress);
    expect(keys(requests[0]!)).toEqual(['oracle/00', 'oracle/01', 'printings/00']);
  });
});
