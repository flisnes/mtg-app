import { liveQuery } from 'dexie';
import {
  MAX_PUBLIC_LINES,
  PROTOCOL_VERSION,
  SYNC_MAX_PUSH,
  deckBehaviorId,
  type ServerMessage,
  type SyncChange,
  type SyncRequest,
  type SyncTable,
} from '@mtg/shared';
import * as api from '../account/api.js';
import { accountsEnabled } from '../account/config.js';
import {
  adoptLegacyLink,
  caughtUp,
  endSession,
  getSyncState,
  isJoined,
  readLink,
  saveSyncState,
  type AccountLink,
  type JoinedPhase,
} from '../account/link.js';
import { db } from '../db/schema.js';
import { readOwnTradelist, readOwnWishlist } from '../db/ownLists.js';
import { getSetting, setSetting } from '../db/settings.js';
import { tradeEnabled, tradeWsUrl } from '../trade/config.js';
import { sanitizeSyncedRow } from '../transfer/payload.js';
import { stagePutMany } from './outbox.js';

// The sync engine (sync plan, 2026-07-16). Drains the outbox to POST /api/sync
// and applies what comes back, last-write-wins per row. Runs whenever anything
// nudges it: app open, tab visible again, back online, a local mutation
// (outbox observer), or a live sync_notify from the server's WS feed. All
// entry points funnel through syncNow(), which serializes itself via the Web
// Locks API so two tabs never sync concurrently.
//
// Server rows are applied DIRECTLY to the Dexie tables — never through
// dataAccess — so they are not re-staged into the outbox or re-evented.

// Who is signed in, whether this device has joined the account, and the cursor
// row all live in account/link.ts. The engine runs while the link is joined
// (seeding, pulling or ready), writes its own cursor, and tells the link when a
// first seed or pull has caught up.

type Joined = AccountLink & { phase: JoinedPhase };

/** The joined link, if there is one and the cursor on record belongs to it. */
async function joinedLink(): Promise<Joined | null> {
  const link = await readLink();
  if (!isJoined(link)) return null;
  const state = await getSyncState();
  return state && state.account === link.session.username ? link : null;
}

// ---------------------------------------------------------------------------
// Status (for the header indicator): a tiny external store for React.
// ---------------------------------------------------------------------------

export interface SyncStatus {
  phase: 'idle' | 'syncing' | 'error';
  /** Last successful sync in this session (ms epoch), if any. */
  lastSyncAt: number | null;
  message?: string;
}

let status: SyncStatus = { phase: 'idle', lastSyncAt: null };
const statusListeners = new Set<() => void>();

function setStatus(next: SyncStatus): void {
  status = next;
  statusListeners.forEach((cb) => cb());
}

export function getSyncStatusSnapshot(): SyncStatus {
  return status;
}

export function subscribeSyncStatus(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
}

// ---------------------------------------------------------------------------
// Applying server changes
// ---------------------------------------------------------------------------

const TABLES = {
  collection: db.collection,
  sealedItems: db.sealedItems,
  wishlist: db.wishlist,
  decks: db.decks,
  deckCards: db.deckCards,
  deckFolders: db.deckFolders,
  deckBehaviors: db.deckBehaviors,
  trades: db.trades,
  events: db.events,
} as const;

/** A row's own LWW stamp (trades are immutable → completedAt). */
function stampOf(row: Record<string, unknown>): number {
  const v = row.updatedAt ?? row.completedAt ?? row.ts;
  return typeof v === 'number' ? v : 0;
}

/**
 * Apply a page of changes. Returns the sequence number of the first change it
 * could NOT apply (a table added after this build), or null when it applied
 * everything — the caller keeps its cursor below that seq so the row is still
 * waiting after the app updates. A server too old to send `seq` reports 0,
 * which reads as "don't advance at all".
 *
 * Before v0.135.5 an unknown table was skipped while the cursor moved on, so
 * boxes added on a phone could never reach a PC still running an older build
 * (the `syncTableAdditions` repair). Refusing to advance costs a re-pull of one
 * page per sync until that device updates, which it does on its next open.
 */
