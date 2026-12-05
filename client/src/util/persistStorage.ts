// Ask the browser to keep this origin's storage when the disk runs low.
//
// IndexedDB is the only copy of a signed-out user's collection, and by default
// the browser may clear it under storage pressure. Chrome and Safari answer
// from their own heuristics without showing anything, and the answer can turn
// to yes later (an installed app, more use), so asking again is worth it.
// Firefox shows a permission prompt, which is why a "no" is not asked again
// for a week: a dismissed prompt would otherwise come back on every launch.

/** localStorage key holding when storage persistence was last asked for. */
export const STORAGE_PERSIST_ASKED_KEY = 'storagePersistAskedAt';
const ASK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;

/** The slice of StorageManager this needs. Both calls are missing on older browsers. */
export interface PersistableStorage {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

/** Where the time of the last ask lives (localStorage in the app). */
export interface AskedStore {
  read: () => string | null;
  write: (value: string) => void;
}

/** True when storage is persistent after this call. Asks at most once a week. */
export async function requestPersistentStorage(
  storage: PersistableStorage | undefined,
  asked: AskedStore,
  now: number = Date.now(),
): Promise<boolean> {
  if (!storage?.persist) return false;
  if (await storage.persisted?.()) return true;
  const last = Number(asked.read());
  if (last > 0 && now - last < ASK_AGAIN_MS) return false;
  asked.write(String(now));
  return storage.persist();
}
