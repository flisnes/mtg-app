import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { installedGeneration, onInstalledChange, type InstalledCache, type InstalledPart } from './installed.js';

// The React side of installed.ts, kept apart so the import worker and the
// tests never pull React in.

/**
 * A cached value as render state: undefined until it is built, and undefined
 * again when a card-data update drops it. `enabled` keeps the build off screens
 * that only might need it.
 */
export function useInstalledCache<T>(cache: InstalledCache<T>, enabled = true): T | undefined {
  const value = useSyncExternalStore(cache.subscribe, cache.peek);
  // On `value`, not only on mount: an update drops it, and a screen that had
  // it once has to ask again.
  useEffect(() => {
    // A failed build leaves the value undefined; the next change of query or
    // data asks again.
    if (enabled && value === undefined) cache.get().catch(() => {});
  }, [cache, enabled, value]);
  return value;
}

/**
 * Bumps when this part of the installed data changes. A dependency for effects
 * that read it through something other than a live query, so they run again.
 */
export function useInstalledGeneration(part: InstalledPart): number {
  const subscribe = useCallback((listener: () => void) => onInstalledChange(part, listener), [part]);
  return useSyncExternalStore(subscribe, () => installedGeneration(part));
}
