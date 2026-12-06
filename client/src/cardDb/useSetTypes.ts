import { useEffect, useSyncExternalStore } from 'react';
import type { SetTypeMap } from '@mtg/shared';
import { loadSetTypes, setTypes } from './setTypes.js';

// The set-type map as React state, for views that judge promos on the main
// thread (the stacked collection picking its shown edition). Null until it has
// loaded, or forever when it never does; callers fall back to the per-card
// promo flag either way. `enabled` keeps the fetch off screens that don't need
// it — the map is a few KB and cached in memory after the first load.

export function useSetTypes(enabled = true): SetTypeMap | null {
  const types = useSyncExternalStore(setTypes.subscribe, setTypes.peek);
  // On `types`, not only on mount: a card-data update drops the map, and a
  // list that had it once has to ask again for the one with the new sets.
  useEffect(() => {
    if (enabled) loadSetTypes().catch(() => {});
  }, [enabled, types]);
  return enabled ? (types ?? null) : null;
}
