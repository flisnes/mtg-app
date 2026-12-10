import { db } from '../db/schema.js';
import { deleteSetting, getSetting, setSetting } from '../db/settings.js';

// This device's link to an account: who is signed in, how far along joining
// the account is, and where the sync cursor stands.
//
// The phase is stored, not worked out. It used to be inferred from two rows (a
// session exists, and the sync state names the same account), which had no way
// to tell "waiting for the user to decide" from "sign-in was cut short", and
// no way to notice that the data the cursor described had been wiped.
//
//   none      signed out. The sync state and the outbox may survive, so that
//             signing back into the same account picks up where it left off.
//   deciding  signed in, but the account and this device both hold data: the
//             user has to choose (Settings). Nothing syncs.
//   seeding   joined; this device's data is on its way up for the first time.
//   pulling   joined; the account's data is on its way down for the first time.
//   ready     joined and caught up at least once.
//
// This module is the only code that writes the session row, so it is the only
// code that moves the phase. Each move is one transaction: a failure leaves the
// link where it was. The flows that decide which move to make, and that talk to
// the server, are in session.ts. The sync engine runs while the link is joined
// and writes its own cursor; it reports "caught up" here.
//
// Bottom of the import graph on purpose: db/schema and db/settings only, so the
// engine, the wipe (db/userData.ts) and the flows can all read it without a
// cycle, and the two keys are spelled once.

const KEY_SESSION = 'accountSession';
const KEY_SYNC_STATE = 'syncState';
const KEY_ENDED = 'accountEnded';

export interface AccountSession {
  token: string;
  username: string;
}

/** The phases in which the engine syncs. */
export type JoinedPhase = 'seeding' | 'pulling' | 'ready';
export type LinkPhase = 'none' | 'deciding' | JoinedPhase;

export interface SyncState {
  /** Random per-device id; the server uses it to skip echo notifications. */
  clientId: string;
  /** The account this state belongs to (joining another account replaces it). */
  account: string;
  /** Highest server seq applied locally. */
  cursor: number;
  /**
   * Set while this device is pulling the account from scratch (after a reseed
   * or a repair rewind) and has not caught up yet. Sent to the server so it
   * serves the next page instead of ordering another reseed, and remembered
   * across restarts so a reseed interrupted half way doesn't wipe twice.
   */
  reseeding?: true;
}

/**
 * A session that ended without the user signing out, kept so the app can say
 * so: `refused` when the server stopped accepting the token, `unfinished` when
 * an older build left a sign-in half done.
 */
export interface EndedSession {
  username: string;
  at: number;
  why: 'refused' | 'unfinished';
}

export type AccountLink =
  | { phase: 'none'; session: null; ended: EndedSession | null }
  | { phase: 'deciding' | JoinedPhase; session: AccountSession; ended: null };

/** How a device joins an account, or `decide` when only the user can say. */
export type JoinPlan = 'resume' | 'seed' | 'pull' | 'decide';

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const PHASES: readonly string[] = ['deciding', 'seeding', 'pulling', 'ready'];

interface StoredSession extends AccountSession {
  /** Absent on a row written before v0.202.10. */
  phase?: 'deciding' | JoinedPhase;
}

function isStored(row: unknown): row is StoredSession {
  if (!row || typeof row !== 'object') return false;
  const r = row as Record<string, unknown>;
  return typeof r.token === 'string' && typeof r.username === 'string' && !!r.token && !!r.username;
}

function storedPhase(row: StoredSession, state: SyncState | undefined): 'deciding' | JoinedPhase | null {
  if (typeof row.phase === 'string' && PHASES.includes(row.phase)) return row.phase;
  // A row from before the phase was stored. Joined is the one thing it can
  // prove: the engine only ever ran with a sync state naming the same account.
  // Anything else was either a pending decision or a sign-in cut short, and the
  // row cannot say which, so it is not trusted with the "replace this device"
  // button (adoptLegacyLink).
  return state?.account === row.username ? 'ready' : null;
}

/** The link the three stored rows describe. Pure: the one place they are interpreted. */
export function linkOf(row: unknown, state: SyncState | undefined, ended: unknown): AccountLink {
  if (isStored(row)) {
    const phase = storedPhase(row, state);
    if (phase) return { phase, session: { token: row.token, username: row.username }, ended: null };
    return { phase: 'none', session: null, ended: { username: row.username, at: 0, why: 'unfinished' } };
  }
  const e = ended as Partial<EndedSession> | null | undefined;
  const known = !!e && typeof e.username === 'string' && (e.why === 'refused' || e.why === 'unfinished');
  return {
    phase: 'none',
    session: null,
    ended: known ? { username: e.username!, at: typeof e.at === 'number' ? e.at : 0, why: e.why! } : null,
  };
}

export async function readLink(): Promise<AccountLink> {
  const [row, state, ended] = await db.settings.bulkGet([KEY_SESSION, KEY_SYNC_STATE, KEY_ENDED]);
  return linkOf(row?.value, state?.value as SyncState | undefined, ended?.value);
}

/** The signed-in account's credential, in any phase but `none`. */
export async function getAccountSession(): Promise<AccountSession | undefined> {
  return (await readLink()).session ?? undefined;
}

export function getSyncState(): Promise<SyncState | undefined> {
  return getSetting<SyncState>(KEY_SYNC_STATE);
}

/** The engine's own write: where the cursor stands. */
export async function saveSyncState(state: SyncState): Promise<void> {
  await setSetting(KEY_SYNC_STATE, state);
}

