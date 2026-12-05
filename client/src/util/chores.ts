// Launch chores, each on its own. They used to be six statements in one
// callback, so a throw in the second meant the sync engine never started.

/** A named chore. It may return a promise; nothing waits for it. */
export type Chore = readonly [name: string, run: () => unknown];

/**
 * Run every chore in order. A throw or a rejected promise goes to `onError`
 * under the chore's name, and the rest still run.
 */
export function runChores(chores: readonly Chore[], onError: (name: string, err: unknown) => void): void {
  for (const [name, run] of chores) {
    try {
      // Promise.resolve adopts Dexie's own promise type too, not only native ones.
      Promise.resolve(run()).catch((err: unknown) => onError(name, err));
    } catch (err) {
      onError(name, err);
    }
  }
}
