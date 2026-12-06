import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '../src/account/api.js';
import { ApiError, apiErrorText } from '../src/account/api.js';
import { decodeManifest } from '../src/cardDb/manifest.js';
import { Malformed } from '../src/util/decode.js';

// The accounts API through its real interface, with only `fetch` replaced.
// Each endpoint gets the reply the server really sends (it must come through
// typed and intact) and a handful of wrong ones (each must reject with the one
// "unreadable reply" ApiError, at the fetch, so no screen ever renders it).

function reply(body: unknown, status = 200): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(text, { status })),
  );
}

afterEach(() => vi.unstubAllGlobals());

const UNREADABLE = 'The server sent a reply this app could not read. Try again, or update the app.';

async function expectUnreadable(call: () => Promise<unknown>, body: unknown): Promise<ApiError> {
  reply(body);
  const err = await call().then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, `accepted ${JSON.stringify(body)}`).toBeInstanceOf(ApiError);
  const apiErr = err as ApiError;
  expect(apiErr.status).toBe(200);
  expect(apiErr.malformed).toBeTruthy();
  expect(apiErrorText(apiErr)).toBe(UNREADABLE);
  return apiErr;
}

const jobIdle = { running: false, lastRunAt: null, lastResult: null, lastError: null };
const overview = {
  server: {
    now: 2,
    startedAt: 1,
    nodeVersion: 'v22.0.0',
    rssBytes: 1,
    heapUsedBytes: 1,
    accountsDbBytes: 1,
    pricesDbBytes: 1,
    registrationOpen: true,
    admins: ['urza'],
  },
  accounts: {
    total: 1,
    newLast7d: 1,
    newLast30d: 1,
    activeLast7d: 1,
    users: [
      {
        username: 'urza',
        createdAt: 1,
        lastSeen: null,
        tokens: 1,
        devices: 1,
        rows: 10,
        bytes: 100,
        seq: 3,
        tradelistCount: 0,
        wishlistCount: 0,
        listsUpdatedAt: null,
        admin: true,
      },
    ],
  },
  live: { sessions: { waiting: 1 }, transfers: 0, syncSubscribers: { users: 1, sockets: 2 }, counters: { created: 4 } },
  archive: {
    lastDay: '2026-12-05',
    printings: 9,
    job: { running: false, lastRunAt: 5, lastResult: 'appended', lastError: null },
    monthly: { printings: 3, imported: '', job: jobIdle },
    backfill: { done: '', attempts: 0 },
  },
};

const tradeLine = { oracleId: 'o1', scryfallId: 's1', name: 'Black Lotus', quantity: 1, condition: 'NM', finish: 'nonfoil', lang: 'en' };
const profile = { avatar: null, favoriteCards: [], favoriteDecks: [] };

