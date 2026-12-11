import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_TABLES, type CollectionEntry, type SyncChange } from '@mtg/shared';
import { sampleRows } from '../../shared/test/sampleRows.js';
import { db, USER_DATA_TABLES, userTable } from '../src/db/schema.js';
import { getSetting, setSetting } from '../src/db/settings.js';
import { stagePut } from '../src/sync/outbox.js';
import {
  adoptLegacyLink,
  caughtUp,
  endSession,
  getSyncState,
  joinAccount,
  linkOf,
  planJoin,
  readLink,
  type SyncState,
} from '../src/account/link.js';

// The account link (account/link.ts) and the flows that move it
// (account/session.ts), with the real sync engine in between and a server
// stood in for at `fetch`. What these pin:
//
//   - the sign-in decision table, and that a sign-in which fails at any step
//     leaves the device exactly as it was, signed out;
//   - that wiping this device's data forgets the cursor, so the next sign-in
//     brings the account back instead of resuming on nothing;
//   - that a token the server refuses ends the session.

// account/config.ts reads the API address when it is first imported.
vi.stubEnv('VITE_API_URL', 'https://api.test/api');
// The engine asks whether the device is online; Node's navigator cannot say.
vi.stubGlobal('navigator', { onLine: true, userAgent: 'node' });

const { signIn, signUp, signOut, confirmReplaceWithAccount, deleteAccount } = await import('../src/account/session.js');
const { syncNow, getSyncStatusSnapshot } = await import('../src/sync/engine.js');
const { deleteAllUserData, replaceAllUserData } = await import('../src/db/dataAccess.js');

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---- the server -----------------------------------------------------------

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

type ServerRow = SyncChange & { seq: number };

const server = {
  seq: 0,
  rows: new Map<string, ServerRow>(),
  /** Tokens the server still accepts. */
  tokens: new Set<string>(),
  issued: 0,
  /** Paths whose next call fails as if the connection dropped. */
  dropNext: new Set<string>(),
  /** Set to hold every sync reply until the test lets go. */
  hold: null as Promise<void> | null,
  /** `METHOD /path` of every request, in order. */
  calls: [] as string[],
};

const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

vi.stubGlobal(
  'fetch',
  vi.fn(async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const path = new URL(url).pathname.replace(/^\/api/, '');
    server.calls.push(`${init.method ?? 'GET'} ${path}`);
    if (server.dropNext.delete(path)) throw new TypeError('connection dropped');
    const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (path === '/login' || path === '/register') {
      const token = `token-${++server.issued}`;
      server.tokens.add(token);
      return reply(200, { token, username: body.username });
    }
    const token = init.headers?.authorization?.replace('Bearer ', '') ?? '';
    if (!server.tokens.has(token)) return reply(401, { error: 'unauthorized', message: 'Sign in first.' });

    if (path === '/me') return reply(200, { username: 'ajani', sync: { seq: server.seq } });
    if (path === '/logout') {
      server.tokens.delete(token);
      return reply(200, { ok: true });
    }
    if (path === '/account') {
      server.tokens.clear();
      server.rows.clear();
      server.seq = 0;
      return reply(200, { ok: true });
    }
    if (path === '/sync') {
      if (server.hold) await server.hold;
      const pushed = new Set<string>();
      for (const c of body.changes as SyncChange[]) {
        const key = `${c.tbl}:${c.rowId}`;
        pushed.add(key);
        server.rows.set(key, { ...c, seq: ++server.seq });
      }
      const cursor = body.cursor as number;
      // Everything this device has not seen; never an echo of what it just pushed.
      const changes = [...server.rows.entries()].filter(([key, r]) => r.seq > cursor && !pushed.has(key)).map(([, r]) => r);
      return reply(200, { cursor: server.seq, changes });
    }
    return reply(404, { error: 'not_found', message: 'No such route.' });
  }),
);

/** Another device put these on the account. */
function onServer(...rows: CollectionEntry[]): void {
  for (const row of rows) {
    server.rows.set(`collection:${row.id}`, { tbl: 'collection', rowId: row.id, updatedAt: row.updatedAt, row, seq: ++server.seq });
  }
}

