import { searchIndex, type SetInfo } from './search.js';
import { useInstalledCache } from './useInstalled.js';

// `setCompletions` answers synchronously inside a useMemo, so something has to
// load the set list and re-render when it lands: otherwise the first `set:`
// typed in a session would offer nothing and keep offering nothing until some
// other dependency happened to change.
//
// The set list falls out of the search index, which reads every card and
// printing, so the search bar only asks once a `set:` term is being typed.
// Undefined until the index is built, and again after a card-data update drops
// it, at which point this asks for the new one.

export function useSetIndex(enabled = true): readonly SetInfo[] | undefined {
  return useInstalledCache(searchIndex, enabled)?.sets;
}