/** Every call, the reply the server sends for it, and replies it must refuse. */
const ENDPOINTS: { name: string; call: () => Promise<unknown>; good: unknown; bad: unknown[] }[] = [
  {
    name: 'register',
    call: () => api.register('urza', 'powerstone', 'invite'),
    good: { token: 't', username: 'urza' },
    bad: [null, [], {}, { token: 't' }, { token: 5, username: 'urza' }, { token: '', username: 'urza' }],
  },
  {
    name: 'login',
    call: () => api.login('urza', 'powerstone'),
    good: { token: 't', username: 'urza' },
    bad: [{ username: 'urza' }, 'ok'],
  },
  { name: 'logout', call: () => api.logout('t'), good: { ok: true }, bad: [{}, { ok: 'yes' }, null] },
  { name: 'deleteAccount', call: () => api.deleteAccount('t'), good: { ok: true }, bad: [{}, 7] },
  {
    name: 'me',
    call: () => api.me('t'),
    good: { username: 'urza', sync: { seq: 4, usage: { rows: 2, bytes: 90 } } },
    bad: [{}, { username: 'urza', sync: { seq: '4' } }, { username: 'urza', sync: { seq: 4, usage: { rows: 2 } } }, { username: 'urza', sync: 4 }],
  },
  {
    name: 'sync',
    call: () => api.sync('t', { clientId: 'c', cursor: 0, changes: [] }),
    good: { cursor: 2, changes: [{ tbl: 'collection', rowId: 'e1', updatedAt: 1000, row: { id: 'e1' }, seq: 2 }] },
    bad: [
      {},
      { cursor: 2 },
      { cursor: '2', changes: [] },
      { cursor: 2, changes: {} },
      { cursor: 2, changes: [null] },
      { cursor: 2, changes: [{ tbl: 'collection', updatedAt: 1000, row: {} }] },
      { cursor: 2, changes: [{ tbl: 'collection', rowId: 'e1', updatedAt: '1000', row: {} }] },
      { cursor: 2, changes: [{ rowId: 'e1', updatedAt: 1000, row: {} }] },
    ],
  },
  {
    name: 'listUsers',
    call: () => api.listUsers('t'),
    good: { users: [{ username: 'urza', updatedAt: 1, tradelistCount: 2, wishlistCount: 3, avatar: null }] },
    bad: [{}, { users: 'none' }, { users: [{ username: 'urza' }] }, { users: [null] }],
  },
  {
    name: 'getUserLists',
    call: () => api.getUserLists('t', 'urza'),
    good: { username: 'urza', updatedAt: 1, tradelist: [tradeLine], wishlist: [] },
    bad: [{}, { username: 'urza', updatedAt: 1, wishlist: [] }, { username: 'urza', updatedAt: 1, tradelist: {}, wishlist: [] }],
  },
  {
    name: 'getUserProfile',
    call: () => api.getUserProfile('t', 'urza'),
    good: { username: 'urza', updatedAt: 0, profile },
    bad: [{}, { username: 'urza', updatedAt: 0 }, { username: 'urza', updatedAt: 0, profile: 'none' }, { username: 'urza', profile }],
  },
  {
    name: 'getUserDeck',
    call: () => api.getUserDeck('t', 'urza', 'd1'),
    good: { username: 'urza', name: 'Tron', format: 'modern', updatedAt: 1, lines: [{ oracleId: 'o1', quantity: 4, board: 'main' }] },
    bad: [{}, { username: 'urza', name: 'Tron', format: 'modern', updatedAt: 1 }, { username: 'urza', format: 'modern', updatedAt: 1, lines: [] }],
  },
  {
    name: 'putProfile',
    call: () => api.putProfile('t', profile),
    good: { updatedAt: 5 },
    bad: [{}, { updatedAt: null }, []],
  },
  {
    name: 'getMatches',
    call: () => api.getMatches('t'),
    good: { matches: [{ username: 'mishra', updatedAt: 1, theyWant: [{ oracleId: 'o1', name: 'Black Lotus' }], iWant: [], signature: 'abc' }] },
    bad: [
      {},
      { matches: [{ username: 'mishra', updatedAt: 1, iWant: [], signature: 'abc' }] },
      { matches: [{ username: 'mishra', updatedAt: 1, theyWant: [{ oracleId: 'o1' }], iWant: [], signature: 'abc' }] },
      { matches: [{ username: 'mishra', updatedAt: 1, theyWant: [], iWant: [] }] },
    ],
  },
  {
    name: 'getPrices',
    call: () => api.getPrices('t', 's1'),
    good: { scryfallId: 's1', startDay: '2026-07-18', eur: [100, null], usd: [120, 125] },
    bad: [{}, { scryfallId: 's1', startDay: 'yesterday', eur: [], usd: [] }, { scryfallId: 's1', startDay: '2026-07-18', eur: [] }, { startDay: '2026-07-18', eur: [], usd: [] }],
  },
  {
    name: 'adminOverview',
    call: () => api.adminOverview('t'),
    good: overview,
    bad: [
      {},
      { ...overview, server: undefined },
      { ...overview, accounts: { ...overview.accounts, users: [{ username: 'urza' }] } },
      { ...overview, live: { ...overview.live, sessions: { waiting: 'one' } } },
      { ...overview, archive: { ...overview.archive, job: { ...jobIdle, running: 'no' } } },
    ],
  },
  {
    name: 'adminRunJob',
    call: () => api.adminRunJob('t', 'archive'),
    good: { job: 'archive', result: 'appended' },
    bad: [{}, { job: 'coffee', result: 'brewed' }, { job: 'archive' }],
  },
  {
    name: 'adminRevokeTokens',
    call: () => api.adminRevokeTokens('t', 'mishra'),
    good: { ok: true, revoked: 2 },
    bad: [{ ok: true }, { ok: true, revoked: 'two' }],
  },
  { name: 'adminDeleteUser', call: () => api.adminDeleteUser('t', 'mishra'), good: { ok: true }, bad: [{}, null] },
];