const syncCalls = () => server.calls.filter((c) => c === 'POST /sync').length;

// ---- this device ----------------------------------------------------------

const entry = (id: string, over: Partial<CollectionEntry> = {}): CollectionEntry => ({
  id,
  oracleId: `o-${id}`,
  scryfallId: `s-${id}`,
  condition: 'NM',
  finish: 'nonfoil',
  lang: 'en',
  quantity: 1,
  quantityForTrade: 0,
  createdAt: 1000,
  updatedAt: 1000,
  ...over,
});

/** Rows this device holds from before it had an account. */
const onDevice = (...rows: CollectionEntry[]) => db.collection.bulkPut(rows);

/** An edit made through the app: the row and its outbox entry. */
async function edit(row: CollectionEntry): Promise<void> {
  await db.transaction('rw', [db.collection, db.outbox], async () => {
    await db.collection.put(row);
    await stagePut('collection', row);
  });
}

const ids = async () => (await db.collection.toArray()).map((r) => r.id).sort();
const phase = async () => (await readLink()).phase;

/**
 * Sync until `check` holds. The flows start a sync of their own behind the
 * caller's back, and one in flight makes a second call return at once, so this
 * asks again until the state is the one expected.
 */
async function syncUntil(check: () => unknown): Promise<void> {
  await vi.waitFor(
    async () => {
      await syncNow();
      await check();
    },
    { timeout: 3000, interval: 10 },
  );
}

const ME = 'ajani';

beforeEach(async () => {
  // Let a sync the previous test started finish before its data goes.
  await vi.waitFor(() => expect(getSyncStatusSnapshot().phase).not.toBe('syncing'));
  await Promise.all([...USER_DATA_TABLES, db.outbox, db.settings].map((t) => t.clear()));
  server.seq = 0;
  server.rows.clear();
  server.tokens.clear();
  server.dropNext.clear();
  server.hold = null;
  server.calls = [];
});