export function isJoined(link: AccountLink): link is AccountLink & { phase: JoinedPhase } {
  return link.phase === 'seeding' || link.phase === 'pulling' || link.phase === 'ready';
}

// ---------------------------------------------------------------------------
// Deciding how to join
// ---------------------------------------------------------------------------

/**
 * What signing in to `username` means for this device.
 *
 *   - synced with this account before, and the server has not gone back in
 *     time                        resume the cursor; offline edits push as-is
 *   - the account is empty        this device seeds it
 *   - the account has data and
 *     this device has none        pull
 *   - both have data              the user decides: joining replaces this
 *                                 device's data ("server wins after first seed")
 *
 * `prior` is the sync state left by the last sign-out, if any. A local wipe
 * removes it (forgetSyncCursor), so a wiped device never resumes.
 */
export function planJoin(input: {
  username: string;
  prior: SyncState | undefined;
  serverSeq: number;
  localRows: number;
}): JoinPlan {
  const { username, prior, serverSeq, localRows } = input;
  if (prior && prior.account === username && prior.cursor > 0 && serverSeq >= prior.cursor) return 'resume';
  if (serverSeq === 0) return 'seed';
  return localRows === 0 ? 'pull' : 'decide';
}

// ---------------------------------------------------------------------------
// The moves
// ---------------------------------------------------------------------------

async function putSession(session: AccountSession, phase: 'deciding' | JoinedPhase): Promise<void> {
  await setSetting(KEY_SESSION, { token: session.token, username: session.username, phase } satisfies StoredSession);
  await deleteSetting(KEY_ENDED);
}

/** Signed in, with the choice between this device's data and the account's still open. */
export async function beginDeciding(session: AccountSession): Promise<void> {
  await db.transaction('rw', db.settings, () => putSession(session, 'deciding'));
}

/**
 * Join the account. `resume` keeps the cursor on record and is ready at once;
 * `seed` and `pull` start a new cursor at zero. The caller owns what goes with
 * it in the same transaction: staging every row for a seed, emptying the
 * outbox (and the tables, when replacing) for a pull.
 */
export async function joinAccount(session: AccountSession, how: Exclude<JoinPlan, 'decide'>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const prior = await getSyncState();
    if (how === 'resume') {
      if (!prior || prior.account !== session.username) throw new Error('No sync state to resume for this account.');
      await putSession(session, 'ready');
      return;
    }
    await saveSyncState({ clientId: prior?.clientId ?? crypto.randomUUID(), account: session.username, cursor: 0 });
    await putSession(session, how === 'seed' ? 'seeding' : 'pulling');
  });
}

/** The engine drained both directions for this account: a first seed or pull is over. */
export async function caughtUp(username: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const row = await getSetting(KEY_SESSION);
    if (!isStored(row) || row.username !== username) return;
    if (row.phase === 'seeding' || row.phase === 'pulling') {
      await setSetting(KEY_SESSION, { ...row, phase: 'ready' } satisfies StoredSession);
    }
  });
}

/**
 * Sign out. The sync state and the outbox stay: signing back into the same
 * account resumes the cursor and pushes what was edited while signed out.
 */
export async function leaveAccount(): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    await deleteSetting(KEY_SESSION);
    await deleteSetting(KEY_ENDED);
  });
}

/**
 * The server refused this token: the session is over, whatever the user did.
 * Only if it is still the stored one, so a late reply to an old request cannot
 * end the session that replaced it. Leaves a note for the UI and keeps the sync
 * state, like a sign-out. Returns whether a session ended.
 */
export async function endSession(token: string): Promise<boolean> {
  return db.transaction('rw', db.settings, async () => {
    const row = await getSetting(KEY_SESSION);
    if (!isStored(row) || row.token !== token) return false;
    await deleteSetting(KEY_SESSION);
    await setSetting(KEY_ENDED, { username: row.username, at: Date.now(), why: 'refused' } satisfies EndedSession);
    return true;
  });
}

/** The account is gone: nothing left to resume. */
export async function forgetAccount(): Promise<void> {
  await db.transaction('rw', [db.settings, db.outbox], async () => {
    await deleteSetting(KEY_SESSION);
    await deleteSetting(KEY_ENDED);
    await deleteSetting(KEY_SYNC_STATE);
    await db.outbox.clear();
  });
}

/**
 * The cursor says "this device holds everything up to here". Wiping or
 * replacing the tables behind the outbox's back makes that false, so whoever
 * does it calls this in the same transaction. The next sign-in then pulls (or
 * asks) instead of resuming on an empty device that believes it is caught up.
 */
export async function forgetSyncCursor(): Promise<void> {
  await deleteSetting(KEY_SYNC_STATE);
}

/** The user has read the "you were signed out" note. */
export async function dismissEnded(): Promise<void> {
  await deleteSetting(KEY_ENDED);
}

/**
 * Give a session row from before v0.202.10 its phase, once, at startup. A
 * joined device becomes `ready`. One that was signed in without a sync state
 * is signed out with a note: signing in again makes the decision properly,
 * where the old row could not say whether one was pending at all.
 */
export async function adoptLegacyLink(): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const row = await getSetting(KEY_SESSION);
    if (!isStored(row) || (typeof row.phase === 'string' && PHASES.includes(row.phase))) return;
    const state = await getSyncState();
    if (state?.account === row.username) {
      await setSetting(KEY_SESSION, { ...row, phase: 'ready' } satisfies StoredSession);
      return;
    }
    await deleteSetting(KEY_SESSION);
    await setSetting(KEY_ENDED, { username: row.username, at: Date.now(), why: 'unfinished' } satisfies EndedSession);
  });
}