describe('every endpoint decodes its reply', () => {
  for (const e of ENDPOINTS) {
    it(`${e.name}: the server's reply comes through`, async () => {
      reply(e.good);
      await expect(e.call()).resolves.toEqual(e.good);
    });

    it(`${e.name}: a malformed reply is the unreadable-reply error`, async () => {
      for (const body of e.bad) await expectUnreadable(e.call, body);
    });

    it(`${e.name}: a page that is not JSON is the same error`, async () => {
      const err = await expectUnreadable(e.call, '<!DOCTYPE html><title>Hotel Wi-Fi</title>');
      expect(err.malformed).toBe('not JSON');
    });
  }
});

describe('what a decoder keeps and drops', () => {
  it('names the field that was wrong', async () => {
    const err = await expectUnreadable(() => api.sync('t', { clientId: 'c', cursor: 0, changes: [] }), {
      cursor: 2,
      changes: [{ tbl: 'collection', rowId: 'e1', updatedAt: 1 }, { tbl: 'collection', updatedAt: 1 }],
    });
    expect(err.malformed).toBe('changes[1].rowId: expected a string');
  });

  it('drops keys this build does not know', async () => {
    reply({ token: 't', username: 'urza', surprise: { nested: true } });
    expect(await api.login('urza', 'powerstone')).toEqual({ token: 't', username: 'urza' });
  });

  it('me: an older server without sync state, and admin only when it is exactly true', async () => {
    reply({ username: 'urza' });
    expect(await api.me('t')).toEqual({ username: 'urza' });
    reply({ username: 'urza', sync: { seq: 0 }, admin: 'yes' });
    expect(await api.me('t')).toEqual({ username: 'urza', sync: { seq: 0 } });
    reply({ username: 'urza', admin: true });
    expect(await api.me('t')).toEqual({ username: 'urza', admin: true });
  });

  it('sync: keeps a change for a table this build does not know, so the engine can stop short of it', async () => {
    reply({
      cursor: 9,
      hasMore: true,
      resync: false,
      changes: [
        { tbl: 'planeswalkerLoyalty', rowId: 'x', updatedAt: 5, row: { id: 'x' }, seq: 8 },
        { tbl: 'collection', rowId: 'gone', updatedAt: 6, deleted: true, seq: 9 },
        // A server older than v0.135.5 sends no seq.
        { tbl: 'decks', rowId: 'd1', updatedAt: 7, row: { id: 'd1' } },
      ],
    });
    expect(await api.sync('t', { clientId: 'c', cursor: 0, changes: [] })).toEqual({
      cursor: 9,
      hasMore: true,
      changes: [
        { tbl: 'planeswalkerLoyalty', rowId: 'x', updatedAt: 5, row: { id: 'x' }, seq: 8 },
        { tbl: 'collection', rowId: 'gone', updatedAt: 6, deleted: true, seq: 9 },
        { tbl: 'decks', rowId: 'd1', updatedAt: 7, row: { id: 'd1' } },
      ],
    });
  });

  it("lists: another user's bad line is dropped, the rest of the list stands", async () => {
    reply({
      username: 'mishra',
      updatedAt: 1,
      tradelist: [tradeLine, { name: 'no ids' }, 'junk', { ...tradeLine, scryfallId: 's2', condition: 'chewed', quantity: -3 }],
      wishlist: [{ oracleId: 'o9', name: 'Mox Jet', quantity: 1, finish: 'holographic' }],
    });
    const lists = (await api.getUserLists('t', 'mishra')) as { tradelist: unknown[]; wishlist: unknown[] };
    expect(lists.tradelist).toEqual([tradeLine, { ...tradeLine, scryfallId: 's2', condition: 'NM', quantity: 1 }]);
    expect(lists.wishlist).toEqual([{ oracleId: 'o9', scryfallId: null, name: 'Mox Jet', quantity: 1 }]);
  });

  it("profile and users: another user's profile content is sanitized, not trusted", async () => {
    reply({
      username: 'mishra',
      updatedAt: 3,
      profile: { avatar: { scryfallId: 's1', x: 7, y: 0.5, zoom: 99 }, favoriteCards: [{ oracleId: 'o1' }, 5], favoriteDecks: 'all of them' },
    });
    expect((await api.getUserProfile('t', 'mishra')).profile).toEqual({
      avatar: { scryfallId: 's1', x: 1, y: 0.5, zoom: 8 },
      favoriteCards: [],
      favoriteDecks: [],
    });
    reply({ users: [{ username: 'mishra', updatedAt: 1, tradelistCount: 0, wishlistCount: 0, avatar: { zoom: 'in' } }] });
    expect((await api.listUsers('t')).users[0]!.avatar).toBeNull();
  });

  it('deck: text is clamped and bad lines dropped', async () => {
    reply({
      username: 'mishra',
      name: 'x'.repeat(200),
      format: 'modern',
      description: '',
      updatedAt: 1,
      lines: [{ oracleId: 'o1', quantity: 4, board: 'side' }, { quantity: 4 }, { oracleId: 'o2', quantity: 1, board: 'exile' }],
    });
    const deck = await api.getUserDeck('t', 'mishra', 'd1');
    expect(deck.name).toHaveLength(80);
    expect(deck.description).toBeUndefined();
    expect(deck.lines).toEqual([
      { oracleId: 'o1', quantity: 4, board: 'side' },
      { oracleId: 'o2', quantity: 1, board: 'main' },
    ]);
  });

  it('prices: junk cells read as no reading, optional lanes are optional', async () => {
    reply({
      scryfallId: 's1',
      startDay: '2026-07-18',
      eur: [100.4, '200', -5, null],
      usd: [1, 2, 3, 4],
      eurFoil: [900],
      usdFoil: 'none',
      monthly: { startMonth: '2021-11', eur: [50, 'x'], usd: 7 },
    });
    expect(await api.getPrices('t', 's1')).toEqual({
      scryfallId: 's1',
      startDay: '2026-07-18',
      eur: [100, null, null, null],
      usd: [1, 2, 3, 4],
      eurFoil: [900],
      monthly: { startMonth: '2021-11', eur: [50, null] },
    });
    // A monthly block that cannot be read costs the monthly history, not the reply.
    reply({ scryfallId: 's1', startDay: '2026-07-18', eur: [], usd: [], monthly: { startMonth: 'last year' } });
    expect(await api.getPrices('t', 's1')).toEqual({ scryfallId: 's1', startDay: '2026-07-18', eur: [], usd: [] });
  });
});