export async function applyServerChanges(changes: SyncChange[]): Promise<number | null> {
  if (!changes.length) return null;

  // Group per table, last change per row winning (the server sends one change
  // per row per page, but a buffered reseed concatenates pages and a row may
  // have moved on between them). Done outside the transaction: the write lock
  // below blocks every read of these tables on every screen, so it is held for
  // a handful of bulk operations per table, not three round trips per row. A
  // 2000-row page used to take seconds of lock time, and a reseed has dozens.
  let blockedFrom: number | null = null;
  const byTable = new Map<SyncTable, Map<string, SyncChange>>();
  for (const c of changes) {
    if (!TABLES[c.tbl]) {
      const seq = typeof c.seq === 'number' ? c.seq : 0;
      blockedFrom = blockedFrom === null ? seq : Math.min(blockedFrom, seq);
      continue;
    }
    let rows = byTable.get(c.tbl);
    if (!rows) byTable.set(c.tbl, (rows = new Map()));
    rows.set(c.rowId, c);
  }
  if (byTable.size === 0) return blockedFrom;

  await db.transaction('rw', [...Object.values(TABLES), db.outbox], async () => {
    for (const [tbl, rows] of byTable) {
      const table = TABLES[tbl] as (typeof TABLES)['collection'];
      const list = [...rows.values()];
      const ids = list.map((c) => c.rowId);
      const [pendings, locals] = await Promise.all([
        db.outbox.bulkGet(ids.map((id) => [tbl, id] as [string, string])),
        table.bulkGet(ids),
      ]);

      const puts: unknown[] = [];
      const deletes: string[] = [];
      const acked: [string, string][] = [];
      list.forEach((c, i) => {
        // A pending local change that is NEWER wins locally and will win on
        // the server too — skip the incoming row. Anything older is superseded.
        const pending = pendings[i];
        if (pending && pending.updatedAt > c.updatedAt) return;

        // Belt-and-braces LWW, applied to BOTH puts and deletes: a newer local
        // row (even one already acked, so with no pending outbox entry) must
        // not be clobbered by an older incoming change, tombstones included.
        const local = locals[i] as Record<string, unknown> | undefined;
        if (local && stampOf(local) > c.updatedAt) return;

        if (c.deleted) {
          deletes.push(c.rowId);
        } else {
          // Sanitize BEFORE dropping the pending entry: a corrupt/mismatched
          // row is skipped without discarding the valid local change it would
          // lose to.
          const row = sanitizeSyncedRow(c.tbl, c.row);
          if (!row || row.id !== c.rowId) return;
          puts.push(row);
        }
        // The incoming change was applied, so the pending local change (if
        // any) is now superseded and can be dropped.
        if (pending) acked.push([tbl, c.rowId]);
      });

      if (deletes.length) await table.bulkDelete(deletes);
      if (puts.length) await table.bulkPut(puts as never[]);
      if (acked.length) await db.outbox.bulkDelete(acked);
    }
  });
  return blockedFrom;
}

/**
 * Wipe this device's synced tables so the account can be re-pulled from scratch
 * (server answered `resync`: it pruned tombstones past our cursor, so we may be
 * holding rows deleted elsewhere and would never hear about it).
 *
 * Clears the tables DIRECTLY, never through dataAccess — a staged delete here
 * would push tombstones for every row and wipe the account itself. The push in
 * the same call was already applied server-side, so the outbox goes too and
 * everything comes back on the pull. Price histories are left alone: they are
 * local derived data and rebuilding them would lose real chart history.
 */
async function wipeForResync(): Promise<void> {
  await db.transaction('rw', [...Object.values(TABLES), db.outbox], async () => {
    await Promise.all([...Object.values(TABLES), db.outbox].map((t) => t.clear()));
  });
}

