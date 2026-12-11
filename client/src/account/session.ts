import { deleteAllUserData } from '../db/dataAccess.js';
import { db, SYNCED_TABLES, USER_DATA_TABLES } from '../db/schema.js';
import { deleteSetting } from '../db/settings.js';
import { logError } from '../errorLog.js';
import { onSessionChanged, stageEverything } from '../sync/engine.js';
import * as api from './api.js';
import { KEY_LAST_FETCH_AT, KEY_NOTIFICATIONS } from './notifications.js';
import {
  beginDeciding,
  forgetAccount,
  getAccountSession,
  getSyncState,
  joinAccount,
  leaveAccount,
  planJoin,
  readLink,
  type AccountSession,
  type JoinPlan,
} from './link.js';

// The sign-in and sign-out flows: the calls to the server, and which move of
// the account link (link.ts) follows from the answer.
//
// Data movement is row-level sync (sync/engine.ts). The only decision made
// HERE is what happens when a device joins an account, and planJoin in link.ts
// is its table: resume, seed, pull, or let the user decide.
//
// Nothing is stored until the decision is known, and then everything that goes
// with it is stored in one transaction: the session, its phase, the cursor,
// and the outbox as the seed or the pull needs it. So a sign-in that fails at
// any step (the server unreachable after the password was accepted, a write
// that does not land, the tab closed) leaves the device signed out, with its
// data, its cursor and its outbox as they were. Before v0.202.10 the session
// was saved first, and a sign-in cut short showed "replace this device's data"
// for an account that had nothing to replace it with.

async function clearAccountCaches(): Promise<void> {
  await Promise.all([
    // Legacy snapshot-era keys — removed so old installs don't keep stale state.
    deleteSetting('accountLastBackup'),
    deleteSetting('accountSyncConflict'),
    deleteSetting('accountAutoBackup'),
    deleteSetting('accountLastAutoBackupAt'),
    // Another account's matches are not this one's.
    deleteSetting(KEY_NOTIFICATIONS),
    deleteSetting(KEY_LAST_FETCH_AT),
  ]);
}

/** A token the server issued that this device will not keep: best-effort revoke. */
function abandon(token: string): void {
  void api.logout(token).catch(() => {});
}

/** Store the session and everything its plan needs, or nothing at all. */
async function commit(session: AccountSession, plan: JoinPlan): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES, db.outbox, db.settings], async () => {
    await clearAccountCaches();
    if (plan === 'decide') {
      await beginDeciding(session);
      return;
    }
    // Seed: everything local becomes the account's data. Pull: nothing local
    // is owed to it (planJoin found the device empty). Resume: the outbox is
    // exactly what was edited while signed out, and it pushes as it is.
    if (plan === 'seed') await stageEverything();
    if (plan === 'pull') await db.outbox.clear();
    await joinAccount(session, plan);
  });
}

/**
 * How many rows this device holds in the synced tables, all of them. A pull
 * empties the outbox, so nothing would ever push what was here before it: a
 * device that holds anything is asked first, whichever table holds it. The
 * list was hand-kept once and named five of the nine, so a device with only
 * folders or history pulled and kept rows the account never saw.
 */
async function countLocalRows(): Promise<number> {
  const counts = await Promise.all(SYNCED_TABLES.map((t) => t.count()));
  return counts.reduce((a, b) => a + b, 0);
}

export async function signUp(username: string, password: string, inviteCode: string): Promise<void> {
  const res = await api.register(username, password, inviteCode);
  // A brand-new account is empty by definition: this device seeds it.
  try {
    await commit({ token: res.token, username: res.username }, 'seed');
  } catch (err) {
    abandon(res.token);
    logError('account', `join after register failed: ${err instanceof Error ? err.message : String(err)}`);
    // The account exists now, so "Create account" would answer "name taken".
    throw new Error('Your account was created, but this device could not finish joining it. Use Sign in to try again.');
  }
  onSessionChanged();
}

/** How a sign-in proceeded — 'confirm_replace' means the user still has to decide. */
type SignInAction = 'resumed' | 'seeded' | 'pulled' | 'confirm_replace';

const ACTIONS: Record<JoinPlan, SignInAction> = {
  resume: 'resumed',
  seed: 'seeded',
  pull: 'pulled',
  decide: 'confirm_replace',
};

export async function signIn(username: string, password: string): Promise<SignInAction> {
  const res = await api.login(username, password);
  const session: AccountSession = { token: res.token, username: res.username };
  let plan: JoinPlan;
  try {
    const me = await api.me(res.token);
    plan = planJoin({
      username: res.username,
      prior: await getSyncState(),
      serverSeq: me.sync?.seq ?? 0,
      localRows: await countLocalRows(),
    });
    await commit(session, plan);
  } catch (err) {
    abandon(res.token);
    throw err;
  }
  onSessionChanged();
  return ACTIONS[plan];
}

/**
 * The confirmed "server wins" path: wipe this device's user data (events and
 * outbox included) and pull the account's data. Only from `deciding`, and in
 * one transaction with the wipe, so the device is never left empty and still
 * waiting for a decision, or wiped for a session that has since ended.
 */
export async function confirmReplaceWithAccount(): Promise<void> {
  await db.transaction('rw', [...USER_DATA_TABLES, db.outbox, db.settings], async () => {
    const link = await readLink();
    if (link.phase !== 'deciding') throw new Error('There is nothing to confirm: sign in again.');
    await deleteAllUserData();
    await joinAccount(link.session, 'pull');
  });
  onSessionChanged();
}

/** Sign out on this device (local data stays). Best-effort server-side revoke. */
export async function signOut(): Promise<void> {
  const session = await getAccountSession();
  if (session) {
    try {
      await api.logout(session.token);
    } catch {
      // offline is fine — the token just stays revocable server-side
    }
  }
  // The sync state + outbox survive: signing back into the same account
  // resumes the cursor and pushes anything edited while signed out.
  await clearAccountCaches();
  await leaveAccount();
  onSessionChanged();
}

/** Delete the account and everything stored server-side. Local data stays. */
export async function deleteAccount(): Promise<void> {
  const session = await getAccountSession();
  if (session) await api.deleteAccount(session.token);
  await clearAccountCaches();
  await forgetAccount();
  onSessionChanged();
}