afterEach(() => {
  server.hold = null;
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe('planJoin', () => {
  const prior = (over: Partial<SyncState> = {}): SyncState => ({ clientId: 'c', account: ME, cursor: 40, ...over });
  const plan = (over: Partial<Parameters<typeof planJoin>[0]>) =>
    planJoin({ username: ME, prior: undefined, serverSeq: 0, localRows: 0, ...over });

  it.each([
    ['an empty account and an empty device', {}, 'seed'],
    ['an empty account and a device with data', { localRows: 12 }, 'seed'],
    ['an account with data and an empty device', { serverSeq: 40 }, 'pull'],
    ['data on both sides', { serverSeq: 40, localRows: 12 }, 'decide'],
    ['the same account, synced before', { prior: prior(), serverSeq: 40, localRows: 12 }, 'resume'],
    ['the same account, and the server has moved on', { prior: prior(), serverSeq: 55, localRows: 12 }, 'resume'],
    ['the same account on an emptied device that kept its cursor', { prior: prior(), serverSeq: 40 }, 'resume'],
    ['another account was here before', { prior: prior({ account: 'tezzeret' }), serverSeq: 40, localRows: 12 }, 'decide'],
    ['a cursor that never moved', { prior: prior({ cursor: 0 }), serverSeq: 40, localRows: 12 }, 'decide'],
    ['a server that went back in time', { prior: prior(), serverSeq: 30, localRows: 12 }, 'decide'],
    ['a server that was reset', { prior: prior(), serverSeq: 0, localRows: 12 }, 'seed'],
    ['no cursor after a wipe', { prior: undefined, serverSeq: 40 }, 'pull'],
  ] as const)('%s: %s', (_what, input, expected) => {
    expect(plan(input)).toBe(expected);
  });
});

describe('linkOf', () => {
  const state: SyncState = { clientId: 'c', account: ME, cursor: 40 };

  it('reads the stored phase', () => {
    for (const p of ['deciding', 'seeding', 'pulling', 'ready'] as const) {
      expect(linkOf({ token: 't', username: ME, phase: p }, state, undefined)).toEqual({
        phase: p,
        session: { token: 't', username: ME },
        ended: null,
      });
    }
  });

  it('is signed out without a session row, with the note if one was left', () => {
    expect(linkOf(undefined, state, undefined)).toEqual({ phase: 'none', session: null, ended: null });
    const ended = { username: ME, at: 5, why: 'refused' };
    expect(linkOf(undefined, state, ended)).toEqual({ phase: 'none', session: null, ended });
    expect(linkOf(undefined, state, { username: 7 }).ended).toBeNull();
  });

  it('reads a row from before the phase was stored as joined only when the cursor is its own', () => {
    const legacy = { token: 't', username: ME };
    expect(linkOf(legacy, state, undefined).phase).toBe('ready');
    // No cursor, or another account's: a pending decision or a sign-in cut
    // short, and the row cannot say which. Not trusted with "replace".
    for (const other of [undefined, { ...state, account: 'tezzeret' }]) {
      const link = linkOf(legacy, other, undefined);
      expect(link.phase).toBe('none');
      expect(link.session).toBeNull();
      expect(link.ended).toMatchObject({ username: ME, why: 'unfinished' });
    }
  });

  it('does not take a malformed row for a session', () => {
    for (const row of [null, 'ajani', {}, { token: 't' }, { token: '', username: ME, phase: 'ready' }, { token: 7, username: ME }]) {
      expect(linkOf(row, state, undefined).phase).toBe('none');
    }
    expect(linkOf({ token: 't', username: ME, phase: 'attacking' }, undefined, undefined).phase).toBe('none');
  });
});

describe('signing in', () => {
  it('seeds an empty account from this device, and is ready once it is all up', async () => {
    await onDevice(entry('bolt'), entry('shock'));
    const hold = deferred();
    server.hold = hold.promise;

    expect(await signIn(ME, 'pw')).toBe('seeded');
    // Joined, and the whole device is staged: nothing has reached the server.
    expect(await phase()).toBe('seeding');
    expect(await db.outbox.count()).toBe(2);
    expect(await getSyncState()).toMatchObject({ account: ME, cursor: 0 });
    expect(server.rows.size).toBe(0);

    hold.resolve();
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect([...server.rows.keys()].sort()).toEqual(['collection:bolt', 'collection:shock']);
    expect(await db.outbox.count()).toBe(0);
    expect((await getSyncState())!.cursor).toBe(2);
  });

  it('pulls the account onto an empty device, and is ready once it is all down', async () => {
    onServer(entry('bolt'), entry('shock'));
    // Leftovers from before: on an empty device nothing local is owed to the account.
    await db.outbox.put({ tbl: 'collection', rowId: 'gone', updatedAt: 1, deleted: true });
    const hold = deferred();
    server.hold = hold.promise;

    expect(await signIn(ME, 'pw')).toBe('pulled');
    expect(await phase()).toBe('pulling');
    expect(await db.outbox.count()).toBe(0);
    expect(await ids()).toEqual([]);

    hold.resolve();
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect(await ids()).toEqual(['bolt', 'shock']);
    expect(server.rows.size).toBe(2);
  });

  it('asks before replacing a device that has data with an account that has data', async () => {
    onServer(entry('bolt'));
    await onDevice(entry('shock'));

    expect(await signIn(ME, 'pw')).toBe('confirm_replace');
    expect(await phase()).toBe('deciding');
    // Signed in for everything that needs the token, but nothing syncs.
    expect((await readLink()).session).toMatchObject({ username: ME, token: expect.stringMatching(/^token-/) });
    expect(await getSyncState()).toBeUndefined();
    await syncNow();
    expect(syncCalls()).toBe(0);
    expect(await ids()).toEqual(['shock']);

    await confirmReplaceWithAccount();
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect(await ids()).toEqual(['bolt']);
    // The replaced rows were wiped, not deleted: the account never hears of them.
    expect([...server.rows.keys()]).toEqual(['collection:bolt']);
  });

  // A pull empties the outbox, so whatever the device held before it would
  // never reach the account. The count once named five of the nine tables: a
  // device holding only folders, card rules or history pulled without a word.
  it.each([...SYNC_TABLES])('asks first when all the device holds is a row of %s', async (tbl) => {
    onServer(entry('bolt'));
    await userTable(tbl).bulkAdd(sampleRows(tbl).slice(0, 1) as never[]);

    expect(await signIn(ME, 'pw')).toBe('confirm_replace');
    expect(await phase()).toBe('deciding');
    expect(await userTable(tbl).count()).toBe(1);
    expect(syncCalls()).toBe(0);
  });

  it('lets the user back out of the decision with everything as it was', async () => {
    onServer(entry('bolt'));
    await onDevice(entry('shock'));
    await signIn(ME, 'pw');

    await signOut();
    expect(await readLink()).toEqual({ phase: 'none', session: null, ended: null });
    expect(await ids()).toEqual(['shock']);
    await expect(confirmReplaceWithAccount()).rejects.toThrow(/nothing to confirm/);
    expect(await ids()).toEqual(['shock']);
  });

  it('resumes after a sign-out, and pushes what was edited meanwhile', async () => {
    await onDevice(entry('bolt'));
    await signIn(ME, 'pw');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    const cursor = (await getSyncState())!.cursor;

    await signOut();
    expect(await phase()).toBe('none');
    expect((await getSyncState())!.cursor).toBe(cursor);
    await edit(entry('shock', { updatedAt: 2000 }));

    expect(await signIn(ME, 'pw')).toBe('resumed');
    expect(await phase()).toBe('ready');
    await syncUntil(() => expect(server.rows.has('collection:shock')).toBe(true));
    expect(await ids()).toEqual(['bolt', 'shock']);
  });

  it('a new account is seeded by the device that made it', async () => {
    await onDevice(entry('bolt'));
    await signUp(ME, 'pw', 'invite');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect([...server.rows.keys()]).toEqual(['collection:bolt']);
  });

  it('deleting the account leaves nothing to resume', async () => {
    await onDevice(entry('bolt'));
    await signIn(ME, 'pw');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    await edit(entry('shock'));

    await deleteAccount();
    expect(await readLink()).toEqual({ phase: 'none', session: null, ended: null });
    expect(await getSyncState()).toBeUndefined();
    expect(await db.outbox.count()).toBe(0);
    expect(await ids()).toEqual(['bolt', 'shock']);
  });
});

describe('a sign-in cut short', () => {
  /** Everything a sign-in may write, as one value to compare before and after. */
  const footprint = async () => ({
    link: await readLink(),
    syncState: await getSyncState(),
    outbox: await db.outbox.toArray(),
    collection: await ids(),
  });

  /** Make the nth write to the settings table fail, the way a full disk would. */
  function failSettingsWrite(nth: number): void {
    const real = db.settings.put.bind(db.settings);
    let n = 0;
    vi.spyOn(db.settings, 'put').mockImplementation(((...args: Parameters<typeof real>) =>
      ++n === nth ? Promise.reject(new Error('disk full')) : real(...args)) as never);
  }

  // A device with data and an account that exists and is empty: the sign-in
  // seeds. Each step it takes is failed in turn.
  const STEPS: [string, () => void][] = [
    ['the password check', () => server.dropNext.add('/login')],
    ['asking what the account holds', () => server.dropNext.add('/me')],
    ['staging the seed', () => vi.spyOn(db.outbox, 'bulkPut').mockRejectedValueOnce(new Error('disk full'))],
    ['saving the cursor', () => failSettingsWrite(1)],
    ['saving the session', () => failSettingsWrite(2)],
  ];

  it.each(STEPS)('failing at %s leaves the device signed out and untouched', async (_step, fail) => {
    await onDevice(entry('bolt'), entry('shock'));
    await edit(entry('opt'));
    const before = await footprint();

    fail();
    await expect(signIn(ME, 'pw')).rejects.toThrow();
    expect(await footprint()).toEqual(before);
    // In particular: nothing is offering to replace this device's data.
    await expect(confirmReplaceWithAccount()).rejects.toThrow(/nothing to confirm/);
    await syncNow();
    expect(syncCalls()).toBe(0);
    expect(await ids()).toEqual(['bolt', 'opt', 'shock']);

    // And trying again simply works.
    vi.restoreAllMocks();
    expect(await signIn(ME, 'pw')).toBe('seeded');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect(server.rows.size).toBe(3);
  });

  it('a resume cut short keeps the cursor and the offline edits for the next try', async () => {
    await onDevice(entry('bolt'));
    await signIn(ME, 'pw');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    await signOut();
    await edit(entry('shock', { updatedAt: 2000 }));
    const before = await footprint();

    server.dropNext.add('/me');
    await expect(signIn(ME, 'pw')).rejects.toThrow();
    expect(await footprint()).toEqual(before);

    expect(await signIn(ME, 'pw')).toBe('resumed');
    await syncUntil(() => expect(server.rows.has('collection:shock')).toBe(true));
  });

  it('an account created but not joined says so, and signing in finishes the job', async () => {
    await onDevice(entry('bolt'));
    failSettingsWrite(1);
    await expect(signUp(ME, 'pw', 'invite')).rejects.toThrow(/created, but this device could not finish/);
    expect(await phase()).toBe('none');
    expect(await db.outbox.count()).toBe(0);

    vi.restoreAllMocks();
    expect(await signIn(ME, 'pw')).toBe('seeded');
    await syncUntil(() => expect(server.rows.has('collection:bolt')).toBe(true));
  });

  it('a replace that fails half way wipes nothing and is still waiting for the decision', async () => {
    onServer(entry('bolt'));
    await onDevice(entry('shock'));
    await signIn(ME, 'pw');

    failSettingsWrite(1);
    await expect(confirmReplaceWithAccount()).rejects.toThrow('disk full');
    expect(await phase()).toBe('deciding');
    expect(await ids()).toEqual(['shock']);
  });
});

describe('wiping this device', () => {
  async function joinedAndSignedOut(): Promise<void> {
    await onDevice(entry('bolt'), entry('shock'));
    await signIn(ME, 'pw');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    await signOut();
  }

  it('forgets the cursor, so signing in again brings the collection back', async () => {
    await joinedAndSignedOut();
    expect((await getSyncState())!.cursor).toBe(2);

    await deleteAllUserData();
    expect(await ids()).toEqual([]);
    expect(await getSyncState()).toBeUndefined();

    // Resuming here is the bug: an empty device at the account's cursor has
    // nothing to pull and believes it is in sync.
    expect(await signIn(ME, 'pw')).toBe('pulled');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    expect(await ids()).toEqual(['bolt', 'shock']);
    expect(server.rows.size).toBe(2);
    expect([...server.rows.values()].some((r) => r.deleted)).toBe(false);
  });

  it('a transfer from another device forgets it too: which side wins is asked, not assumed', async () => {
    await joinedAndSignedOut();
    const none = {
      collection: [], sealedItems: [], wishlist: [], decks: [], deckCards: [], deckFolders: [],
      deckBehaviors: [], trades: [], priceHistories: [], sealedPriceHistories: [], events: [],
    };
    await replaceAllUserData({ ...none, collection: [entry('opt')] });
    expect(await getSyncState()).toBeUndefined();

    expect(await signIn(ME, 'pw')).toBe('confirm_replace');
    expect(await phase()).toBe('deciding');
    expect(await ids()).toEqual(['opt']);
  });

  it('is refused while signed in, whatever the phase', async () => {
    onServer(entry('bolt'));
    await onDevice(entry('shock'));
    await signIn(ME, 'pw');
    expect(await phase()).toBe('deciding');
    const none = {
      collection: [], sealedItems: [], wishlist: [], decks: [], deckCards: [], deckFolders: [],
      deckBehaviors: [], trades: [], priceHistories: [], sealedPriceHistories: [], events: [],
    };
    await expect(replaceAllUserData(none)).rejects.toThrow(/Sign out/);
    expect(await ids()).toEqual(['shock']);
  });
});

describe('a token the server refuses', () => {
  async function ready(): Promise<string> {
    await onDevice(entry('bolt'));
    await signIn(ME, 'pw');
    await syncUntil(async () => expect(await phase()).toBe('ready'));
    return (await readLink()).session!.token;
  }

  it('ends the session, says so, and keeps what a sign-in needs to resume', async () => {
    const token = await ready();
    const cursor = (await getSyncState())!.cursor;
    server.tokens.delete(token); // signed out everywhere, an expired token, an admin revoke
    await edit(entry('shock', { updatedAt: 2000 }));

    await syncUntil(async () => expect(await phase()).toBe('none'));
    const link = await readLink();
    expect(link.session).toBeNull();
    expect(link.ended).toMatchObject({ username: ME, why: 'refused' });
    expect(await getSetting('accountSession')).toBeUndefined();
    expect(getSyncStatusSnapshot().phase).toBe('idle');
    expect((await getSyncState())!.cursor).toBe(cursor);
    expect(await db.outbox.count()).toBe(1);

    // Nothing keeps knocking with the dead token.
    const asked = syncCalls();
    await syncNow();
    expect(syncCalls()).toBe(asked);

    expect(await signIn(ME, 'pw')).toBe('resumed');
    expect((await readLink()).ended).toBeNull();
    await syncUntil(() => expect(server.rows.has('collection:shock')).toBe(true));
  });

  it('does not end a session that has since replaced it', async () => {
    const token = await ready();
    expect(await endSession('token-from-last-week')).toBe(false);
    expect(await phase()).toBe('ready');
    expect(await endSession(token)).toBe(true);
    expect(await phase()).toBe('none');
  });

  it('leaves no note when the user was signing out anyway', async () => {
    const token = await ready();
    server.tokens.delete(token);
    await signOut();
    // The refused logout and the sign-out race; either order ends the same.
    await vi.waitFor(async () => expect(await readLink()).toEqual({ phase: 'none', session: null, ended: null }));
  });
});

describe('the moves', () => {
  it('will not resume without a cursor of its own', async () => {
    await expect(joinAccount({ token: 't', username: ME }, 'resume')).rejects.toThrow(/No sync state/);
    await setSetting('syncState', { clientId: 'c', account: 'tezzeret', cursor: 9 });
    await expect(joinAccount({ token: 't', username: ME }, 'resume')).rejects.toThrow(/No sync state/);
    expect(await phase()).toBe('none');
  });

  it('keeps the device id across a new join', async () => {
    await setSetting('syncState', { clientId: 'this-phone', account: 'tezzeret', cursor: 9 });
    await joinAccount({ token: 't', username: ME }, 'pull');
    expect(await getSyncState()).toEqual({ clientId: 'this-phone', account: ME, cursor: 0 });
  });

  it('caught up ends a first seed or pull and nothing else', async () => {
    await joinAccount({ token: 't', username: ME }, 'seed');
    await caughtUp('tezzeret');
    expect(await phase()).toBe('seeding');
    await caughtUp(ME);
    expect(await phase()).toBe('ready');

    await setSetting('accountSession', { token: 't', username: ME, phase: 'deciding' });
    await caughtUp(ME);
    expect(await phase()).toBe('deciding');
  });
});

describe('a session row from an older build', () => {
  it('becomes ready when the device had joined', async () => {
    await setSetting('accountSession', { token: 't', username: ME });
    await setSetting('syncState', { clientId: 'c', account: ME, cursor: 40 });
    await adoptLegacyLink();
    expect(await getSetting('accountSession')).toEqual({ token: 't', username: ME, phase: 'ready' });
    expect(await getSyncState()).toEqual({ clientId: 'c', account: ME, cursor: 40 });
  });

  it('is signed out with a note when it had not: the old row cannot say a decision was pending', async () => {
    await onDevice(entry('bolt'));
    await setSetting('accountSession', { token: 't', username: ME });
    await adoptLegacyLink();
    expect(await getSetting('accountSession')).toBeUndefined();
    expect((await readLink()).ended).toMatchObject({ username: ME, why: 'unfinished' });
    expect(await ids()).toEqual(['bolt']);
  });

  it('is left alone once it has a phase', async () => {
    await setSetting('accountSession', { token: 't', username: ME, phase: 'deciding' });
    await adoptLegacyLink();
    expect(await phase()).toBe('deciding');
  });
});
