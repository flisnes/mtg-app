import { namedTokenIds, NO_ORACLE_TAGS, type CardBehavior, type DeckFormat, type OracleCard, type OracleTagResolver } from '@mtg/shared';
import { effectiveBehaviors, type ShippedDefaults } from './defaults.js';
import type { SimGoal } from './goals.js';
import { DEFAULT_KEEP_MAX, DEFAULT_KEEP_MIN, defaultSimOptions, type SimOptions } from './simConfig.js';
import { buildSimDeck, type DeckRow, type SimDeck } from './simDeck.js';

// What a simulated run is dealt from: the deck and the settings, assembled in
// one place out of everything that feeds them. The analysis page calls this
// and so does the golden suite, so the byte-identical gate covers the merge
// order here as well as the engine behind it. Before this the page did the
// merge inline and the suite built its decks by a shorter road (no shipped
// rules, no tokens out of the card database, no keep query), which left the
// page's own road untested.
//
// Two calls because the token cards sit in the card database and loading them
// is the caller's job: `analysisTokenIds` says which, `assembleAnalysis` takes
// what came back.

/**
 * The Opening hand keep rule as its owner states it: a query for the cards a
 * seven is judged on, and how many of them it wants. The exact math counts
 * the query's copies first and works on that (`KeepRule` in mulligan.ts).
 */
export interface KeepQuery {
  query: string;
  min: number;
  max: number;
}

/** What every deck keeps on until its owner says otherwise. */
export const DEFAULT_KEEP: KeepQuery = { query: 'type:land', min: DEFAULT_KEEP_MIN, max: DEFAULT_KEEP_MAX };

/** Which rules play: the deck's cards, what its owner wrote for them, what ships for the rest. */
export interface AnalysisRules {
  rows: readonly DeckRow[];
  /** The owner's rules for this deck, by oracleId. They win over a shipped one. */
  behaviors?: ReadonlyMap<string, CardBehavior>;
  /** The rules that ship for popular cards, by name. `NO_DEFAULTS` for none. */
  defaults: ShippedDefaults;
}

export interface AnalysisInput extends AnalysisRules {
  /**
   * The cards `analysisTokenIds` asked for, as far as they have loaded. A rule
   * whose token is missing makes nothing, which is the floor side, and the
   * caller assembles again when the cards land.
   */
  tokenOracles?: ReadonlyMap<string, OracleCard>;
  /**
   * The query goes into the deck and the bounds into the settings, which is
   * why one function builds both. Absent keeps on lands, two to five: what the
   * engine does on its own and what the rigs run on.
   */
  keep?: KeepQuery;
  /** The Plan tab's goals, as stored. Capped to the turns the games run to. */
  goals?: readonly SimGoal[];
  /** What `otag:` resolves against. Absent, such a term reads as name text. */
  tags?: OracleTagResolver;
  format: DeckFormat | undefined;
  onPlay: boolean;
  /** Over the format's defaults: the saved policy on the page, a rig's own knobs in the suites. */
  settings?: Partial<Omit<SimOptions, 'format' | 'onPlay'>>;
}

/** One run's input: what `simulate` and `traceGame` take, and what the worker is sent. */
export interface AnalysisRun {
  deck: SimDeck;
  opts: SimOptions;
}

/** The owner's rules, then a shipped one for every card of the deck without. */
const deckRules = ({ rows, behaviors, defaults }: AnalysisRules) =>
  effectiveBehaviors(
    rows.flatMap((r) => (r.oracle ? [r.oracle] : [])),
    behaviors,
    defaults,
  );

/**
 * The token cards the deck's rules name out of the card database (a Moloid, an
 * Everywhere), by oracle id: what to load before assembling. Shipped rules
 * count, so a card nobody wrote a rule for can still ask for one.
 */
export function analysisTokenIds(rules: AnalysisRules): string[] {
  return namedTokenIds(deckRules(rules).behaviors.values());
}

export function assembleAnalysis(input: AnalysisInput): AnalysisRun {
  const { tokenOracles, keep } = input;
  const opts: SimOptions = {
    ...defaultSimOptions(input.format, input.onPlay),
    ...input.settings,
    ...(keep ? { keepMin: keep.min, keepMax: keep.max } : {}),
  };
  const own = deckRules(input);
  // A token found by name gets the shipped rule written for it too (a
  // Treasure found by name still cracks), the same way the deck's cards do.
  const all = tokenOracles && tokenOracles.size > 0 ? effectiveBehaviors(tokenOracles.values(), own.behaviors, input.defaults) : own;
  const deck = buildSimDeck(
    input.rows,
    all.behaviors,
    keep?.query,
    new Set([...own.defaulted, ...all.defaulted]),
    tokenOracles,
    input.goals,
    // The same number the games stop at, so a goal is never cut to one turn
    // count and played to another.
    opts.maxTurn,
    input.tags ?? NO_ORACLE_TAGS,
  );
  return { deck, opts };
}
