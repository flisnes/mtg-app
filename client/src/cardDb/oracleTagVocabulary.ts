import { NO_ORACLE_TAGS, type OracleTagDictionary, type OracleTagResolver } from '@mtg/shared';

// One Scryfall Tagger vocabulary, as a value. Built from the dictionary the
// card database ships (see oracleTags.ts for where that comes from); everything
// here is arithmetic on it, so a test builds one from six entries.
//
// The hierarchy is the whole point of holding the dictionary rather than a flat
// slug list. Scryfall's tags form a DAG and a search means the entire subtree:
// `otag:removal` finds thousands of cards even though the `removal` tag itself
// is tagged on none of them — every hit comes from a descendant.

export interface OtagCompletions {
  /** Query text up to and including `otag:` — prepend to a slug to complete it. */
  head: string;
  slugs: string[];
}

/**
 * A loaded vocabulary. It never changes: a reload makes a new one, so a memo
 * that lists it as a dependency re-runs exactly when the vocabulary does.
 */
export interface OracleTags {
  /**
   * A slug (or alias) to the tag and everything under it, as dictionary indices
   * to test `OracleCard.tags` against; null when there is no such slug. This is
   * what the query parser takes for `otag:`.
   *
   * Callers that count by tag ask this directly rather than through a query,
   * because an unresolved `otag:draw` there falls back to a *name* search and
   * quietly answers a different question. A caller that needs to know the
   * difference between "no draw cards" and "we could not ask" has to get a
   * null, and this is the only way to get one.
   */
  readonly resolve: OracleTagResolver;
  /**
   * The cycles a card belongs to, as `otag:` slugs — its tags intersected with
   * the `cycle` root's subtree. Membership, not a slug-prefix test: a handful
   * of cycle tags (`tricycle-land`, `vertical-cycle`, …) don't start with
   * `cycle-`. The root itself is skipped — "is in some cycle" names no cycle to
   * show.
   */
  cyclesOf(tagIds: readonly number[] | undefined): string[];
  /**
   * Tag slugs worth offering for a half-typed `otag:` term at the end of the
   * query, or null when the query does not end in one. Four thousand slugs are
   * undiscoverable without this: nothing in the UI would ever tell you that
   * `otag:pinger` or `otag:group-slug` exist.
   *
   * With nothing typed after the colon the broadest tags come first — a tag
   * that stands for a hundred others is a better opening move than the
   * alphabetically first one. Once there's a fragment, slugs that start with it
   * beat slugs that merely contain it, and breadth breaks the tie.
   */
  completions(query: string): OtagCompletions | null;
}

/**
 * No vocabulary: not loaded yet, or the card database ships none. `otag:`
 * resolves nothing and reads as name text, no card is in a cycle and nothing is
 * suggested, so the affordances simply don't appear.
 */
export const NO_VOCABULARY: OracleTags = {
  resolve: NO_ORACLE_TAGS,
  cyclesOf: () => [],
  completions: () => null,
};

/** Does this query use an `otag:` term (or one of its aliases)? Nothing else needs the vocabulary. */
export function mentionsOtag(query: string): boolean {
  return /(?:otag|oracletag|function)[:=]/i.test(query);
}

/** The `otag:` fragment being typed at the end of the query, if there is one. */
const OTAG_TAIL = /(?:^|[\s(])-?(?:otag|oracletag|function)[:=]([a-z0-9-]*)$/i;

/** How many slugs the dropdown offers. It's a starting point, not the vocabulary. */
const MAX_COMPLETIONS = 40;

export function oracleTagsFrom(dictionary: OracleTagDictionary): OracleTags {
  /** Slug (and alias) → dictionary index. */
  const bySlug = new Map<string, number>();
  const children = new Map<number, number[]>();
  dictionary.forEach((entry, i) => {
    const [slug, parents, aliases] = entry;
    bySlug.set(slug, i);
    // An alias never displaces a real slug — two tags could disagree, and the
    // canonical name has to win.
    for (const alias of aliases ?? []) if (!bySlug.has(alias)) bySlug.set(alias, i);
    for (const parent of parents ?? []) {
      const kids = children.get(parent);
      if (kids) kids.push(i);
      else children.set(parent, [i]);
    }
  });

  /** Memoised subtree closures, keyed by the tag index the query resolved to. */
  const closures = new Map<number, ReadonlySet<number>>();
  /**
   * A tag and everything beneath it. Iterative and `seen`-guarded because the
   * hierarchy is a DAG, not a tree — hundreds of tags have more than one
   * parent, so the same node is reached by several paths and a naive walk would
   * not terminate on a cycle.
   */
  const closure = (root: number): ReadonlySet<number> => {
    const memo = closures.get(root);
    if (memo) return memo;
    const out = new Set<number>();
    const stack = [root];
    while (stack.length) {
      const id = stack.pop()!;
      if (out.has(id)) continue;
      out.add(id);
      for (const child of children.get(id) ?? []) stack.push(child);
    }
    closures.set(root, out);
    return out;
  };

  return {
    resolve: (slug) => {
      const id = bySlug.get(slug);
      return id === undefined ? null : closure(id);
    },

    cyclesOf: (tagIds) => {
      if (!tagIds?.length) return [];
      const root = bySlug.get('cycle');
      if (root === undefined) return [];
      const cycles = closure(root);
      return tagIds.filter((id) => id !== root && cycles.has(id)).map((id) => dictionary[id]![0]);
    },

    completions: (query) => {
      const m = OTAG_TAIL.exec(query);
      if (!m) return null;
      const partial = m[1]!.toLowerCase();
      const head = query.slice(0, query.length - partial.length);

      const scored: Array<{ slug: string; rank: number; size: number }> = [];
      dictionary.forEach(([slug], id) => {
        // The slug already typed in full is a wasted row — same rule the recent
        // searches use. Narrower tags containing it are still worth offering.
        if (slug === partial) return;
        // Size is how many tags the slug stands for, itself included.
        if (!partial || slug.startsWith(partial)) scored.push({ slug, rank: 0, size: closure(id).size });
        else if (slug.includes(partial)) scored.push({ slug, rank: 1, size: closure(id).size });
      });
      scored.sort((a, b) => a.rank - b.rank || b.size - a.size || (a.slug < b.slug ? -1 : 1));
      return { head, slugs: scored.slice(0, MAX_COMPLETIONS).map((s) => s.slug) };
    },
  };
}
