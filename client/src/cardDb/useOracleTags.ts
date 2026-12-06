import { useEffect, useSyncExternalStore } from 'react';
import { loadOracleTags, oracleTags } from './oracleTags.js';
import { NO_VOCABULARY, type OracleTags } from './oracleTagVocabulary.js';

// The owned-list filters (collection, wishlist, a viewed profile's lists) parse
// their query synchronously inside a useMemo, so unlike the full-DB search they
// can't await the tag vocabulary. This loads it and returns the current one:
// NO_VOCABULARY until it lands, a new object when it does or when a card-data
// update drops it. A memo that parses a query lists the vocabulary as a
// dependency and passes it to the parse, so the first `otag:` typed on a list
// resolves as soon as the vocabulary is there.
//
// `enabled` keeps the fetch off screens that only might need it: the search bar
// and the list filters pass "does the query mention otag:".

export function useOracleTags(enabled = true): OracleTags {
  const tags = useSyncExternalStore(oracleTags.subscribe, oracleTags.peek);
  // On `tags`, not only on mount: a card-data update drops the vocabulary, and
  // a hook that had already loaded it once has to ask again. Through
  // loadOracleTags and not the cache itself, for its retry after a failed fetch.
  useEffect(() => {
    if (enabled) loadOracleTags().catch(() => {});
  }, [enabled, tags]);
  return tags ?? NO_VOCABULARY;
}