/** Drop pushed outbox entries — unless a newer local change replaced them mid-flight. */
export async function ackOutbox(pushed: SyncChange[]): Promise<void> {
  if (!pushed.length) return;
  await db.transaction('rw', db.outbox, async () => {
    for (const c of pushed) {
      const entry = await db.outbox.get([c.tbl, c.rowId]);
      if (entry && entry.updatedAt === c.updatedAt && !!entry.deleted === !!c.deleted) {
        await db.outbox.delete([c.tbl, c.rowId]);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// The sync loop
// ---------------------------------------------------------------------------

/**
 * How many changes a reseed may hold in memory before applying what it has.
 * Ten pages; a row is well under a kilobyte, so this is a few MB at most, and
 * an account that size still lands in a handful of writes rather than dozens.
 */
const RESEED_BUFFER_MAX = 20_000;

let retryTimer: ReturnType<typeof setTimeout> | undefined;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
/** Fallback mutex for browsers without the Web Locks API. */
let runningFallback = false;

async function withSyncLock<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('mtg-sync', { ifAvailable: true }, async (lock) => {
      if (!lock) return undefined; // another tab is syncing
      return fn();
    });
  }
  if (runningFallback) return undefined;
  runningFallback = true;
  try {
    return await fn();
  } finally {
    runningFallback = false;
  }
}

/** Debounced entry point for mutation-driven syncs. */
function requestSync(delayMs = 2000): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void syncNow(), delayMs);
}

/**
 * Push the outbox and pull everything new, looping until both sides are
 * drained. Safe to call from anywhere, any time; no-ops when signed out,
 * uninitialized, offline, or already running in another tab.
 */
export async function syncNow(): Promise<void> {
  if (!accountsEnabled()) return;
  if (!(await joinedLink())) return; // signed out, or the join decision is still open
  if (!navigator.onLine) return; // the 'online' listener will retry

  await withSyncLock(async () => {
    // Re-read the link INSIDE the lock: a sign-out (or sign-in to another
    // account) may have landed between the check above and acquiring the lock,
    // and a deleted sync state must not be undone by a stale in-flight write
    // below.
    const link = await joinedLink();
    const lockedState = await getSyncState();
    if (!link || !lockedState) return;
    const locked = link.session;

    if (retryTimer) clearTimeout(retryTimer);
    setStatus({ ...status, phase: 'syncing' });
    try {
      // The cursor on record: everything below it has been applied locally.
      let cursor = lockedState.cursor;
      // Where the next pull asks from. Runs ahead of `cursor` only while a
      // reseed is being buffered (below); otherwise the two are the same.
      let fetchFrom = cursor;
      // A capped reseed takes many passes; only the first one wipes.
      let reseeding = lockedState.reseeding === true;
      // Pages of a reseed held back until the last one arrives, so the whole
      // account lands in ONE write instead of one per page. Every page applied
      // separately re-ran every live query on every screen (the collection
      // join, the deck list, the open deck) while the next page was already
      // being written, so nothing settled until the reseed was over. Bounded:
      // past RESEED_BUFFER_MAX changes the buffer is applied and the cursor
      // saved, so memory stays flat and an interrupted reseed loses less.
      let buffered: SyncChange[] = [];
      let publishedAnything = false;
      // Both directions drained: what ends a first seed or pull.
      let drained = false;
      // Bounded loop: each pass pushes ≤SYNC_MAX_PUSH and pulls ≤SYNC_MAX_PULL.
      for (let pass = 0; pass < 100; pass++) {
        const batch = await db.outbox.limit(SYNC_MAX_PUSH).toArray();
        const touchesLists = batch.some((c) => c.tbl === 'collection' || c.tbl === 'wishlist');
        const publish = touchesLists
          ? { tradelist: await readOwnTradelist(MAX_PUBLIC_LINES), wishlist: await readOwnWishlist(MAX_PUBLIC_LINES) }
          : undefined;
        const req: SyncRequest = {
          clientId: lockedState.clientId,
          cursor: fetchFrom,
          changes: batch,
          ...(publish ? { publish } : {}),
          ...(reseeding ? { reseeding: true as const } : {}),
        };
        const res = await api.sync(locked.token, req);
        publishedAnything ||= !!publish;

        if (res.resync) {
          // Our push was applied, so nothing local is lost by starting over.
          // Only the first pass wipes: once we are reseeding there is nothing
          // stale left to drop, and wiping on every pass of a capped reseed is
          // an endless wipe-and-refill loop that never finishes.
          if (!reseeding) await wipeForResync();
          reseeding = true;
          cursor = 0;
          fetchFrom = 0;
          buffered = [];
          const reset = await getSyncState();
          if (!reset || reset.account !== locked.username) return;
          await saveSyncState({ ...reset, cursor, reseeding: true });
          continue;
        }

        // Mid-reseed with more to come: hold the page, ask for the next one.
        // Nothing is persisted, so a reseed cut short here starts over from
        // the cursor on record, which the reseeding flag already allows for.
        if (reseeding && res.hasMore && buffered.length + res.changes.length < RESEED_BUFFER_MAX) {
          buffered.push(...res.changes);
          fetchFrom = res.cursor;
          continue;
        }

        const blockedFrom = await applyServerChanges(buffered.length ? [...buffered, ...res.changes] : res.changes);
        buffered = [];
        // Caught up: the account is whole again, so stop claiming a reseed.
        if (!res.hasMore) reseeding = false;
        // When the pull was capped the server did NOT apply the push.
        if (!res.hasMore) await ackOutbox(batch);
        // Stop just short of anything this build couldn't apply, and never move
        // backwards (Math.max also absorbs the seq-less case, which is -1).
        const ceiling = blockedFrom === null ? res.cursor : Math.min(res.cursor, blockedFrom - 1);
        cursor = Math.max(cursor, ceiling);
        fetchFrom = cursor;
        // A sign-out during the request deletes the sync state; don't recreate it.
        const current = await getSyncState();
        if (!current || current.account !== locked.username) return;
        const { reseeding: _was, ...rest } = current;
        await saveSyncState({ ...rest, cursor, ...(reseeding ? { reseeding: true as const } : {}) });

        // Nothing past the blocked change can be pulled, so looping would only
        // re-fetch the same page. The rows wait on the server until this device
        // updates and knows the table.
        if (blockedFrom !== null) break;
        if (!res.hasMore && (await db.outbox.count()) === 0) {
          drained = true;
          break;
        }
      }
      if (drained && link.phase !== 'ready') await caughtUp(locked.username);
      failures = 0;
      setStatus({ phase: 'idle', lastSyncAt: Date.now() });
      if (publishedAnything) {
        // Published lists changed → matches may have too. Lazy import: this
        // module must not statically depend on account/session.ts.
        void import('../account/notifications.js').then((m) => m.fetchMatchesNow());
      }
    } catch (err) {
      // A revoked or expired token (401) will fail forever, so there is nothing
      // to retry. The refusal has already ended the session (sessionRefused,
      // below): the account screens show signed out, with a note saying why.
      if (err instanceof api.ApiError && err.status === 401) {
        setStatus({ phase: 'idle', lastSyncAt: status.lastSyncAt });
        return;
      }
      failures += 1;
      const message =
        err instanceof api.ApiError ? err.friendlyMessage : err instanceof Error ? err.message : 'Sync failed.';
      setStatus({ ...status, phase: 'error', message });
      const delay = Math.min(5 * 60_000, 5_000 * 2 ** Math.min(failures - 1, 6));
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void syncNow(), delay);
    }
  });
}

