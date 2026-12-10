import { useMemo, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema.js';
import { getSyncStatusSnapshot, subscribeSyncStatus, type SyncStatus } from '../sync/engine.js';
import { accountsEnabled } from './config.js';
import { readLink, type AccountSession, type EndedSession, type LinkPhase } from './link.js';

interface AccountState {
  enabled: boolean;
  /** undefined while loading, null when signed out. */
  session: AccountSession | null | undefined;
  /**
   * How far this device is into joining the account (account/link.ts). `none`
   * when signed out and while loading. `deciding` right after signing into an
   * account that already has data while this device also has data: the
   * "replace this device?" choice is still open and nothing syncs.
   */
  phase: LinkPhase;
  /** Set when the last session ended without the user signing out. */
  ended: EndedSession | null;
  /** Local changes not pushed yet. */
  pendingChanges: number;
  sync: SyncStatus;
}

/** Live view of the account link and the sync status. */
export function useAccount(): AccountState {
  const link = useLiveQuery(readLink, []);
  const pendingChanges = useLiveQuery(() => db.outbox.count(), [], 0);
  const sync = useSyncExternalStore(subscribeSyncStatus, getSyncStatusSnapshot);
  // The link is read again whenever the cursor moves, which is every sync. The
  // session is the same one throughout, and pages key their requests on it, so
  // it keeps its identity until the token or the name changes.
  const loaded = link !== undefined;
  const token = link?.session?.token;
  const username = link?.session?.username;
  const session = useMemo<AccountSession | null | undefined>(
    () => (!loaded ? undefined : token && username ? { token, username } : null),
    [loaded, token, username],
  );
  return {
    enabled: accountsEnabled(),
    session,
    phase: link?.phase ?? 'none',
    ended: link?.ended ?? null,
    pendingChanges,
    sync,
  };
}