describe('failures that are not a bad reply', () => {
  it('a non-2xx reply carries the server code and message', async () => {
    reply({ error: 'invalid_credentials', message: 'Wrong username or password.' }, 401);
    const err = (await api.login('urza', 'nope').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.malformed).toBeNull();
    expect(err.body).toEqual({ error: 'invalid_credentials', message: 'Wrong username or password.' });
    expect(apiErrorText(err)).toBe('Wrong username or password.');
  });

  it('a code this build does not know reads as server_error and keeps the message', async () => {
    // Fastify's own refusal, which never went through the server's `fail`.
    reply({ statusCode: 413, code: 'FST_ERR_CTP_BODY_TOO_LARGE', error: 'Payload Too Large', message: 'Request body is too large' }, 413);
    const err = (await api.me('t').catch((e: unknown) => e)) as ApiError;
    expect(err.body).toEqual({ error: 'server_error', message: 'Request body is too large' });
    reply({ error: 'toString', message: 'nice try' }, 400);
    expect(((await api.me('t').catch((e: unknown) => e)) as ApiError).body?.error).toBe('server_error');
  });

  it('an error page that is not ours has no body', async () => {
    for (const body of ['<html>502 Bad Gateway</html>', '"down"', '{"message": 5}', '[]']) {
      reply(body, 502);
      const err = (await api.me('t').catch((e: unknown) => e)) as ApiError;
      expect(err.status).toBe(502);
      expect(err.body).toBeNull();
      expect(apiErrorText(err)).toBe('Something went wrong on the server. Try again later.');
    }
  });

  it('no connection is status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const err = (await api.me('t').catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(0);
    expect(apiErrorText(err)).toBe('Could not reach the server. Check your connection and try again.');
  });
});