// ---------------------------------------------------------------------------
// For the sign-in flows (account/session.ts)
// ---------------------------------------------------------------------------

/** The synced tables, for a transaction that stages a seed. */
export const SYNCED_TABLES = Object.values(TABLES);

/**
 * Make the outbox every synced row this device holds: what the first device on
 * an account pushes. Runs inside the caller's transaction (SYNCED_TABLES and
 * the outbox), together with the move that joins the account, so a seed cut
 * short leaves neither a half-staged outbox nor a join without one.
 */
export async function stageEverything(): Promise<void> {
  await db.outbox.clear();
  for (const [tbl, table] of Object.entries(TABLES) as [SyncTable, (typeof TABLES)['collection']][]) {
    const rows = await table.toArray();
    // One bulk stage per table instead of a put per row — first sign-in on a
    // large collection stages tens of thousands of rows and blocked on this.
    await stagePutMany(tbl, rows as Parameters<typeof stagePutMany>[1]);
  }
}

// ---------------------------------------------------------------------------
// Live push: one WS subscription to the user's change feed
// ---------------------------------------------------------------------------

let socket: WebSocket | null = null;
let socketReconnectTimer: ReturnType<typeof setTimeout> | undefined;
let socketAuthFailed = false;

function closeSocket(): void {
  if (socketReconnectTimer) clearTimeout(socketReconnectTimer);
  if (socket) {
    socket.onclose = null;
    socket.close();
    socket = null;
  }
}

