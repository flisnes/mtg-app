// The one owner of "the installed card data changed".
//
// The card tables and the price shards are written by a handful of runs (the
// first install, a background update, Settings' "Check now", a trade's price
// refresh, the Scryfall fallback) and read through in-memory values that are
// expensive to make: the search index alone is every card and every printing.
// Both sides meet here.
//
//   - A writer goes through `changeInstalled`. One runs at a time, and when it
//     ends every reader is told which part moved.
//   - A reader keeps its value in an `installedCache`, which is dropped on that
//     signal, shares one build between callers, and never keeps a value that
//     was being built while the data changed under it.
//
// Nobody keeps a list of caches to clear. A cache is registered because
// registering is how it is made.
//
// No Dexie, no React and no network in here, so a test drives it with plain
// promises (client/test/installed.test.ts).

/** The two halves that change on their own schedule: card rows rarely, prices daily. */
export type InstalledPart = 'cards' | 'prices';

const generation: Record<InstalledPart, number> = { cards: 0, prices: 0 };
const listeners: Record<InstalledPart, Set<() => void>> = { cards: new Set(), prices: new Set() };

/** How often this part has changed this session. A snapshot for useSyncExternalStore. */
export function installedGeneration(part: InstalledPart): number {
  return generation[part];
}

/** Hear about every change to this part. Returns the unsubscribe. */
export function onInstalledChange(part: InstalledPart, listener: () => void): () => void {
  listeners[part].add(listener);
  return () => {
    listeners[part].delete(listener);
  };
}

function announce(parts: ReadonlySet<InstalledPart>): void {
  // Every counter first, so a listener that reads the other part's generation
  // sees the whole change.
  for (const part of parts) generation[part]++;
  for (const part of parts) for (const listener of [...listeners[part]]) listener();
}

let turn: Promise<void> = Promise.resolve();

/**
 * Run something that writes the installed data. One at a time: a second caller
 * waits for the first to end, so it can look at what is installed by then and
 * skip what already landed. `touching` names a part the job is about to write;
 * its readers are told when the job ends, also when it fails, because a run
 * that died halfway still left real rows behind. Settles as the job does.
 */
export function changeInstalled<T>(job: (touching: (part: InstalledPart) => void) => Promise<T>): Promise<T> {
  const run = turn.then(async () => {
    const touched = new Set<InstalledPart>();
    try {
      return await job((part) => touched.add(part));
    } finally {
      announce(touched);
    }
  });
  turn = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** A value made from the installed data. `T` must not include undefined: that is what "not built" reads as. */
export interface InstalledCache<T> {
  /** The value, built if it is not there. Callers that arrive during a build share it. */
  get(): Promise<T>;
  /** The value if it is built and current. Never builds. */
  peek(): T | undefined;
  /** Hear when a value lands and when it is dropped. Shaped for useSyncExternalStore. */
  subscribe(listener: () => void): () => void;
  /** Forget the value for a reason of the caller's own (a retry timer, say). */
  drop(): void;
}

/**
 * A value built from one part of the installed data on first use, and dropped
 * whenever that part changes. A failed build is not remembered: the next
 * caller tries again.
 */
export function installedCache<T>(part: InstalledPart, build: () => Promise<T>): InstalledCache<T> {
  let held: { value: T } | null = null;
  let building: Promise<T> | null = null;
  let drops = 0;
  const subscribers = new Set<() => void>();
  const tell = (): void => {
    for (const listener of [...subscribers]) listener();
  };

  const drop = (): void => {
    drops++;
    if (!held) return;
    held = null;
    tell();
  };
  onInstalledChange(part, drop);

  async function current(): Promise<T> {
    for (;;) {
      const startedAt = drops;
      const value = await build();
      // Dropped while it was being built: what it read may predate the change,
      // so it is neither kept nor handed out. Everyone waiting gets the next one.
      if (drops !== startedAt) continue;
      held = { value };
      tell();
      return value;
    }
  }

  return {
    get() {
      if (held) return Promise.resolve(held.value);
      if (!building) {
        const pending = current().finally(() => {
          if (building === pending) building = null;
        });
        building = pending;
      }
      return building;
    },
    peek: () => held?.value,
    subscribe(listener) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    drop,
  };
}