describe('decodeManifest', () => {
  const meta = (url: string) => ({ url, bytes: 10, sha256: 'ab', count: 3 });
  const manifest = {
    cardDbVersion: '2026-12-05T22:00:00.000+00:00',
    latestAppVersion: '0.202.5',
    pricesUpdatedAt: '2026-12-05T22:00:00.000+00:00',
    v2: {
      dataVersion: 'dv',
      chunks: {
        oracle: [{ key: '00', ...meta('oracle-slim.00.json.gz') }],
        printings: [{ key: '00', ...meta('printings-slim.00.json.gz') }],
      },
      prices: meta('prices.json.gz'),
      sealed: meta('sealed.json.gz'),
      tags: meta('tags.json.gz'),
    },
  };

  it('accepts what the pipeline writes and drops what this build does not read', () => {
    const legacy = { artifacts: { oracle: meta('oracle-slim.json.gz'), printings: meta('printings-slim.json.gz') } };
    expect(decodeManifest({ ...manifest, ...legacy, futureField: 1 })).toEqual(manifest);
  });

  it('accepts a manifest from before the chunked scheme', () => {
    const { v2: _v2, ...old } = manifest;
    expect(decodeManifest(old)).toEqual(old);
  });

  it('leaves out an optional artifact it cannot read and keeps the card data', () => {
    const got = decodeManifest({ ...manifest, v2: { ...manifest.v2, sealed: { url: 'sealed.json.gz' }, tags: null, sets: 'soon' } });
    expect(got.v2).toEqual({ dataVersion: 'dv', chunks: manifest.v2.chunks, prices: manifest.v2.prices });
  });

  it('refuses a manifest that cannot describe the card data', () => {
    const bad: unknown[] = [
      null,
      'manifest',
      [],
      {},
      { ...manifest, latestAppVersion: undefined },
      { ...manifest, v2: 'two' },
      { ...manifest, v2: { ...manifest.v2, prices: undefined } },
      { ...manifest, v2: { ...manifest.v2, chunks: { oracle: [] } } },
      { ...manifest, v2: { ...manifest.v2, chunks: { ...manifest.v2.chunks, oracle: [meta('no-key.json.gz')] } } },
      { ...manifest, v2: { ...manifest.v2, prices: { ...meta('prices.json.gz'), bytes: '10' } } },
    ];
    for (const raw of bad) expect(() => decodeManifest(raw), JSON.stringify(raw)).toThrow(Malformed);
  });
});