async function ensureSocket(): Promise<void> {
  if (!accountsEnabled() || !tradeEnabled() || socketAuthFailed) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  const link = await joinedLink();
  const state = await getSyncState();
  if (!link || !state) {
    closeSocket();
    return;
  }
  const session = link.session;

  const ws = new WebSocket(tradeWsUrl());
  socket = ws;
  ws.onopen = () => {
    ws.send(
      JSON.stringify({ v: PROTOCOL_VERSION, type: 'sync_sub', token: session.token, clientId: state.clientId }),
    );
  };
  ws.onmessage = (e) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(String(e.data)) as ServerMessage;
    } catch {
      return;
    }
    if (msg.type === 'sync_notify') {
      void getSyncState().then((s) => {
        if (s && msg.seq > s.cursor) void syncNow();
      });
    } else if (msg.type === 'error' && msg.code === 'unauthorized') {
      // Stale token: stop reconnecting until the session changes, and end the
      // session, the same as a 401 from the API.
      socketAuthFailed = true;
      closeSocket();
      void sessionRefused(session.token);
    }
  };
  ws.onclose = () => {
    socket = null;
    if (socketReconnectTimer) clearTimeout(socketReconnectTimer);
    socketReconnectTimer = setTimeout(() => void ensureSocket(), 15_000);
  };
}

/** Re-evaluate socket + sync after sign-in/out or account deletion. */
export function onSessionChanged(): void {
  socketAuthFailed = false;
  closeSocket();
  void ensureSocket();
  void syncNow();
}

/**
 * The server refused a token. If it is the one this device is signed in with,
 * the session is over: the link drops it (leaving a note for the account
 * screens), the socket closes, and nothing retries until someone signs in.
 * The sync state and the outbox stay, so that sign-in resumes.
 */
async function sessionRefused(token: string): Promise<void> {
  try {
    if (!(await endSession(token))) return;
  } catch {
    return; // the settings write failed: the next refused call tries again
  }
  setStatus({ phase: 'idle', lastSyncAt: status.lastSyncAt });
  onSessionChanged();
}

// Wired when the module loads, not in initSyncEngine: that runs after first
// paint, and a profile or Community request can be refused before it.
api.onTokenRefused((token) => void sessionRefused(token));

// ---------------------------------------------------------------------------
// One-time repairs
// ---------------------------------------------------------------------------

/** Ids of repairs already applied on this device (not a version number — a
 *  device can skip releases and must still run every repair it never ran). */
const KEY_REPAIRS = 'syncRepairs';

