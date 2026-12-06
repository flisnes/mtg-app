// A golden deck, assembled the way the analysis page assembles a real one:
// through src/analysisInput.ts. The test, the seed picker and the bench all
// come this way, so none of them can deal from a deck the page would not build.
import { compileBehavior, sanitizeCardBehavior, type CardBehavior } from '../../../shared/src/behavior.js';
import type { OracleCard } from '../../../shared/src/card.js';
import { analysisTokenIds, assembleAnalysis, type AnalysisRules, type AnalysisRun } from '../../src/analysisInput.js';
import { loadDefaults, NO_DEFAULTS, PREWRITTEN_ONLY } from '../../src/defaults.js';
import { QUICK_GAMES } from '../../src/simConfig.js';
import type { GoldenDeck } from './decks.js';

// loadDefaults falls back to the hand-picked set when the file fails to load,
// which is right for the app and would quietly snapshot the wrong deck here.
const SHIPPED = await loadDefaults();
if (SHIPPED === PREWRITTEN_ONLY) throw new Error('edhDefaults.json did not load');

export function assembleGolden(d: GoldenDeck): AnalysisRun {
  const behaviors = new Map<string, CardBehavior>();
  for (const [o, raw] of d.behaviors ?? []) {
    // The app sanitizes before it builds, so the golden runs what a saved
    // rule becomes. A rule that does not survive is a typo in the deck set,
    // and a typo that silently compiled to nothing would snapshot nothing.
    const clean = sanitizeCardBehavior(raw);
    if (!clean || !compileBehavior(clean)) throw new Error(`${d.id}: the rule on ${o.name} does not survive sanitizing`);
    behaviors.set(o.oracleId, clean);
  }
  const rules: AnalysisRules = { rows: d.rows, behaviors, defaults: d.shipped ? SHIPPED : NO_DEFAULTS };
  // The page asks the card database for these; here the deck brings its own.
  const known = new Map((d.tokens ?? []).map((t) => [t.oracleId, t]));
  const tokenOracles = new Map<string, OracleCard>();
  for (const id of analysisTokenIds(rules)) {
    const token = known.get(id);
    if (token) tokenOracles.set(id, token);
  }
  const { format: _format, onPlay = true, ...settings } = d.opts ?? {};
  return assembleAnalysis({
    ...rules,
    tokenOracles,
    keep: d.keep,
    goals: d.goals,
    // `format: undefined` is a deck saying it has none, which is not the same
    // as a deck saying nothing.
    format: d.opts && 'format' in d.opts ? d.opts.format : 'commander',
    onPlay,
    settings: { games: QUICK_GAMES, ...settings },
  });
}