/**
 * The repairs this build knows about, oldest first. Every one so far needs the
 * same medicine, so they share the code below and only the id list grows:
 *
 * - `containerKinds` (v0.75.1): sanitizeDeckRow dropped `kind`, so every binder
 *   and box that arrived from the server landed as a plain deck.
 * - `syncTableAdditions` (v0.129.3): applyServerChanges skips a change whose
 *   table it doesn't know (`TABLES[c.tbl]` is undefined) but still advances the
 *   cursor past it. So every device that pulled while running a build older
 *   than the table silently dropped those rows for good — deckFolders before
 *   v0.109.0, sealedItems before v0.117.0. Symptom: boxes added on the phone
 *   never appear on the PC, no matter how often either syncs.
 * - `containerEmblems2` (v0.134.7): containerKinds all over again, for the
 *   `emblem` field added in v0.133.0. A device still on an older build pulled
 *   emblem-bearing deck/binder/box rows, sanitizeDeckRow rebuilt them without
 *   the field, and the cursor moved on — so updating that device never brought
 *   the emblem back. (v0.133.0 shipped a `containerEmblems` repair and v0.133.1
 *   removed it as unnecessary; it wasn't, hence the fresh id — devices that ran
 *   v0.133.0 have the old id recorded and would skip a re-added one.)
 * - `deckCardUnfiled` (v0.135.3): same again for `unfiled` on a deck slot, added
 *   in v0.135.3. A build without the field rebuilds the slot as filed, so a card
 *   you took out of a deck on the phone would look like it was back in it.
 *
 * The medicine: rewind the cursor once so the server re-sends everything it
 * has, flagged as a reseed so the server pages us all the way back up instead
 * of ordering a wipe half way (v0.133.1 — a rewind on an account with more than
 * one page of history used to wipe and refill forever). Sync-row content is
 * opaque to the server, so the correct rows were always in the stored JSON, and
 * a re-pull only skips an incoming row when the local copy is STRICTLY newer —
 * so dropped rows land while pending local edits still win.
 *
 * THE LIST SHOULD NOT NEED TO GROW AGAIN. Every id above is one release paying
 * for the same design: the sanitizers rebuilt each row from the keys they knew,
 * so any build older than a field wrote that field away and moved its cursor
 * past the only change carrying it. Since v0.135.5 both halves are fixed at the
 * source instead:
 *
 * - A new FIELD survives an older build (sanitizeSyncedRow keeps keys it
 *   doesn't recognize; adding one to a row type fails the build until
 *   KNOWN_KEYS in transfer/payload.ts is updated, which is the whole fix).
 * - A new TABLE no longer moves the cursor past itself (applyServerChanges
 *   reports the seq it stopped at), so the rows simply wait for the update.
 *
 * Both live in code paths the compiler and the protocol enforce, which is why
 * this is a list of four historical ids rather than a standing ritual. If you
 * ever do need a fifth, note that a repair only heals rows the server still
 * holds: a stale device that edits such a row first pushes its stripped copy
 * with a newer stamp, and then the field is gone from the account for good.
 *
 * - `behaviorGrammarF` (v0.171.0): the fifth, and the one place the fix above
 *   cannot reach. A card behavior is sanitized strictly, all the way down (see
 *   sanitizeCardBehavior), so preserveUnknown keeps the row's keys but not what
 *   is inside `behavior`. A build from before the object layer drops the new
 *   step kinds, the `static` and `tap` rules and the `cast` options, and stores
 *   what is left. That build plays the card out as less, which is the safe
 *   direction; this re-pull puts the rest back once it updates.
 * - `behaviorGrammarE3` (v0.174.0): the same again for rebuild plan E3's end
 *   step, dies, sacrifice and ability rules, conditions, once-a-turn, a move's
 *   pick and the life steps. A build from before them drops a rule it cannot
 *   read, so the row it stores is missing it until this re-pull.
 * - `behaviorGrammarGrants` (v0.175.0): tokens picked by name from the card
 *   database and the grant that lets cards in a zone be cast (Six's retrace).
 *   An older build drops both steps; this re-pull puts them back.
 * - `behaviorGrammarDredge` (v0.176.0): the "While it is in your graveyard"
 *   rule with its dredge step, and the static granting dredge (The
 *   Necrobloom). Same story: an older build drops them.
 * - `behaviorGrammarDevotion` (v0.177.0): the devotion amount, and "count
 *   different names" on a matching one. An older build drops the first and
 *   counts every permanent for the second.
 * - `deckBoardsMaybeCompanion` (v0.188.0): the Considering and Companion zones.
 *   An older build's sanitizer turns an unknown board into 'main', so a card
 *   you were only considering landed in the mainboard until this re-pull.
 *
 * Since v0.189.1 the third hole is closed too, and THIS LIST SHOULD BE DONE:
 * an enum value a build has never seen (a zone, a format, a finish, an event
 * kind) rides through as-is (payload.ts VARIANT_KEYS), and a card behavior is
 * stored whole and sanitized when read, not when stored. Seven of the ten ids
 * above shipped in the ten days before that, and each one re-pulled every
 * account on every device, which is what made the app crawl after an update.
 * A repair is now only for a real bug in what was stored, never for a field,
 * a value or a grammar an older build did not know.
 */
const REPAIRS = [
  'containerKinds',
  'syncTableAdditions',
  'containerEmblems2',
  'deckCardUnfiled',
  'behaviorGrammarF',
  'behaviorGrammarE3',
  'behaviorGrammarGrants',
  'behaviorGrammarDredge',
  'behaviorGrammarDevotion',
  'deckBoardsMaybeCompanion',
] as const;

async function runOneTimeRepairs(): Promise<void> {
  const done = (await getSetting<string[]>(KEY_REPAIRS)) ?? [];
  const pending = REPAIRS.filter((r) => !done.includes(r));
  if (pending.length === 0) return;
  const state = await getSyncState();
  if (state && state.cursor > 0) {
    await saveSyncState({ ...state, cursor: 0, reseeding: true });
  }
  await setSetting(KEY_REPAIRS, [...done, ...pending]);
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

/**
 * Drop the stale twins of card rules (v0.174.2). Row ids were cut to 64
 * characters on both ends until then, and a behavior's id is 73, so every rule
 * pulled from the server landed under a cut id beside the real row. The real
 * row sorts after its twin and hid it, until clearing a rule deleted the real
 * one and a days-old copy took its place. Dropped straight from the table, not
 * staged: the server keeps the rule, now under its full id, and sends it again.
 */
async function dropCutBehaviorRows(): Promise<void> {
  const rows = await db.deckBehaviors.toArray();
  const cut = rows.filter((r) => r.id !== deckBehaviorId(r.deckId, r.oracleId)).map((r) => r.id);
  if (cut.length > 0) await db.deckBehaviors.bulkDelete(cut);
}

let initialized = false;

/** Call once at app startup (replaces the old auto-backup-on-open). */
export function initSyncEngine(): void {
  if (initialized || !accountsEnabled()) return;
  initialized = true;

  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void ensureSocket();
      void syncNow();
    }
  });

  // Any local mutation lands in the outbox → debounce a push. This also fires
  // on the engine's own acks/clears, where the follow-up sync is a cheap no-op.
  liveQuery(() => db.outbox.count()).subscribe({
    next: (count) => {
      if (count > 0) requestSync();
    },
    error: () => {},
  });

  // Every start, since it costs one read of a small table. Nothing lands under a
  // cut id any more, so it only ever finds the rows older builds left behind.
  void dropCutBehaviorRows().catch(() => {});

  // A session row from an older build gets its phase before anything reads it
  // as joined. Then repairs: a rewound cursor must be durable before anything
  // can pull, including a sync_notify off the socket (which would save the old
  // cursor back and strand the repair, since it is only ever attempted once).
  // If either fails, sync still starts and both retry on the next app open.
  void adoptLegacyLink()
    .catch(() => {})
    .then(() => runOneTimeRepairs())
    .catch(() => {})
    .then(() => {
      void ensureSocket();
      return syncNow();
    });
}
