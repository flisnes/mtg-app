import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BASIC_BY_COLOR,
  BEHAVIOR_AMOUNTS,
  BEHAVIOR_AMOUNT_OPS,
  BEHAVIOR_FROM_ZONES,
  BEHAVIOR_KEYWORDS,
  BEHAVIOR_MANA_COLORS,
  BEHAVIOR_PICKS,
  BEHAVIOR_STEPS,
  BEHAVIOR_TOKENS,
  BEHAVIOR_TRIGGERS,
  BEHAVIOR_TYPES,
  BEHAVIOR_ZONES,
  CARD_BEHAVIOR_VERSION,
  CAST_OPTIONS,
  cleanCost,
  cleanKeywords,
  describeCost,
  MAX_COST_N,
  MAX_CAST_N,
  MAX_LOOK,
  MAX_CAST_OPTIONS,
  MAX_TOKEN_PT,
  normalizeCost,
  ruleKind,
  stepFits,
  type CastOption,
  type CastOptionKind,
  type RuleKind,
  MAX_BEHAVIOR_AMOUNT,
  MAX_BEHAVIOR_QUERY,
  MAX_BEHAVIOR_RULES,
  MAX_BEHAVIOR_STEPS,
  MAX_QUERY_X,
  X_VARIANTS,
  behaviorFromEffect,
  decodeEffectProfile,
  decodeFetchProfile,
  decodeManaProfile,
  describeBehavior,
  describeDredge,
  describeExtraLand,
  describeFetch,
  describeLandRamp,
  describeManaSource,
  describeRitual,
  devotionColors,
  manaStepColors,
  normalizeManaColors,
  queryHasX,
  compileBehavior,
  sanitizeCardBehavior,
  substituteQueryX,
  type ActivationCost,
  type BehaviorAmount,
  type BehaviorAmountKind,
  type BehaviorAmountOp,
  type BehaviorPick,
  type BehaviorRule,
  type BehaviorStep,
  type BehaviorStepKind,
  type BehaviorTrigger,
  type BehaviorZone,
  type CardBehavior,
  type EffectProfile,
  GRANT_CASTS,
  grantCastInfo,
  isOppTrigger,
  MAX_TAX,
  type OracleCard,
} from '@mtg/shared';
import { Icon } from './icons.js';
import { ManaCost } from './ManaCost.js';
import { setCardBehavior } from '../db/dataAccess.js';
import { otherDeckBehaviors, type BorrowableBehavior } from '../db/behaviors.js';
import { getOracleCardsRaw, searchTokenCards } from '../db/queries.js';
import { compileCardQuery, toSearchableEntry, type SearchableEntry } from '@mtg/shared';
import type { GroupRow } from '@mtg/sim';
import { HowWorked } from './HowWorked.js';
import { PolicySpread } from './PolicySpread.js';
import { isNonDeckCard } from '../deck/legality.js';
import type { QueueCard, QueueReason } from '@mtg/sim';
import { templatesFor, type Template } from '@mtg/sim';
import { gapWords, type ShippedDefaults } from '@mtg/sim';
import {
  KW_HASTE,
  describeAttach,
  describeCastWays,
  describeCombatKeywords,
  printedAdditionalSacrifice,
  printedAttach,
  printedCastOptions,
  printedCounter,
  printedDredge,
  printedKeywords,
  printedRemoval,
  printedToxic,
} from '@mtg/sim';
import { useOracleTags } from '../cardDb/useOracleTags.js';
import {
  COMBAT_POLICIES,
  INTERACTION_POLICIES,
  OPPONENT_OPTIONS,
  PAY_POLICIES,
  SPEND_POLICIES,
  TEMPO_POLICIES,
  type PolicyOption,
  type SpendRun,
  type SimPolicy,
  type SimRuleFires,
} from '@mtg/sim';

/** The table's numbers from the last run (rebuild plan E4), for the line under the pickers. */
interface TableSummary {
  oppSpells: number;
  answers: number;
}

// "What does this card actually do?", answered by the person holding it.
//
// The card database reads oracle text conservatively on purpose (see
// effectProfile.ts rule 2), so most of a deck reaches the simulator as a blank
// and the coverage line on the trajectory panel exists to admit it. This is the
// way out that does not need a rules engine: pick a trigger, pick what happens,
// pick where the number comes from, and the sequencer plays it out.
//
// Two screens in one sheet rather than two stacked sheets. The list is a
// picker, the editor is what the picker is for, and a sheet on a sheet on a
// sheet is three tap guards and two backdrops deep on a phone.

/** One distinct card in the deck, with whatever is currently known about it. */
interface BehaviorCard {
  oracleId: string;
  name: string;
  copies: number;
  /** An `{X}` in the printed cost, so "the mana you spent on X" is a real number. */
  hasX: boolean;
  /** What the card database reads, or null when it reads nothing. */
  derived: EffectProfile | null;
  /**
   * The other half of the database's reading: land ramp, off the mana profile
   * rather than the effect profile. A phrase, not rules — see describeLandRamp.
   */
  ramp: string | null;
  /** And the third: a fetchland's search, off the fetch profile. Same deal. */
  fetch: string | null;
  /** And the fourth: a ritual's burst, off the mana profile. Same deal again. */
  ritual: string | null;
  /**
   * And the fifth: extra land drops, off the mana profile. The last of the five
   * to get a line here, and the one that most needed one — an Arboreal Grazer
   * read as an Exploration sat in this list saying "Do nothing" while the
   * simulator handed it a land drop every turn for the rest of the game.
   */
  extraLand: string | null;
  /** A printed Dredge N, or 0. Like haste, a keyword: it holds whatever else is written, unless a graveyard rule says another number. */
  dredge: number;
  /** An Equipment's or Aura's printed bonus, as a phrase, or null. Read off the card and not replaced by a rule. */
  attach: string | null;
  /** Printed lifelink, infect, toxic and double strike, as a phrase, or null. Keywords, so a rule adds to them. */
  combat: string | null;
  /**
   * A printed counterspell or creature removal (rebuild plan E4), as a phrase,
   * or null. Read off the first sentence; what it answers is the table.
   */
  answer: string | null;
  /**
   * The other ways the card prints to cast it (rebuild plan §6 step 4), as a
   * phrase, or null: evoke, foretell, convoke, a printed "as an additional
   * cost, sacrifice". An option written under "Cast it another way" replaces
   * the printed one of the same kind.
   */
  castWays: string | null;
  /**
   * And what the card *is*: a land, a rock, a mana creature. The one reading a
   * rule written here does not replace, listed anyway because every effect the
   * simulator gives a card belongs on this screen — including the ones nobody
   * gets to argue with.
   */
  source: string | null;
  /** What the user said, or null when they have not said anything. */
  authored: CardBehavior | null;
  /**
   * The card itself, shown above the editor. Writing a rule means reading the
   * card, and reading it off a name alone is a memory test nobody asked for.
   */
  image: string | null;
  /**
   * The front face is something that stays on the battlefield, so "when it
   * enters" is a moment this card actually has. A sorcery does not get offered
   * one — see TriggerOption.permanentOnly.
   */
  permanent: boolean;
  /** And a creature, which is the one that can attack. */
  creature: boolean;
  /** Scryfall tag indices, for the starting points (rebuild plan C5). */
  tags: readonly number[];
  /** The tokens the card database says it makes, as oracle ids: the token picker offers these first. */
  tokens: readonly string[];
  /**
   * The rule that ships with the app for this card, played whenever this deck
   * has not written its own (notes/edh-top, and C5's pre-written set).
   */
  shipped: CardBehavior | null;
  /**
   * Read by hand and found nothing to write yet: what it waits on, or an empty
   * list for a card that is right as nothing. Null when nobody has looked.
   */
  idle: readonly string[] | null;
}

/** "When you play it", straight out of the catalog so it is said in one place. */
const PLAY_LEAD = BEHAVIOR_TRIGGERS.find((t) => t.id === 'play')!.lead;

/** The front face decides it: a Murder never enters anything. */
const isPermanent = (typeLine: string) =>
  /\b(Creature|Artifact|Enchantment|Planeswalker|Battle|Land)\b/i.test(typeLine.split('//')[0] ?? '');
const isCreature = (typeLine: string) => /\bCreature\b/i.test(typeLine.split('//')[0] ?? '');

/** What an Equipment or Aura is read as giving your best attacker, or null. */
const attachPhrase = (o: OracleCard): string | null => {
  const a = printedAttach(o.typeLine, o.oracleText);
  return a ? describeAttach(a) : null;
};

/**
 * The printed ways to cast a card, with its printed additional sacrifice, as
 * one phrase, or null. The kicker read depends on a rule reading "the times
 * it was kicked", so the rule that would play is passed along.
 */
const castWaysPhrase = (o: OracleCard, behavior: CardBehavior | null): string | null => {
  const ways = describeCastWays(printedCastOptions(o.oracleText, compileBehavior(behavior ?? undefined)));
  const sac = printedAdditionalSacrifice(o.oracleText);
  const sacWords = sac === null ? null : `Sacrifices ${sac === '' ? 'a permanent' : sac === 't:creature' ? 'a creature' : `a permanent matching ${sac}`} as it is cast, and waits in hand until there is one`;
  return [ways, sacWords].filter(Boolean).join('. ') || null;
};

/** Every derived reading, not some of them. A fetchland and an Exploration were both missing from this test once. */
const isRead = (c: BehaviorCard) =>
  !!(c.derived || c.ramp || c.fetch || c.ritual || c.extraLand || c.source || c.dredge || c.attach || c.combat || c.castWays || c.answer);

/** What a card answers across the table, read off its first sentence (rebuild plan E4). */
function answerPhrase(o: OracleCard): string | null {
  const front = (o.typeLine ?? '').split(' // ')[0] ?? '';
  if (/\bInstant\b/i.test(front)) {
    const c = printedCounter(o.oracleText);
    if (c === 1) return "Counters an opponent's spell";
    if (c === 2) return "Counters an opponent's creature spell";
    if (c === 3) return "Counters an opponent's noncreature spell";
  }
  if (/\b(Instant|Sorcery)\b/i.test(front) && printedRemoval(o.oracleText)) return 'Removes a creature an opponent controls';
  return null;
}

/**
 * What a hand-reviewed card still waits on. The review listed "equipment and
 * auras" on every Sword; now that the bonus is read, that word is answered
 * and only the rest is still a gap. Null when nobody has looked.
 */
const openGaps = (c: BehaviorCard): readonly string[] | null => {
  if (!c.idle) return null;
  if (!c.attach) return c.idle;
  const rest = c.idle.filter((g) => g !== 'attach');
  // Reviewed as waiting only on the attach: nothing left to wait on, and not "right as nothing" either.
  return rest.length === 0 && c.idle.length > 0 ? null : rest;
};

/**
 * The deck's distinct cards, merged the way buildSimDeck merges them: by
 * oracleId, across the mainboard and the command zone. A behavior is authored
 * against a card, not against a slot, so two slots of the same card are one
 * row here and one row in the database.
 */
function behaviorCards(rows: readonly GroupRow[], behaviors: ReadonlyMap<string, CardBehavior>, defaults: ShippedDefaults): BehaviorCard[] {
  const byOracle = new Map<string, BehaviorCard>();
  for (const r of rows) {
    const o = r.oracle;
    if (!o || r.quantity <= 0) continue;
    if (r.board !== 'main' && r.board !== 'commander') continue;
    if (isNonDeckCard(o)) continue;
    const existing = byOracle.get(o.oracleId);
    if (existing) {
      existing.copies += r.quantity;
      continue;
    }
    byOracle.set(o.oracleId, {
      oracleId: o.oracleId,
      name: o.name,
      copies: r.quantity,
      hasX: /\{X\}/i.test(o.manaCost ?? ''),
      derived: decodeEffectProfile(o.effect),
      ramp: describeLandRamp(decodeManaProfile(o.mana)),
      // Only when it makes no mana of its own. A Krosan Verge taps for {C} and
      // the sequencer files it as the colorless land it is, search dropped.
      fetch: o.produces ? null : describeFetch(decodeFetchProfile(o.fetch)),
      ritual: describeRitual(decodeManaProfile(o.mana), o.produces),
      extraLand: describeExtraLand(decodeManaProfile(o.mana)),
      dredge: printedDredge(o.oracleText),
      attach: attachPhrase(o),
      // Only on a creature: an Equipment's "has lifelink" is the attach line's.
      combat: isCreature(o.typeLine) ? describeCombatKeywords(printedKeywords(o.oracleText), printedToxic(o.oracleText)) : null,
      answer: answerPhrase(o),
      castWays: castWaysPhrase(o, behaviors.get(o.oracleId) ?? defaults.behaviors.get(o.name) ?? null),
      // Sick is a creature without haste, off the type line: a Dryad Arbor too.
      source: describeManaSource(decodeManaProfile(o.mana), o.produces, isCreature(o.typeLine) && !(printedKeywords(o.oracleText) & KW_HASTE)),
      authored: behaviors.get(o.oracleId) ?? null,
      image: o.imageNormal ?? o.imageSmall ?? null,
      permanent: isPermanent(o.typeLine),
      creature: isCreature(o.typeLine),
      tags: o.tags ?? [],
      tokens: o.tokenOracleIds ?? [],
      shipped: defaults.behaviors.get(o.name) ?? null,
      idle: defaults.idle.get(o.name) ?? null,
    });
  }
  return [...byOracle.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The line under a card's name in the list. */
function summaryOf(card: BehaviorCard): string {
  const lines = describeBehavior(card.authored ?? card.shipped ?? behaviorFromEffect(card.derived));
  if (lines.length > 0) return lines.join('. ');
  // A Harrow used to read "Do nothing" here while the simulator was ramping off
  // it, which is exactly the card somebody then writes out by hand.
  if (card.ramp) return `${PLAY_LEAD}: ${card.ramp}`;
  if (card.fetch) return `${PLAY_LEAD}: ${card.fetch}`;
  if (card.ritual) return `${PLAY_LEAD}: ${card.ritual}`;
  if (card.extraLand) return `${PLAY_LEAD}: ${card.extraLand}`;
  // No lead on this one: a Forest taps for green whenever you like, which is
  // not a thing that happens when you play it.
  if (card.attach) return card.attach;
  if (card.source) return card.source;
  if (card.dredge) return `Dredge ${card.dredge}`;
  if (card.combat) return card.combat;
  if (card.answer) return card.answer;
  if (card.castWays) return card.castWays;
  return 'Do nothing';
}

/**
 * The "Plays out as" line: the draft if there is one, otherwise whatever the
 * card database read.
 *
 * Every derived reading, not the three that happened to be listed. Saying
 * "blank" under an Exploration is exactly what sends someone off to write a
 * rule the card already had — which was the whole complaint, one screen up.
 */
function playsOutAs(card: BehaviorCard, preview: readonly BehaviorRule[], cast: readonly CastOption[]): string {
  if (preview.length > 0 || cast.length > 0) return describeBehavior({ v: CARD_BEHAVIOR_VERSION, rules: [...preview], cast: [...cast] }).join('. ');
  const derived = card.ramp ?? card.fetch ?? card.ritual ?? card.extraLand;
  if (derived) return `${PLAY_LEAD}: ${derived}, read from the card`;
  if (card.dredge) return `Dredge ${card.dredge}, printed on the card.`;
  if (card.attach) return `${card.attach}, read from the card.`;
  if (card.combat) return `${card.combat}, printed on the card.`;
  if (card.answer) return `${card.answer}, read from the card.`;
  if (card.castWays) return `${card.castWays}, printed on the card.`;
  // A Forest is not a blank, it is a Forest. The line under this one says so.
  if (card.source) return 'Nothing beyond what it is.';
  return 'Nothing. In the simulator this card does nothing.';
}

const NO_OFFERS: ReadonlyMap<string, BorrowableBehavior[]> = new Map();

/** A behavior's content for comparing two of them: its rules and its other ways to cast. */
const shapeOf = (b: { rules: readonly BehaviorRule[]; cast?: readonly CastOption[] }): string =>
  JSON.stringify({ rules: b.rules, cast: b.cast ?? [] });

/** "Elves", "Elves and Gruul", "Elves and 2 more". */
function deckNames(decks: readonly string[]): string {
  if (decks.length <= 2) return decks.join(' and ');
  return `${decks[0]} and ${decks.length - 1} more`;
}

/** How many of the deck's distinct cards a move step's criteria would find. */
interface DeckMatcher {
  total: number;
  /** A range rather than a number, because a `[X]` query has one answer per X. */
  count: (q: string) => { min: number; max: number; varies: boolean };
}

export function CardBehaviorPanel({
  deckId,
  rows,
  behaviors,
  defaults,
  policy,
  onPolicy,
  openId,
  onOpenId,
  queue,
  onSaved,
  fires,
  table,
  onWatch,
  spread,
  spreadStale,
}: {
  deckId: string;
  rows: readonly GroupRow[];
  behaviors: ReadonlyMap<string, CardBehavior>;
  /** Rules that ship with the app, played for any card this deck has not written. */
  defaults: ShippedDefaults;
  /** How the sequencer plays the deck. The other half of "what does this card do". */
  policy: SimPolicy;
  onPolicy: (policy: SimPolicy) => void;
  /** The card in the editor. Held by the page so another tab can open one. */
  openId: string | null;
  onOpenId: (oracleId: string | null) => void;
  /** Blank cards worth writing, best first, or null with no tag vocabulary. */
  queue: readonly QueueCard[] | null;
  /** A rule was written or cleared: what was there before, for Undo. */
  onSaved: (oracleId: string, name: string, before: CardBehavior | null, cleared: boolean) => void;
  /** How often each saved trigger ran in the last run, or undefined before one. */
  fires: readonly SimRuleFires[] | undefined;
  /** The table's numbers from the last run, or undefined before one. */
  table: TableSummary | undefined;
  /** Open one game with this card's lines picked out. */
  onWatch: (oracleId: string) => void;
  /** Every spend order's short run (rebuild plan C6), or undefined before one. */
  spread: readonly SpendRun[] | undefined;
  /** `spread` is from before the latest change. */
  spreadStale: boolean;
}) {
  const cards = useMemo(() => behaviorCards(rows, behaviors, defaults), [rows, behaviors, defaults]);
  // Rules for these cards in the user's other decks (rebuild plan C4). Live,
  // so a rule written in one tab is on offer in the other.
  const borrowable = useLiveQuery(() => otherDeckBehaviors(deckId), [deckId]) ?? NO_OFFERS;
  const setOpenId = onOpenId;
  const open = openId ? (cards.find((c) => c.oracleId === openId) ?? null) : null;

  // The same query engine the search bar uses, pointed at this deck. It runs on
  // every keystroke in the criteria box so a typo is a number that drops to
  // zero rather than a rule that quietly does nothing eight turns deep in a
  // simulation nobody can see into. `otag:` resolves against `tags`, so a count
  // typed before the vocabulary landed corrects itself when it does.
  const tags = useOracleTags();
  const matcher = useMemo<DeckMatcher>(() => {
    const entries: SearchableEntry[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const o = r.oracle;
      if (!o || r.quantity <= 0) continue;
      if (r.board !== 'main' && r.board !== 'commander') continue;
      if (seen.has(o.oracleId) || isNonDeckCard(o)) continue;
      seen.add(o.oracleId);
      entries.push(toSearchableEntry(o));
    }
    const one = (q: string) => {
      const compiled = compileCardQuery(q, tags.resolve);
      if (compiled.isEmpty) return entries.length;
      let n = 0;
      for (const e of entries) if (compiled.matches(e)) n++;
      return n;
    };
    return {
      total: entries.length,
      count: (q: string) => {
        if (!queryHasX(q)) {
          const n = one(q);
          return { min: n, max: n, varies: false };
        }
        // Twenty-one parses per keystroke, over a deck's worth of cards. It is
        // the same enumeration buildSimDeck does, and the point is the same:
        // the range tells you the query is sane at both ends of X, which one
        // number picked out of the middle would not.
        let min = Infinity;
        let max = 0;
        for (let x = 0; x < X_VARIANTS; x++) {
          const n = one(substituteQueryX(q, x));
          if (n < min) min = n;
          if (n > max) max = n;
        }
        return { min: min === Infinity ? 0 : min, max, varies: true };
      },
    };
  }, [rows, tags]);

  // The panel is a tab on a page now, not a sheet with its own scroll, so a
  // card opened from far down the list would open its editor off screen.
  const top = useRef<HTMLDivElement | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    // Not on mount: switching to the tab already lands at its top.
    if (!opened.current) {
      opened.current = true;
      return;
    }
    top.current?.scrollIntoView({ block: 'start' });
  }, [openId]);

  return (
    <div ref={top} className="behavior-panel">
      {open ? (
        <BehaviorEditor
          key={open.oracleId}
          deckId={deckId}
          card={open}
          matcher={matcher}
          onBack={() => setOpenId(null)}
          onSaved={onSaved}
          fires={fires?.filter((f) => f.oracleId === open.oracleId)}
          onWatch={() => onWatch(open.oracleId)}
          offers={borrowable.get(open.oracleId) ?? []}
        />
      ) : (
        <BehaviorList
          cards={cards}
          queue={queue}
          policy={policy}
          onPolicy={onPolicy}
          onOpen={setOpenId}
          borrowable={borrowable}
          spread={spread}
          spreadStale={spreadStale}
          table={table}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/** The chip on a queued row: why it is worth writing. */
const REASON_LABEL: Record<QueueReason, string> = { draw: 'draws', ramp: 'ramps', tutor: 'tutors', engine: 'engine' };

/**
 * A queue, then the rest. The queue (rebuild plan C1) is the cards the tags say
 * should be drawing, ramping, tutoring or building something and the simulator
 * plays as nothing, best first, because that is the only list on this screen
 * that moves a number. Your own work next, since it is what you came back to
 * change. The two lists that need no attention fold away: blanks the tags have
 * nothing to say about (removal, beaters, which do nothing here and should
 * not), and everything the card database already reads.
 *
 * With no tag vocabulary there is no queue to build, so the blanks stay open
 * under one heading as before: we cannot tell which of them are fine.
 */
function BehaviorList({
  cards,
  queue,
  policy,
  onPolicy,
  onOpen,
  borrowable,
  spread,
  spreadStale,
  table,
}: {
  cards: BehaviorCard[];
  queue: readonly QueueCard[] | null;
  policy: SimPolicy;
  onPolicy: (policy: SimPolicy) => void;
  onOpen: (oracleId: string) => void;
  /** Rules for the same card in the user's other decks. */
  borrowable: ReadonlyMap<string, BorrowableBehavior[]>;
  spread: readonly SpendRun[] | undefined;
  spreadStale: boolean;
  table: TableSummary | undefined;
}) {
  const authored = cards.filter((c) => c.authored);
  const shipped = cards.filter((c) => !c.authored && c.shipped);
  const blank = cards.filter((c) => !c.authored && !c.shipped && !isRead(c));
  const read = cards.filter((c) => !c.authored && !c.shipped && isRead(c));
  // In the queue's order, not the list's. Only blanks: the queue is built off
  // the simulator's deck and this list off the rows, and a card the two
  // disagree about is better left where the list put it than shown twice.
  const byId = new Map(blank.map((c) => [c.oracleId, c]));
  const reasons = new Map<string, QueueReason>();
  const queued: BehaviorCard[] = [];
  for (const q of queue ?? []) {
    const c = byId.get(q.oracleId);
    if (!c || reasons.has(q.oracleId)) continue;
    reasons.set(q.oracleId, q.reason);
    queued.push(c);
  }
  // A blank you already wrote in another deck is one tap from done, so it does
  // not fold away with the blanks that need nothing.
  const ready = (c: BehaviorCard) => borrowable.has(c.oracleId);
  const elsewhere = blank.filter((c) => !reasons.has(c.oracleId) && ready(c));
  // Read by hand and waiting on something the simulator does not model yet.
  const waiting = blank.filter((c) => !reasons.has(c.oracleId) && !ready(c) && !!openGaps(c)?.length);
  const quiet = blank.filter((c) => !reasons.has(c.oracleId) && !ready(c) && !openGaps(c)?.length);

  if (cards.length === 0) {
    return <p className="fine-print">Nothing in the mainboard yet.</p>;
  }

  return (
    <>
      <PolicyPicker policy={policy} onPolicy={onPolicy} table={table} />
      <PolicySpread runs={spread} current={policy.spend} stale={spreadStale} onSpend={(spend) => onPolicy({ ...policy, spend })} />
      <h4 className="deck-stats-head">What each card does</h4>
      <p className="fine-print">
        The card database only reads what a card always does for you as it resolves. Anything behind a trigger or an "if" does
        nothing in the simulator until you write it here.
      </p>
      <HowWorked>
        <p className="fine-print">
          A rule can touch your hand, library, graveyard, exile and battlefield, and moves cards between them with the card search
          syntax. It replaces what the card <em>does</em>; what the card <em>is</em> stays, so a land still makes its mana
          unless you write its mana ability yourself. A rule can also make tokens, put counters on the card, grant +X/+X or a
          type while the card is out, and add other ways to cast it (kicker, flashback, suspend).
        </p>
        <p className="fine-print">
          Cards you write play out exactly as written, so for this deck the curves stop being a pure floor. The chip at the top
          says how many of your cards the simulator plays out.
        </p>
        {queue && (
          <p className="fine-print">
            "Write these first" is every card that does nothing yet and that Scryfall's tags call draw, ramp, a tutor or an engine
            (card advantage, recursion, repeatable tokens). Your commander leads, since every game has it. Then draw and ramp, which
            Flow and Mana measure directly, then tutors and engines, cheapest first because a card cast early works for more of the
            turns counted.
          </p>
        )}
        <p className="fine-print">
          The most-played Commander cards come with a rule written for them by hand, and the simulator plays it until you write
          your own. Those rules err low: where a card does more than a rule can say, the rest is left out. A card you wrote in
          another deck brings that rule along too, one tap in the card's editor.
        </p>
      </HowWorked>
      {queue ? (
        <>
          <Section title={`Write these first (${queued.length})`} cards={queued} reasons={reasons} onOpen={onOpen} borrowable={borrowable} suggest />
          <Section
            title={`Ready to use (${elsewhere.length})`}
            cards={elsewhere}
            onOpen={onOpen}
            borrowable={borrowable}
            suggest
          />
          <Section title={`Yours (${authored.length})`} cards={authored} onOpen={onOpen} />
          <Section title={`Written for you (${shipped.length})`} cards={shipped} onOpen={onOpen} folded />
          <Section title={`Waits on the simulator (${waiting.length})`} cards={waiting} onOpen={onOpen} folded />
          <Section title={`Right as nothing (${quiet.length})`} cards={quiet} onOpen={onOpen} borrowable={borrowable} folded />
        </>
      ) : (
        <>
          <Section title={`Yours (${authored.length})`} cards={authored} onOpen={onOpen} />
          <Section title={`Written for you (${shipped.length})`} cards={shipped} onOpen={onOpen} folded />
          <Section title={`Does nothing yet (${blank.length})`} cards={blank} onOpen={onOpen} borrowable={borrowable} suggest />
        </>
      )}
      <Section title={`From the card's text (${read.length})`} cards={read} onOpen={onOpen} borrowable={borrowable} folded />
    </>
  );
}

/**
 * How the simulator plays the deck, as three dropdowns.
 *
 * It lives on this screen rather than beside the charts because it is the same
 * question the rest of the screen asks, one level up. Down there you tell the
 * sequencer what a card does; up here you tell it what you would do with the
 * cards. A deck whose every card is written out perfectly and is then played
 * back-to-front is still not your deck.
 *
 * Every one of them changes a number somebody is going to quote, so each has
 * to be a sentence you could defend at a table — which is also why the chosen
 * one says what it means underneath rather than hiding the explanation in a
 * tooltip nobody on a phone can reach.
 *
 * The table (rebuild plan E4) sits under the same heading: who is across from
 * you and what they do is the other half of how a game goes, and the
 * interaction picker only means anything with somebody there.
 */
function PolicyPicker({ policy, onPolicy, table }: { policy: SimPolicy; onPolicy: (policy: SimPolicy) => void; table: TableSummary | undefined }) {
  const seated = policy.opponents > 0;
  return (
    <>
      <h4 className="deck-stats-head">How it plays the deck</h4>
      <div className="behavior-policy">
        <PolicyField
          label="Spend the turn"
          value={policy.spend}
          options={SPEND_POLICIES}
          onChange={(spend) => onPolicy({ ...policy, spend })}
        />
        <PolicyField
          label="Combat"
          value={policy.combat}
          options={COMBAT_POLICIES}
          onChange={(combat) => onPolicy({ ...policy, combat })}
        />
        <PolicyField
          label="Interaction"
          value={policy.interaction}
          options={INTERACTION_POLICIES}
          onChange={(interaction) => onPolicy({ ...policy, interaction })}
        />
      </div>
      <h4 className="deck-stats-head">The table</h4>
      <div className="behavior-policy">
        <PolicyField
          label="Opponents"
          value={policy.opponents}
          options={OPPONENT_OPTIONS}
          onChange={(opponents) => onPolicy({ ...policy, opponents })}
        />
        {seated && (
          <PolicyField label="Their pace" value={policy.tempo} options={TEMPO_POLICIES} onChange={(tempo) => onPolicy({ ...policy, tempo })} />
        )}
        {seated && <PolicyField label="Taxes" value={policy.pay} options={PAY_POLICIES} onChange={(pay) => onPolicy({ ...policy, pay })} />}
      </div>
      <p className="fine-print">
        {seated
          ? `A thin table: each opponent draws and casts after your turn, about half their spells are creatures, and nothing of theirs attacks, blocks or dies on its own. It is there so Rhystic Study has something to draw off, a counterspell something to hit and removal something to kill.${
              table ? ` Over a game they cast ${table.oppSpells.toFixed(1)} spells between them and this deck answered ${table.answers.toFixed(1)}.` : ''
            }`
          : 'Nobody is across the table, so these are about your own sequencing, and every card that watches an opponent reads as nothing.'}{' '}
        Every simulated number follows these: pick the way you would actually play.
      </p>
    </>
  );
}

function PolicyField<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly PolicyOption<T>[];
  onChange: (value: T) => void;
}) {
  const chosen = options.find((o) => o.id === value);
  return (
    <label className="field">
      <span>{label}</span>
      <select value={String(value)} onChange={(e) => onChange((options.find((o) => String(o.id) === e.target.value) ?? options[0]!).id)}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {chosen && <span className="behavior-policy-hint">{chosen.hint}</span>}
    </label>
  );
}

function Section({
  title,
  cards,
  reasons,
  folded,
  onOpen,
  borrowable,
  suggest,
}: {
  title: string;
  cards: BehaviorCard[];
  /** Why each card is queued, shown as a chip on the row. */
  reasons?: ReadonlyMap<string, QueueReason>;
  /** Behind a disclosure: a list you only open to look something up. */
  folded?: boolean;
  onOpen: (oracleId: string) => void;
  /** Only passed for cards without a rule here: the line under the name says what another deck wrote. */
  borrowable?: ReadonlyMap<string, BorrowableBehavior[]>;
  /** Blanks: an offer from another deck, when there is one, replaces "Do nothing" under its name. */
  suggest?: boolean;
}) {
  if (cards.length === 0) return null;
  const list = (
    <ul className="behavior-list">
      {cards.map((card) => {
        const reason = reasons?.get(card.oracleId);
        const offer = card.authored || !suggest ? undefined : borrowable?.get(card.oracleId)?.[0];
        // A read card says what was read; a Sword with its bonus read is not "waiting".
        const gaps = openGaps(card);
        const waits = !card.authored && !card.shipped && !isRead(card) && gaps?.length ? gaps : null;
        return (
          <li key={card.oracleId}>
            <button type="button" className="behavior-row" onClick={() => onOpen(card.oracleId)}>
              <span className="behavior-row-text">
                <span className="behavior-row-name">
                  {card.copies > 1 && <span className="behavior-row-qty">{card.copies}×</span>}
                  {card.name}
                </span>
                {offer ? (
                  <span className="behavior-row-what behavior-row-offer">
                    In {deckNames(offer.decks)}: {describeBehavior(offer.behavior).join('. ')}
                  </span>
                ) : waits ? (
                  <span className="behavior-row-what">Needs {gapWords(waits)}, which the simulator does not model yet</span>
                ) : (
                  <span className="behavior-row-what">{summaryOf(card)}</span>
                )}
              </span>
              {card.authored && <span className="behavior-tag">yours</span>}
              {!card.authored && card.shipped && <span className="behavior-tag">default</span>}
              {reason && <span className="behavior-tag behavior-tag-why">{REASON_LABEL[reason]}</span>}
              <Icon name="chevronRight" />
            </button>
          </li>
        );
      })}
    </ul>
  );
  if (folded) {
    return (
      <details className="behavior-fold">
        <summary className="deck-stats-head">{title}</summary>
        {list}
      </details>
    );
  }
  return (
    <>
      <h4 className="deck-stats-head">{title}</h4>
      {list}
    </>
  );
}

// ---------------------------------------------------------------------------
// The editor
// ---------------------------------------------------------------------------

const emptyStep = () => ({ op: 'draw' as BehaviorStepKind, x: { kind: 'fixed' as BehaviorAmountKind, n: 1 } });

/**
 * The step without a flag that no longer applies, rather than with it set to
 * `undefined`. A key carrying undefined survives every spread it meets and
 * disappears only at JSON.stringify, which is one save later than the place
 * anybody looking at the draft would expect it to be gone.
 */
function without(step: BehaviorStep, ...keys: (keyof BehaviorStep)[]): BehaviorStep {
  const out = { ...step };
  for (const key of keys) delete out[key];
  return out;
}

/**
 * One color ticked or unticked on a `mana` step.
 *
 * Unticking the last one is refused rather than obeyed: an empty `colors` is
 * how "any color" is *stored*, so obeying it would turn "only black" into "all
 * five" — the opposite of what the tap asked for. "All one color" goes with the
 * second-to-last tick, because one color on offer is already one color.
 */
function toggleManaColor(step: BehaviorStep, letter: string): BehaviorStep {
  const now = manaStepColors(step);
  const raw = now.includes(letter) ? [...now].filter((c) => c !== letter).join('') : now + letter;
  if (!raw) return step;
  const colors = normalizeManaColors(raw);
  const next = colors ? { ...step, colors } : without(step, 'colors');
  return colors.length === 1 ? without(next, 'oneColor') : next;
}

function BehaviorEditor({
  deckId,
  card,
  matcher,
  onBack,
  onSaved,
  fires,
  onWatch,
  offers,
}: {
  deckId: string;
  card: BehaviorCard;
  matcher: DeckMatcher;
  onBack: () => void;
  onSaved: (oracleId: string, name: string, before: CardBehavior | null, cleared: boolean) => void;
  fires: readonly SimRuleFires[] | undefined;
  onWatch: () => void;
  /** This card's rules in the user's other decks, newest first. */
  offers: readonly BorrowableBehavior[];
}) {
  // The draft opens on whatever is true now: your rules if you wrote some,
  // otherwise the card database's reading in the same grammar. Editing what we
  // read and writing your own are deliberately the same gesture — which is also
  // why saving *replaces* the derived reading rather than adding to it.
  // What plays now: your rule, else the one that ships for this card.
  const active = card.authored ?? card.shipped;
  const start = active ?? behaviorFromEffect(card.derived);
  const [rules, setRules] = useState<BehaviorRule[]>(() => (start ? start.rules.map((r) => ({ ...r, steps: [...r.steps] })) : []));
  // Other ways to cast it (rebuild plan F5): kicker, flashback, suspend.
  const [cast, setCast] = useState<CastOption[]>(() => (active?.cast ?? []).map((o) => ({ ...o })));
  const [saving, setSaving] = useState(false);

  const edit = (i: number, next: BehaviorRule) => setRules(rules.map((r, k) => (k === i ? next : r)));

  const save = async () => {
    setSaving(true);
    const kept = rules.filter((r) => r.steps.length > 0);
    // Through the same sanitizer a row off another device goes through, so the
    // stored bytes are normalized the one way: colors in WUBRGC order, flags
    // dropped where they say nothing, all five colors written as none at all.
    // Saving the same rule twice has to be the same row.
    let clean = kept.length > 0 || cast.length > 0 ? sanitizeCardBehavior({ v: CARD_BEHAVIOR_VERSION, rules: kept, cast }) : null;
    // The default saved unchanged is the default, not a rule of yours: storing
    // it would freeze this deck on today's version when the shipped one improves.
    if (clean && card.shipped && shapeOf(clean) === shapeOf(card.shipped)) clean = null;
    await setCardBehavior(deckId, card.oracleId, clean);
    // Saving what was already there changes nothing, and a toast saying so is noise.
    if (JSON.stringify(clean) !== JSON.stringify(card.authored)) onSaved(card.oracleId, card.name, card.authored, clean === null);
    onBack();
  };

  const reset = async () => {
    setSaving(true);
    await setCardBehavior(deckId, card.oracleId, null);
    if (card.authored) onSaved(card.oracleId, card.name, card.authored, true);
    onBack();
  };

  const preview = rules.filter((r) => r.steps.length > 0);
  // What this deck already saved is not an offer, however many decks share it.
  const saved = card.authored ? shapeOf(card.authored) : null;
  const shown = offers.filter((o) => shapeOf(o.behavior) !== saved);
  const drafted = shapeOf({ rules: preview, cast });
  /** A kicker in the draft, so "the times it was kicked" is a number worth offering. */
  const kicker = cast.some((o) => o.kind === 'kicker' || o.kind === 'multikicker');
  // The shipped rule, on offer once this deck has written over it.
  const pre = card.authored && card.shipped && shapeOf(card.shipped) !== saved ? card.shipped : null;
  // Starting points only for a card nobody has written: with a rule of yours or
  // a shipped one, a guess from the tags is a step backwards. And not for one
  // read by hand and found to have nothing worth writing yet.
  const gaps = openGaps(card);
  const tags = useOracleTags();
  const starts: Template[] = active || card.idle ? [] : templatesFor(card, tags.resolve);
  const use = (b: CardBehavior) => {
    setRules(b.rules.map((r) => ({ ...r, steps: [...r.steps] })));
    setCast((b.cast ?? []).map((c) => ({ ...c })));
  };

  return (
    <>
      <button type="button" className="behavior-back" onClick={onBack}>
        <Icon name="chevronLeft" />
        <span>All cards</span>
      </button>

      {/* The card, because a rule is written by reading one. Sized so the type
          line and the rules box are legible on a phone without pushing the
          first dropdown two screens down. */}
      {card.image && <img className="behavior-art" src={card.image} alt={card.name} loading="lazy" />}

      {card.shipped && !card.authored && (
        <p className="fine-print">
          Written for this card by hand and played by default. It errs low: where the card does more than a rule can say, the rest
          is left out. Change anything below and save, and it becomes yours instead.
        </p>
      )}
      {!active && gaps && (
        <p className="fine-print">
          {gaps.length > 0
            ? `Read by hand: ${card.attach ? 'the rest of ' : ''}what this card does needs ${gapWords(gaps)}, which the simulator does not model yet${card.attach ? '' : ', so it plays as nothing'}.`
            : card.combat || card.answer
              ? 'Read by hand: beyond what is read off the card below, nothing on this card changes a simulated game.'
              : 'Read by hand: nothing on this card changes a simulated game, so it is right as nothing.'}
        </p>
      )}
      {card.derived && !active && (
        <p className="fine-print">
          Read off this card's oracle text. Change anything below and it becomes yours instead.
          {card.derived.unknown && ' One of these amounts is a floor we could not read exactly.'}
          {card.derived.tutor && ' The database calls this a tutor; the simulator resolves one as a draw off the top either way.'}
        </p>
      )}
      {/* Land ramp is read off the mana profile rather than the oracle text, so
          it never appeared in the rules below and the card looked blank. It is
          not editable here, but what replaces it has to be said out loud. */}
      {card.ramp && (
        <p className="fine-print">
          The card database reads this as land ramp: <em>{card.ramp}</em>. The simulator picks whichever land best fixes your
          colors. A rule of yours replaces that, so add the ramp as a step if you still want it.
        </p>
      )}
      {card.fetch && (
        <p className="fine-print">
          The card database reads this as a fetchland: <em>{card.fetch}</em>. The simulator fetches whichever land best fixes your
          colors. A rule of yours replaces that search, so add it as a step if you still want it.
        </p>
      )}
      {card.ritual && (
        <p className="fine-print">
          The card database reads this as a ritual: <em>{card.ritual}</em>. The mana is gone at end of turn, so the simulator only
          casts it when something in hand needs that mana now. A rule of yours replaces that; an "Add X mana" step makes mana of
          any color.
        </p>
      )}
      {card.extraLand && (
        <p className="fine-print">
          The card database reads this as extra land drops: <em>{card.extraLand}</em>. They only count when you have a spare land
          in hand. A rule of yours replaces that entirely, which is also how you say the card does not do this.
        </p>
      )}
      {card.source && (
        <p className="fine-print">
          What this card <em>is</em>: <em>{card.source}</em>. That comes from the type line and the printed mana ability, so only
          an "It taps for mana" rule replaces it: a Llanowar Elves taps for green whatever else you tell it to do.
        </p>
      )}
      {card.dredge > 0 && (
        <p className="fine-print">
          Printed on the card: <em>{describeDredge(card.dredge)}</em>. The simulator dredges a spell back whenever it can, and a land
          only when your hand has none. A "While it is in your graveyard" rule replaces the number; nothing else here touches it.
        </p>
      )}
      {card.attach && (
        <p className="fine-print">
          Read off the card: <em>{card.attach}</em>. An Aura waits in hand for a creature of yours, goes on the one that would swing
          hardest with it as it resolves, and goes to the graveyard with it. An Equipment sits on whichever creature would swing
          hardest from the turn after it lands, free of its equip cost, and stays behind when that creature dies. Rules written
          here add to that; nothing replaces it.
        </p>
      )}
      {card.combat && (
        <p className="fine-print">
          Printed on the card: <em>{card.combat}</em>. Lifelink's life wakes any "When you gain life" rule in the deck, once per
          creature that connects. Poison is the opponent's counter: ten of them is the game, and the trajectory tab counts them
          beside the damage.
        </p>
      )}
      {card.answer && (
        <p className="fine-print">
          Read from the card: <em>{card.answer}</em>. With opponents at the table (set under "How it plays the deck"), a counterspell
          held under the answers policy is cast on an opponent's turn at the first spell costing three or more it can hit, and
          removal waits in hand until an opponent has a creature, then takes one off the fullest board. With nobody there it is
          cast as a blank, as before. Rules written here add to that; nothing replaces it.
        </p>
      )}
      {card.castWays && (
        <p className="fine-print">
          Printed on the card: <em>{card.castWays}</em>. The simulator takes the cheap way in only when the mana cost is out of
          reach, and sets a card aside (foretell, plot) only with mana nothing else wants. An option written under "Cast it
          another way" replaces the printed one of its kind; the rest stay as printed.
        </p>
      )}
      {!isRead(card) && !active && !gaps && (
        <p className="fine-print">
          The card database finds nothing on this card it can play out, so in the simulator it does nothing. Add a rule and it
          will.
        </p>
      )}

      {pre && (
        <>
          <h4 className="deck-stats-head">Written for this card</h4>
          <OfferList offers={[{ head: 'Ships with the app', behavior: pre }]} drafted={drafted} onUse={use} />
          <p className="fine-print">
            Read off the card by hand, erring low where the card does more than a rule can say. "Back to the default" below uses
            it again.
          </p>
        </>
      )}

      {shown.length > 0 && (
        <>
          <h4 className="deck-stats-head">From your other decks</h4>
          <OfferList offers={shown.map((o) => ({ head: deckNames(o.decks), behavior: o.behavior }))} drafted={drafted} onUse={use} />
          <p className="fine-print">
            Copies it into the draft below. Save to keep it; the other deck's rule stays as it is.
          </p>
        </>
      )}

      {starts.length > 0 && (
        <>
          <h4 className="deck-stats-head">Start from</h4>
          <OfferList offers={starts.map((t) => ({ head: t.label, behavior: t.behavior }))} drafted={drafted} onUse={use} />
          <p className="fine-print">
            Picked from what Scryfall's tags say the card does. The trigger is the part they know; the number is a guess, so read
            the card and fix it before you save.
          </p>
        </>
      )}

      {rules.map((rule, i) => (
        <RuleEditor
          key={i}
          rule={rule}
          matcher={matcher}
          hasX={card.hasX}
          permanent={card.permanent}
          creature={card.creature}
          kicker={kicker}
          ownTokens={card.tokens}
          onChange={(next) => edit(i, next)}
          onRemove={() => setRules(rules.filter((_r, k) => k !== i))}
        />
      ))}

      {rules.length < MAX_BEHAVIOR_RULES && (
        <button
          type="button"
          className="behavior-add"
          onClick={() => setRules([...rules, { on: 'play', steps: [emptyStep()] }])}
        >
          <Icon name="plus" />
          <span>Add a trigger</span>
        </button>
      )}

      <CastOptionsEditor options={cast} onChange={setCast} permanent={card.permanent} creature={card.creature} />

      <h4 className="deck-stats-head">Plays out as</h4>
      {/* With no rules of your own, what plays out is whatever the database
          read — which for a ramp spell is not nothing, and saying "blank" here
          is what sends someone off to write a rule the card already had. */}
      <p className="deck-stats-verdict">{playsOutAs(card, preview, cast)}</p>
      {/* What the card *is* is not replaced by anything written above, so it is
          said on its own line rather than folded into the sentence. */}
      {card.source && !preview.some((r) => r.on === 'tap') && <p className="fine-print">{card.source}, whatever the rules above say.</p>}
      {active && fires && fires.length > 0 && (
        <FiringCounts
          authored={active}
          fires={fires}
          edited={drafted !== shapeOf(active)}
        />
      )}
      <button type="button" className="behavior-watch" onClick={onWatch}>
        <Icon name="play" />
        <span>Watch it in a game</span>
      </button>

      <div className="sheet-actions">
        {card.authored && (
          <button type="button" onClick={() => void reset()} disabled={saving}>
            {card.shipped ? 'Back to the default' : 'Back to the database'}
          </button>
        )}
        <button type="button" onClick={onBack} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={() => void save()} disabled={saving}>
          Save
        </button>
      </div>
    </>
  );
}

/**
 * Rules on offer, each one tap from the draft: pre-written, from another deck,
 * or a starting point. The button says when the draft already holds it.
 */
function OfferList({
  offers,
  drafted,
  onUse,
}: {
  offers: readonly { head: string; behavior: CardBehavior }[];
  /** The draft's shape, to tell which offer it already is. */
  drafted: string;
  onUse: (behavior: CardBehavior) => void;
}) {
  return (
    <ul className="behavior-offers">
      {offers.map((o, i) => {
        const inDraft = shapeOf(o.behavior) === drafted;
        return (
          <li key={i}>
            <span className="behavior-offer-text">
              <span className="behavior-offer-deck">{o.head}</span>
              <span>{describeBehavior(o.behavior).join('. ')}</span>
            </span>
            <button type="button" disabled={inDraft} onClick={() => onUse(o.behavior)}>
              {inDraft ? 'In the draft' : 'Use this'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const firePct = (p: number) => (p > 0 && p < 0.005 ? 'under 1%' : `${Math.round(p * 100)}%`);

/**
 * How often each saved trigger ran (rebuild plan C3), which is the question a
 * rule nobody can see fire leaves open. Rules on one plain trigger run as one
 * list, so they are one line here; a watched trigger's rules are one line each,
 * named by what they watch for. Read off the saved rules, because those are the
 * ones the run dealt.
 */
function FiringCounts({
  authored,
  fires,
  edited,
}: {
  authored: CardBehavior;
  fires: readonly SimRuleFires[];
  edited: boolean;
}) {
  const compiled = compileBehavior(authored);
  const lines = fires.map((f) => {
    // An ability is named by its price, the way it is printed.
    const lead =
      f.on === 'activate' && f.watch !== undefined
        ? describeCost(compiled?.activate[f.watch]?.cost)
        : f.on === 'graveyard'
          ? 'Dredges instead of drawing'
          : (BEHAVIOR_TRIGGERS.find((t) => t.id === f.on)?.lead ?? f.on);
    const watchedOn = f.on === 'cast' || f.on === 'enters' || f.on === 'dies' || f.on === 'sacrifice' ? f.on : null;
    const q = f.watch !== undefined && watchedOn ? compiled?.[watchedOn][f.watch]?.q : undefined;
    const label = q ? `${lead} (${q})` : lead;
    // Once a game is the usual answer for a play rule and says nothing twice.
    const times = f.perGame >= 1.05 ? `, ${f.perGame.toFixed(1)} times a game` : '';
    return { key: `${f.on}:${f.watch ?? ''}`, label, text: f.games > 0 ? `${firePct(f.games)} of games${times}` : 'never', never: f.games === 0 };
  });
  return (
    <>
      <h4 className="deck-stats-head">How often it fires</h4>
      <ul className="behavior-fires">
        {lines.map((l) => (
          <li key={l.key} className={l.never ? 'tone-warn' : undefined}>
            <span>{l.label}</span>
            <strong>{l.text}</strong>
          </li>
        ))}
      </ul>
      {edited && <p className="fine-print">For the saved rules. Save these and the games are dealt again.</p>}
    </>
  );
}

/**
 * The "X = …" picker, plus the number box when X is a fixed one. Used twice on
 * a move step: once for how many cards to move, once for what the query's own
 * `[X]` is worth. Two different numbers, one vocabulary.
 *
 * A computed amount also gets an operator and a number beside it, so "half your
 * library" and "that many minus one" are writable without an amount kind per
 * card. Three controls abreast at 393px is the thing the step layout already
 * learned not to do; it works here only because the operator is one glyph wide
 * and the amount labels were shortened to match ("X = your graveyard", with the
 * full phrase kept for the sentence the rule is written out as).
 */
function AmountPicker({
  value,
  label,
  offer,
  onChange,
  matcher,
}: {
  value: BehaviorAmount;
  label: string;
  /** Which of the catalog's amounts make sense here. */
  offer: (o: (typeof BEHAVIOR_AMOUNTS)[number]) => boolean;
  onChange: (next: BehaviorAmount) => void;
  /** For the criteria of a `matching` amount. */
  matcher?: DeckMatcher;
}) {
  const adjustable = !BEHAVIOR_AMOUNTS.find((o) => o.id === value.kind)?.noAdjust;
  const picker = (
    <div className="behavior-x">
      <label className="field">
        <select
          value={value.kind}
          aria-label={label}
          onChange={(e) => {
            const kind = e.target.value as BehaviorAmountKind;
            // Switching to a kind that takes no adjustment drops the one that
            // was there, rather than parking it somewhere it cannot be seen
            // or removed.
            if (BEHAVIOR_AMOUNTS.find((o) => o.id === kind)?.noAdjust) {
              onChange(kind === 'fixed' ? { kind, n: value.n ?? 1 } : { kind });
              return;
            }
            const own = kind === 'devotion' ? { c: value.c ?? 'B' } : {};
            onChange(value.op && value.by ? { kind, op: value.op, by: value.by, ...own } : { kind, ...own });
          }}
        >
          {/* Whatever is already selected stays listed even when it no longer
              qualifies — delete the first step of a rule and the second one's
              "previous X" would otherwise leave a select with nothing in it,
              unreadable and unfixable. */}
          {BEHAVIOR_AMOUNTS.filter((o) => offer(o) || o.id === value.kind).map((o) => (
            <option key={o.id} value={o.id}>
              X = {o.label}
            </option>
          ))}
        </select>
      </label>
      {value.kind === 'fixed' && (
        <label className="field behavior-n">
          <input
            type="number"
            min={0}
            max={MAX_BEHAVIOR_AMOUNT}
            inputMode="numeric"
            aria-label="How many"
            value={value.n ?? 0}
            onChange={(e) => {
              const n = Math.max(0, Math.min(MAX_BEHAVIOR_AMOUNT, Math.round(Number(e.target.value) || 0)));
              onChange({ kind: 'fixed', n });
            }}
          />
        </label>
      )}
      {/* Blank until someone picks one, which is also what it means: take the
          number as it comes. The number box appears with the operator rather
          than sitting there empty, so an unadjusted amount is two controls. */}
      {adjustable && (
        <label className="field behavior-opsel">
          <select
            value={value.op ?? ''}
            aria-label={`${label}, adjusted`}
            onChange={(e) => {
              const op = e.target.value as BehaviorAmountOp | '';
              const own = { ...(value.q ? { q: value.q } : {}), ...(value.uniq ? { uniq: true } : {}), ...(value.c ? { c: value.c } : {}) };
              onChange(op ? { kind: value.kind, op, by: value.by ?? 1, ...own } : { kind: value.kind, ...own });
            }}
          >
            <option value=""></option>
            {BEHAVIOR_AMOUNT_OPS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.symbol}
              </option>
            ))}
          </select>
        </label>
      )}
      {adjustable && value.op && (
        <label className="field behavior-n">
          <input
            type="number"
            min={1}
            max={MAX_BEHAVIOR_AMOUNT}
            inputMode="numeric"
            aria-label="Adjust by how much"
            value={value.by ?? 1}
            onChange={(e) => {
              const by = Math.max(1, Math.min(MAX_BEHAVIOR_AMOUNT, Math.round(Number(e.target.value) || 1)));
              onChange({ ...value, by });
            }}
          />
        </label>
      )}
    </div>
  );
  if (value.kind === 'devotion') {
    const colors = devotionColors(value);
    // Unticking the last color is refused: devotion to nothing is no amount.
    const toggle = (letter: string) => {
      const next = colors.includes(letter) ? [...colors].filter((c) => c !== letter).join('') : colors + letter;
      if (next) onChange({ ...value, c: devotionColors({ kind: 'devotion', c: next }) });
    };
    return (
      <div className="behavior-amount">
        {picker}
        <div className="behavior-swatches" role="group" aria-label="Devotion to which colors">
          {BEHAVIOR_MANA_COLORS.filter((c) => c.id !== 'C').map((c) => {
            const on = colors.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                className={`behavior-swatch${on ? ' is-on' : ''}`}
                aria-pressed={on}
                aria-label={c.label}
                onClick={() => toggle(c.id)}
              >
                <ManaCost cost={c.symbol} />
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  if (value.kind !== 'matching') return picker;
  // "Permanents you control matching": the criteria belongs to the amount, so
  // it sits right under it rather than with the step's own.
  return (
    <div className="behavior-amount">
      {picker}
      <div className="behavior-q behavior-rule-q">
        <label className="field">
          <input
            type="text"
            value={value.q ?? ''}
            maxLength={MAX_BEHAVIOR_QUERY}
            aria-label="Which of your permanents count"
            placeholder="Every permanent, or t:elf, t:artifact, …"
            onChange={(e) => onChange({ ...value, q: e.target.value })}
          />
        </label>
        {matcher && <MatchNote q={value.q ?? ''} matcher={matcher} />}
      </div>
      <label className="behavior-check">
        <input
          type="checkbox"
          checked={!!value.uniq}
          onChange={(e) => {
            const rest = { ...value };
            delete rest.uniq;
            onChange(e.target.checked ? { ...rest, uniq: true } : rest);
          }}
        />
        <span>Count different names</span>
      </label>
    </div>
  );
}

/**
 * How a card arrives on the battlefield, for the two steps that can put one
 * there.
 *
 * Tapped is the default because it is what every such step did before this
 * existed, and because it is the conservative half: a Sol Ring that arrives
 * untapped pays for something the turn it lands, and a model that assumed so
 * everywhere would be reading the generous half of two cards that both print.
 */
function TapPicker({ step, onChange }: { step: BehaviorStep; onChange: (next: BehaviorStep) => void }) {
  return (
    <label className="field">
      <select
        value={step.untapped ? 'untapped' : 'tapped'}
        aria-label="How it arrives"
        onChange={(e) => onChange(e.target.value === 'untapped' ? { ...step, untapped: true } : without(step, 'untapped'))}
      >
        <option value="tapped">Arrives tapped</option>
        <option value="untapped">Arrives untapped</option>
      </select>
    </label>
  );
}

/** How many cards in the deck a criteria string finds, live as it is typed. */
function MatchNote({ q, matcher }: { q: string; matcher: DeckMatcher }) {
  const trimmed = q.trim();
  const hit = useMemo(() => matcher.count(trimmed), [trimmed, matcher]);
  if (!trimmed) return <span className="fine-print">Any of the {matcher.total} cards in this deck.</span>;
  if (hit.max === 0) return <span className="fine-print behavior-nomatch">Matches nothing in this deck.</span>;
  const how = hit.varies && hit.min !== hit.max ? `${hit.min} to ${hit.max}` : String(hit.max);
  return (
    <span className="fine-print">
      Matches {how} of {matcher.total} cards in this deck{hit.varies && hit.min !== hit.max ? ', depending on X' : ''}.
    </span>
  );
}

/** The steps a fresh rule of each kind opens on. */
const firstStep = (kind: RuleKind): BehaviorStep =>
  kind === 'static'
    ? { op: 'pump', x: { kind: 'fixed', n: 1 } }
    : kind === 'tap'
      ? { op: 'tapsfor', x: { kind: 'fixed', n: 1 }, colors: 'C' }
      : kind === 'graveyard'
        ? { op: 'dredge', x: { kind: 'fixed', n: 3 } }
        : emptyStep();

/** The fields only one verb reads, dropped when the verb changes so none of them hides in the row. */
/**
 * Static steps the rule's criteria says nothing to: they are about zones or the
 * game, not your permanents. A rule of only these hides the box, unless it
 * already holds something, which stays visible so it can be cleared.
 */
const UNNARROWED: ReadonlySet<string> = new Set(['grantcast', 'grantdredge', 'landfrom', 'nomaxhand', 'discount']);

const VERB_FIELDS: (keyof BehaviorStep)[] = ['colors', 'oneColor', 'tk', 'tp', 'tt', 'ty', 'kw', 'ck', 'sub', 'pick', 'tid', 'tn', 'gk', 'own', 'po', 'each', 'tapped', 'attacking', 'win', 'rest', 'play'];

/** A number box for the cost editor: whole numbers from 0 to `max`. */
function CountBox({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (n: number) => void }) {
  return (
    <label className="field behavior-n">
      <input
        type="number"
        min={0}
        max={max}
        inputMode="numeric"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0))))}
      />
    </label>
  );
}

/**
 * An ability's price (rebuild plan E3), each part optional. Stored as typed
 * and cleaned on save, so a half-typed mana cost is not thrown away mid-word.
 */
function CostEditor({ cost, matcher, onChange }: { cost: ActivationCost; matcher: DeckMatcher; onChange: (next: ActivationCost) => void }) {
  /** Set one part, and drop the ones that say nothing so none hides in the draft. */
  const set = (patch: Partial<ActivationCost>) => {
    const next: ActivationCost = { ...cost, ...patch };
    if (!next.mana) delete next.mana;
    if (!next.tap) delete next.tap;
    if (!next.self) delete next.self;
    if (!next.sac) {
      delete next.sac;
      delete next.sacq;
    }
    if (!next.discard) delete next.discard;
    if (!next.life) delete next.life;
    onChange(next);
  };
  const badMana = !!cost.mana && !normalizeCost(cost.mana);
  const unpriced = !badMana && !cleanCost(cost);
  return (
    <div className="behavior-cost">
      <span className="fine-print behavior-plug-lead">The price:</span>
      <label className="field">
        <input
          type="text"
          value={cost.mana ?? ''}
          maxLength={40}
          aria-label="Mana it costs"
          placeholder="Mana, like {2}, or none"
          onChange={(e) => set({ mana: e.target.value })}
        />
      </label>
      <div className="behavior-obj-row">
        <label className="behavior-check">
          <input type="checkbox" checked={!!cost.tap} onChange={(e) => set({ tap: e.target.checked || undefined })} />
          <span>Tap it ({'{T}'})</span>
        </label>
        <label className="behavior-check">
          <input type="checkbox" checked={!!cost.self} onChange={(e) => set({ self: e.target.checked || undefined })} />
          <span>Sacrifice it</span>
        </label>
      </div>
      <div className="behavior-obj-row">
        <span className="behavior-cost-word">Sacrifice</span>
        <CountBox value={cost.sac ?? 0} max={MAX_COST_N} label="Other permanents to sacrifice" onChange={(sac) => set({ sac })} />
        <span className="behavior-cost-word">other permanents</span>
      </div>
      {!!cost.sac && (
        <div className="behavior-q behavior-rule-q">
          <label className="field">
            <input
              type="text"
              value={cost.sacq ?? ''}
              maxLength={MAX_BEHAVIOR_QUERY}
              aria-label="Which permanents it may sacrifice"
              placeholder="Any permanent, or t:creature, t:artifact, …"
              onChange={(e) => set({ sacq: e.target.value || undefined })}
            />
          </label>
          <MatchNote q={cost.sacq ?? ''} matcher={matcher} />
        </div>
      )}
      <div className="behavior-obj-row">
        <span className="behavior-cost-word">Discard</span>
        <CountBox value={cost.discard ?? 0} max={MAX_COST_N} label="Cards to discard" onChange={(discard) => set({ discard })} />
        <span className="behavior-cost-word">Pay</span>
        <CountBox value={cost.life ?? 0} max={MAX_BEHAVIOR_AMOUNT} label="Life to pay" onChange={(life) => set({ life })} />
        <span className="behavior-cost-word">life</span>
      </div>
      {badMana && <p className="fine-print behavior-nomatch">Write the mana in symbols, like {'{2}'} or {'{1}{G}'}. It is not saved until it reads as one.</p>}
      {unpriced && (
        <p className="fine-print behavior-nomatch">An ability needs a price: mana, tapping it, a sacrifice, a discard or life. It is not saved without one.</p>
      )}
    </div>
  );
}

/**
 * "Only if" and "once each turn" (rebuild plan E3), under the trigger they
 * guard. Folded to two checkboxes until one is ticked, since most rules have
 * neither.
 */
function GuardEditor({
  rule,
  kind,
  matcher,
  offer,
  onChange,
}: {
  rule: BehaviorRule;
  kind: RuleKind;
  matcher: DeckMatcher;
  offer: (o: (typeof BEHAVIOR_AMOUNTS)[number]) => boolean;
  onChange: (next: BehaviorRule) => void;
}) {
  const cond = rule.cond;
  const drop = (key: 'cond' | 'once' | 'oneshot' | 'tax') => {
    const next = { ...rule };
    delete next[key];
    onChange(next);
  };
  /** A mana ability is read every turn and a static is a standing fact, so a limit on either says nothing. */
  const limited = kind === 'trigger' || kind === 'activate';
  /** "Unless they pay" only has a payer on an opponent's moment (rebuild plan E4). */
  const taxable = isOppTrigger(rule.on);
  return (
    <div className="behavior-guard">
      {taxable && (
        <div className="behavior-obj-row">
          <label className="behavior-check">
            <input type="checkbox" checked={!!rule.tax} onChange={(e) => (e.target.checked ? onChange({ ...rule, tax: 1 }) : drop('tax'))} />
            <span>Unless they pay</span>
          </label>
          {rule.tax ? (
            <label className="field behavior-tax">
              <input
                type="number"
                min={1}
                max={MAX_TAX}
                value={rule.tax}
                aria-label="How much they have to pay"
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (Number.isFinite(n) && n >= 1) onChange({ ...rule, tax: Math.min(MAX_TAX, n) });
                }}
              />
              <span>mana</span>
            </label>
          ) : null}
        </div>
      )}
      <div className="behavior-obj-row">
        <label className="behavior-check">
          <input
            type="checkbox"
            checked={!!cond}
            onChange={(e) => (e.target.checked ? onChange({ ...rule, cond: { x: { kind: 'graveyard' }, op: '>=', n: 7 } }) : drop('cond'))}
          />
          <span>Only if…</span>
        </label>
        {limited && (
          <label className="behavior-check">
            <input type="checkbox" checked={!!rule.once} onChange={(e) => (e.target.checked ? onChange({ ...rule, once: true }) : drop('once'))} />
            <span>Once each turn</span>
          </label>
        )}
        {limited && (
          <label className="behavior-check" title="The first time it would fire each game, and never again: a Saga's chapter, a one-time entry.">
            <input type="checkbox" checked={!!rule.oneshot} onChange={(e) => (e.target.checked ? onChange({ ...rule, oneshot: true }) : drop('oneshot'))} />
            <span>Only once each game</span>
          </label>
        )}
      </div>
      {cond && (
        <>
          <AmountPicker value={cond.x} label="What the condition counts" offer={offer} matcher={matcher} onChange={(x) => onChange({ ...rule, cond: { ...cond, x } })} />
          <div className="behavior-obj-row">
            <label className="field">
              <select
                value={cond.op}
                aria-label="At least or at most"
                onChange={(e) => onChange({ ...rule, cond: { ...cond, op: e.target.value === '<=' ? '<=' : '>=' } })}
              >
                <option value=">=">is at least</option>
                <option value="<=">is at most</option>
              </select>
            </label>
            <CountBox value={cond.n} max={MAX_BEHAVIOR_AMOUNT} label="The number" onChange={(n) => onChange({ ...rule, cond: { ...cond, n } })} />
          </div>
          <p className="fine-print">
            {kind === 'static'
              ? 'Read whenever the battlefield or your life changes: Serra Ascendant is "your life total, at least 30".'
              : 'Read each time, before anything happens: threshold is "your graveyard, at least 7", metalcraft is "your permanents matching t:artifact, at least 3".'}
          </p>
        </>
      )}
    </div>
  );
}

function RuleEditor({
  rule,
  matcher,
  hasX,
  permanent,
  creature,
  kicker,
  ownTokens,
  onChange,
  onRemove,
}: {
  rule: BehaviorRule;
  matcher: DeckMatcher;
  /** The card's printed cost has an `{X}`. */
  hasX: boolean;
  /** The card can be on the battlefield, so "when it enters" is offered. */
  permanent: boolean;
  /** And it can attack, which is a shorter list than that. */
  creature: boolean;
  /** The draft has a kicker, so "the times it was kicked" means something. */
  kicker: boolean;
  /** The tokens the card database says this card makes. */
  ownTokens: readonly string[];
  onChange: (next: BehaviorRule) => void;
  onRemove: () => void;
}) {
  const setStep = (i: number, next: BehaviorRule['steps'][number]) =>
    onChange({ ...rule, steps: rule.steps.map((s, k) => (k === i ? next : s)) });
  const trigger = BEHAVIOR_TRIGGERS.find((t) => t.id === rule.on);
  const kind = ruleKind(rule.on);
  // A trigger the card cannot have is hidden, unless the rule is already on it:
  // a type line read one way today and another way tomorrow must not silently
  // orphan a rule somebody wrote.
  const triggers = BEHAVIOR_TRIGGERS.filter(
    (t) => !t.needs || rule.on === t.id || (t.needs === 'creature' ? creature : permanent),
  );
  /** "The mana you spent on X" is a number only while the cast is resolving. */
  const xAvailable = hasX && rule.on === 'play';
  /** And the kick count, while it is being cast or arriving from that cast. */
  const kickAvailable = kicker && (rule.on === 'play' || rule.on === 'etb');
  /** "What woke it" is a number only on a rule something wakes. */
  const causeAvailable = !!trigger?.watches || rule.on === 'lifegain' || rule.on === 'oppenters';
  /** The amounts that read a moment make no sense in a standing effect. An ability is a moment. */
  const momentary = kind === 'trigger' || kind === 'activate';

  /**
   * Moving a rule off `play` takes its X with it, so any amount reading one
   * becomes a fixed zero rather than a select with nothing selected in it.
   * Moving it to a different kind of rule (a trigger to a static) starts the
   * steps over, because none of them would fit.
   */
  const changeTrigger = (on: BehaviorTrigger) => {
    const next = BEHAVIOR_TRIGGERS.find((t) => t.id === on);
    const nextKind = ruleKind(on);
    // The criteria belongs to the moment, not to the rule: move off a watched
    // trigger and there is nothing for it to narrow, so it goes rather than
    // sitting in the row invisibly and coming back on the way past.
    const q = next?.watches || nextKind === 'static' ? rule.q : undefined;
    if (nextKind !== kind) {
      // A new kind starts over: its steps, and its price, which only an
      // ability has. The condition and the limit start over with them.
      onChange({ on, ...(q ? { q } : {}), ...(nextKind === 'activate' ? { cost: { tap: true as const } } : {}), steps: [firstStep(nextKind)] });
      return;
    }
    if (on === 'play' || !hasX) {
      onChange({ ...rule, on, q });
      return;
    }
    const drop = (a: BehaviorAmount | undefined): BehaviorAmount | undefined =>
      a?.kind === 'xpaid' ? { kind: 'fixed', n: 0 } : a;
    onChange({
      ...rule,
      on,
      q,
      steps: rule.steps.map((s) => {
        const x = drop(s.x) ?? s.x;
        const qx = drop(s.qx);
        return qx ? { ...s, x, qx } : { ...s, x };
      }),
    });
  };

  /**
   * Switching verbs carries over what still applies and drops what does not.
   * The zones and the criteria only mean anything on a move, and "all that
   * match" is bounded by a source zone that a draw step does not have.
   */
  const changeOp = (i: number, step: BehaviorStep, op: BehaviorStepKind) => {
    // The fields one verb reads belong to that verb, and nothing else can read
    // them. Dropped on the way out rather than kept invisibly and revived on
    // the way past.
    const base = without(step, ...VERB_FIELDS);
    const counted = base.x.kind === 'all' ? { kind: 'fixed' as const, n: 1 } : base.x;
    const one = { kind: 'fixed' as const, n: 1 };
    switch (op) {
      case 'flicker':
        // The criteria and any `[X]` in it carry over from a move; the zones do
        // not, because a flicker does not have any, and neither does how it lands.
        setStep(i, { ...without(base, 'from', 'to', 'untapped'), op });
        return;
      case 'move': {
        const from = base.from && BEHAVIOR_FROM_ZONES.some((z) => z.id === base.from) ? base.from : 'library';
        const to = base.to === from ? 'hand' : (base.to ?? 'hand');
        setStep(i, { ...base, op, from, to, ...(to === 'battlefield' && base.untapped ? { untapped: true } : {}) });
        return;
      }
      case 'self': {
        // One card, no criteria, and the amount is not a choice — see the step's
        // own note below. Exile is the default because self-exile is the case
        // this exists for.
        const to = base.to ?? 'exile';
        setStep(i, { op, x: one, to, ...(to === 'battlefield' && base.untapped ? { untapped: true } : {}) });
        return;
      }
      case 'token':
        setStep(i, { op, x: counted, tk: 'beast' });
        return;
      case 'counter':
        setStep(i, { op, x: counted, ck: 'p1p1' });
        return;
      case 'pump':
        setStep(i, { op, x: counted, ...(momentary && base.q ? { q: base.q } : {}) });
        return;
      case 'keyword':
        setStep(i, { op, x: one, kw: 'H', ...(momentary && base.q ? { q: base.q } : {}) });
        return;
      case 'discount':
        setStep(i, { op, x: counted, ...(base.q ? { q: base.q } : {}) });
        return;
      case 'addtype':
        setStep(i, { op, x: one, ty: 'L', sub: 'G' });
        return;
      case 'landfrom':
        setStep(i, { op, x: one, from: 'graveyard' });
        return;
      case 'grantcast':
        setStep(i, { op, x: one, from: 'graveyard', gk: 'retrace', q: 'is:permanent -t:land' });
        return;
      case 'nomaxhand':
        setStep(i, { op, x: one });
        return;
      case 'dredge':
        setStep(i, { op, x: { kind: 'fixed', n: 3 } });
        return;
      case 'grantdredge':
        setStep(i, { op, x: { kind: 'fixed', n: 2 }, q: 't:land' });
        return;
      case 'extramana':
        setStep(i, { op, x: counted, colors: 'G' });
        return;
      case 'tapsfor':
        setStep(i, { op, x: counted, colors: 'C' });
        return;
      default:
        setStep(i, { op, x: counted });
    }
  };

  /**
   * The two zones can never be the same one, so picking a clash pushes the
   * other end somewhere else. Not always a swap: the top and the bottom of the
   * library are destinations only, so a clash on the destination end falls back
   * to the first source zone that is not the one just picked.
   */
  const changeZone = (i: number, step: BehaviorStep, end: 'from' | 'to', zone: BehaviorZone) => {
    if (end === 'from') {
      // A look at the top N only means anything off the library.
      const base = zone === 'library' ? step : without(step, 'win', 'rest');
      setStep(i, { ...base, from: zone, to: step.to === zone ? (step.from ?? 'hand') : step.to });
      return;
    }
    const from = step.from === zone ? BEHAVIOR_FROM_ZONES.find((z) => z.id !== zone)?.id : step.from;
    // Only the battlefield has two ways to arrive, so moving the destination
    // anywhere else takes the answer with it. The same for exile's "playable".
    const base = zone === 'battlefield' ? without(step, 'play') : zone === 'exile' ? without(step, 'untapped') : without(step, 'untapped', 'play');
    setStep(i, { ...base, to: zone, from });
  };

  const verbs = BEHAVIOR_STEPS.filter((o) => stepFits(o.id, kind) || o.id === rule.steps[0]?.op);
  const maxSteps = kind === 'tap' || kind === 'graveyard' ? 1 : MAX_BEHAVIOR_STEPS;

  return (
    <div className="behavior-rule">
      <div className="behavior-rule-head">
        {/* A dropdown and not the segmented row it used to be. Two triggers fit
            abreast on a 393px phone and three just did; five is 60px apiece,
            which is "Each up" and "When it e". Same control as every other
            choice in this editor, which is the other half of the argument. */}
        <label className="field behavior-trigger">
          <select
            value={rule.on}
            aria-label="When this happens"
            onChange={(e) => changeTrigger(e.target.value as BehaviorTrigger)}
          >
            {triggers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="behavior-drop" onClick={onRemove} aria-label="Remove this trigger">
          <Icon name="trash" />
        </button>
      </div>
      {trigger && <p className="fine-print">{trigger.hint}</p>}

      {/* A watched trigger's criteria: which cards wake the rule. Above the
          steps rather than beside them, because it says *when* this happens and
          the steps say what. Landfall is one word in a box. A static rule's
          criteria says which of your permanents it applies to, and sits in the
          same place for the same reason. */}
      {(trigger?.watches || (kind === 'static' && (!!rule.q || !rule.steps.every((st) => UNNARROWED.has(st.op))))) && (
        <div className="behavior-q behavior-rule-q">
          <label className="field">
            <input
              type="text"
              value={rule.q ?? ''}
              maxLength={MAX_BEHAVIOR_QUERY}
              aria-label={kind === 'static' ? 'Which of your permanents it applies to' : 'Which cards wake this'}
              placeholder={
                kind === 'static'
                  ? 'All of them, or t:creature, t:elf, …'
                  : rule.on === 'cast'
                    ? 'Any spell, or t:instant or t:sorcery, …'
                    : rule.on === 'oppcast'
                      ? 'Any spell, or t:creature, or -t:creature'
                    : rule.on === 'dies'
                      ? 'Any creature, or -t:token, t:zombie, …'
                      : rule.on === 'sacrifice'
                        ? 'Any permanent, or t:artifact, t:creature, …'
                        : 'Any permanent, or t:land, t:creature, …'
              }
              onChange={(e) => onChange({ ...rule, q: e.target.value })}
            />
          </label>
          <MatchNote q={rule.q ?? ''} matcher={matcher} />
          {/* The examples live in the trigger's hint, right above this. What is
              left is what that hint does not say: where the syntax comes from,
              what blank means, and where the chain stops. */}
          <p className="fine-print">
            {kind === 'static'
              ? 'Card search syntax, matched against this deck. Types a rule adds count here too: with Ashaya out, t:land finds your creatures.'
              : rule.on === 'oppcast'
                ? "An opponent's spell is not a card of this deck, so all the simulator knows about it is whether it is a creature: t:creature narrows to those, -t:creature (or t:instant, t:artifact and the like) to the rest, anything else is any spell."
                : 'Card search syntax, matched against this deck, same as a move step\'s. Leave it empty and anything wakes it. Triggers chain two deep, so an engine that feeds itself stops rather than spinning.'}
          </p>
        </div>
      )}

      {kind === 'activate' && <CostEditor cost={rule.cost ?? {}} matcher={matcher} onChange={(cost) => onChange({ ...rule, cost })} />}
      {kind !== 'graveyard' && (
        <GuardEditor
          rule={rule}
          kind={kind}
          matcher={matcher}
          offer={(o) =>
            o.id !== 'fixed' &&
            !o.moveOnly &&
            !o.needsPrev &&
            !o.needsCause &&
            (!o.needsX || xAvailable) &&
            (!o.needsKicker || kickAvailable) &&
            (!o.needsPermanent || permanent)
          }
          onChange={onChange}
        />
      )}

      {rule.steps.map((step, i) => {
        const move = step.op === 'move';
        const flicker = step.op === 'flicker';
        const self = step.op === 'self';
        const colorsStep = step.op === 'mana' || step.op === 'extramana' || step.op === 'tapsfor';
        const info = BEHAVIOR_STEPS.find((o) => o.id === step.op);
        // Both of them narrow what they reach with a criteria box; only a move
        // has two zones to pick. A pump, a haste grant or counters-on-each on a
        // trigger (or an ability) narrows which creatures get it; on a static
        // the rule's own criteria does.
        const creatureQuery =
          momentary && (((step.op === 'pump' || step.op === 'keyword') && !step.own) || (step.op === 'counter' && !!step.each));
        // A mana ability's "spend this mana only on", as criteria.
        const spendQuery = step.op === 'tapsfor';
        // Which cards in the zone a grant reaches.
        const grantQuery = step.op === 'grantcast' || step.op === 'grantdredge';
        // Which spells a cost reduction is for.
        const discountQuery = step.op === 'discount';
        // Which of your permanents a copy may be of.
        const copyQuery = step.op === 'copy';
        // Dredge is a printed number, never one read off the game.
        const fixedOnly = step.op === 'dredge' || step.op === 'grantdredge';
        const narrows = move || flicker || creatureQuery || spendQuery || grantQuery || discountQuery || copyQuery;
        const objectControls =
          step.op === 'token' ||
          step.op === 'copy' ||
          step.op === 'counter' ||
          step.op === 'addtype' ||
          step.op === 'landfrom' ||
          step.op === 'keyword' ||
          step.op === 'pump' ||
          step.op === 'grantcast';
        // The one destination with two ways to arrive, and the only place the
        // question is worth asking.
        const lands = (move || self) && step.to === 'battlefield';
        const colors = manaStepColors(step);
        // The grid rows this step has, top to bottom.
        const areas = [
          "'op drop'",
          !info?.noAmount && "'x drop'",
          (self || move) && "'zones drop'",
          objectControls && "'obj drop'",
          colorsStep && "'colors drop'",
          narrows && "'q drop'",
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <div className="behavior-step" style={{ gridTemplateAreas: areas }} key={i}>
            {/* The verb on its own line and the number under it: three controls
                abreast on a 393px phone truncates every one of them, and "X = cards
                in your h" is not a choice anybody can make. */}
            <label className="field behavior-op">
              <select value={step.op} aria-label="What happens" onChange={(e) => changeOp(i, step, e.target.value as BehaviorStepKind)}>
                {verbs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {/* A `self` step moves one card and that card is this one, so an
                amount picker on it would be a control with a single setting. */}
            {!info?.noAmount && (
              <AmountPicker
                value={step.x}
                label="Where X comes from"
                matcher={matcher}
                offer={(o) =>
                  (!fixedOnly || o.id === 'fixed') &&
                  (move || flicker || !o.moveOnly) &&
                  (!o.needsX || (xAvailable && momentary)) &&
                  (!o.needsPrev || (i > 0 && momentary)) &&
                  (!o.needsKicker || kickAvailable) &&
                  (!o.needsCause || causeAvailable) &&
                  (!o.needsPermanent || permanent)
                }
                onChange={(x) => setStep(i, { ...step, x })}
              />
            )}
            {self && (
              <div className="behavior-zones">
                <label className="field">
                  <select
                    value={step.to ?? 'exile'}
                    aria-label="Where this card goes"
                    onChange={(e) => setStep(i, { ...step, to: e.target.value as BehaviorZone })}
                  >
                    {BEHAVIOR_ZONES.map((z) => (
                      <option key={z.id} value={z.id}>
                        Into {z.toLabel ?? z.label}
                      </option>
                    ))}
                  </select>
                </label>
                {lands && <TapPicker step={step} onChange={(next) => setStep(i, next)} />}
              </div>
            )}
            {/* Only a move picks zones. A flicker's two ends are both the
                battlefield, which is what makes it a different verb. */}
            {move && (
              <div className="behavior-zones">
                <label className="field">
                  <select
                    value={step.from ?? 'library'}
                    aria-label="Move from"
                    onChange={(e) => changeZone(i, step, 'from', e.target.value as BehaviorZone)}
                  >
                    {BEHAVIOR_FROM_ZONES.map((z) => (
                      <option key={z.id} value={z.id}>
                        From {z.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <select
                    value={step.to ?? 'hand'}
                    aria-label="Move to"
                    onChange={(e) => changeZone(i, step, 'to', e.target.value as BehaviorZone)}
                  >
                    {BEHAVIOR_ZONES.map((z) => (
                      <option key={z.id} value={z.id}>
                        To {z.toLabel ?? z.label}
                      </option>
                    ))}
                  </select>
                </label>
                {lands && <TapPicker step={step} onChange={(next) => setStep(i, next)} />}
                {/* Into exile: plain, or playable from there (rebuild plan §6
                    step 4), which is red's impulse draw. */}
                {step.to === 'exile' && (
                  <label className="field">
                    <select
                      value={step.play ?? 0}
                      aria-label="Playable from exile"
                      onChange={(e) => {
                        const play = Number(e.target.value);
                        setStep(i, play === 1 || play === 2 ? { ...step, play } : without(step, 'play'));
                      }}
                    >
                      <option value={0}>Exiled for good</option>
                      <option value={1}>Playable this turn</option>
                      <option value={2}>Playable until the end of your next turn</option>
                    </select>
                  </label>
                )}
                {/* Off the library: the whole library, or a look at the top N
                    (rebuild plan §6 step 5), and where the rest go. */}
                {(step.from ?? 'library') === 'library' && (
                  <>
                    <label className="field">
                      <select
                        value={step.win ? 'look' : 'search'}
                        aria-label="Search the library or look at the top"
                        onChange={(e) => setStep(i, e.target.value === 'look' ? { ...step, win: 5 } : without(step, 'win', 'rest'))}
                      >
                        <option value="search">Search the whole library</option>
                        <option value="look">Look at the top cards only</option>
                      </select>
                    </label>
                    {step.win !== undefined && (
                      <>
                        <label className="field behavior-n">
                          <input
                            type="number"
                            min={1}
                            max={MAX_LOOK}
                            inputMode="numeric"
                            aria-label="Cards to look at"
                            value={step.win}
                            onChange={(e) => setStep(i, { ...step, win: Math.max(1, Math.min(MAX_LOOK, Math.round(Number(e.target.value) || 1))) })}
                          />
                        </label>
                        <label className="field">
                          <select
                            value={step.rest ?? 'bottom'}
                            aria-label="Where the rest go"
                            onChange={(e) => setStep(i, e.target.value === 'graveyard' ? { ...step, rest: 'graveyard' } : without(step, 'rest'))}
                          >
                            <option value="bottom">The rest on the bottom</option>
                            <option value="graveyard">The rest into the graveyard</option>
                          </select>
                        </label>
                      </>
                    )}
                  </>
                )}
                {/* Which of the matches, when it is not all of them. */}
                {step.x.kind !== 'all' && (
                  <label className="field">
                    <select
                      value={step.pick ?? ''}
                      aria-label="Which of them"
                      onChange={(e) => setStep(i, e.target.value ? { ...step, pick: e.target.value as BehaviorPick } : without(step, 'pick'))}
                    >
                      <option value="">Any of them, at random</option>
                      {BEHAVIOR_PICKS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {objectControls && <ObjectControls step={step} kind={kind} ownTokens={ownTokens} onChange={(next) => setStep(i, next)} />}
            {colorsStep && (
              <div className="behavior-colors">
                <div className="behavior-swatches" role="group" aria-label="Which colors this mana can be">
                  {BEHAVIOR_MANA_COLORS.map((c) => {
                    const on = colors.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`behavior-swatch${on ? ' is-on' : ''}`}
                        aria-pressed={on}
                        aria-label={c.label}
                        onClick={() => setStep(i, toggleManaColor(step, c.id))}
                      >
                        <ManaCost cost={c.symbol} />
                      </button>
                    );
                  })}
                </div>
                {/* Only with something to choose between. One color on offer is
                    already all of one color, and a checkbox that cannot change
                    the answer is §12.2's lie wearing a tick box. */}
                {colors.length > 1 && step.op !== 'extramana' && (
                  <label className="behavior-check">
                    <input
                      type="checkbox"
                      checked={!!step.oneColor}
                      onChange={(e) => setStep(i, e.target.checked ? { ...step, oneColor: true } : without(step, 'oneColor'))}
                    />
                    <span>All of it the same color</span>
                  </label>
                )}
                {step.op === 'mana' && (
                  <span className="fine-print">
                    {colors.length === 1
                      ? 'Every mana this adds is that color, the way a Dark Ritual adds three black.'
                      : step.oneColor
                        ? 'One color, picked as it resolves, and all of the mana is that one: a Lotus Field, not a Burnt Offering.'
                        : 'Each mana can be any of these, picked as it is spent. All five is any color, which is the default.'}
                  </span>
                )}
              </div>
            )}
            {narrows && (
              <div className="behavior-q">
                {spendQuery && <span className="fine-print behavior-plug-lead">Spend its mana only on:</span>}
                {grantQuery && <span className="fine-print behavior-plug-lead">Which cards there:</span>}
                {discountQuery && <span className="fine-print behavior-plug-lead">Which of your spells:</span>}
                <label className="field">
                  <input
                    type="text"
                    value={step.q ?? ''}
                    maxLength={MAX_BEHAVIOR_QUERY}
                    aria-label={
                      creatureQuery
                        ? 'Which creatures'
                        : spendQuery
                          ? 'Spend it only on'
                          : grantQuery
                            ? 'Which cards in that zone'
                            : discountQuery
                              ? 'Which spells cost less'
                              : copyQuery
                                ? 'Which of your permanents it may copy'
                                : 'Which cards'
                    }
                    placeholder={
                      creatureQuery
                        ? 'All your creatures, or t:elf, …'
                        : copyQuery
                          ? 'Your creatures, or t:creature -t:legendary, t:artifact, …'
                        : spendQuery
                          ? 'Spend it on anything, or only on t:creature, …'
                          : grantQuery
                          ? 'Any card, or is:permanent, t:instant, …'
                          : discountQuery
                          ? 'Every spell, or t:artifact, c:w, t:instant or t:sorcery, …'
                          : flicker
                          ? 'Any permanent, or t:creature, …'
                          : 'Any card, or t:basic, t:creature mv<=3, …'
                    }
                    onChange={(e) => setStep(i, { ...step, q: e.target.value })}
                  />
                </label>
                <MatchNote q={step.q ?? ''} matcher={matcher} />
                {spendQuery && (
                  <span className="fine-print">
                    Which spells its mana may pay for, in card search syntax. "t:instant or t:sorcery" is either; without the
                    "or" it would have to be both.
                  </span>
                )}
                {/* The control appears because the query asked for it. No
                    placeholder, no dropdown, and nothing to explain away. */}
                {!creatureQuery && !spendQuery && !grantQuery && !discountQuery && !copyQuery && queryHasX(step.q) && (
                  <>
                    <span className="fine-print behavior-plug-lead">[X] in that query is:</span>
                    <AmountPicker
                      value={step.qx ?? { kind: 'fixed', n: 0 }}
                      label="What [X] in the criteria is worth"
                      offer={(o) => !o.moveOnly && !o.hasQuery && (!o.needsX || xAvailable) && (!o.needsPrev || i > 0) && (!o.needsKicker || kickAvailable)}
                      onChange={(qx) => setStep(i, { ...step, qx })}
                    />
                  </>
                )}
              </div>
            )}
            <button
              type="button"
              className="behavior-drop"
              onClick={() => onChange({ ...rule, steps: rule.steps.filter((_s, k) => k !== i) })}
              aria-label="Remove this step"
            >
              <Icon name="close" />
            </button>
          </div>
        );
      })}

      <StepNotes rule={rule} kind={kind} />

      {rule.steps.length < maxSteps && (
        <button
          type="button"
          className="behavior-add"
          onClick={() => onChange({ ...rule, steps: [...rule.steps, firstStep(kind)] })}
        >
          <Icon name="plus" />
          <span>Then…</span>
        </button>
      )}
    </div>
  );
}

/**
 * A token out of the card database, by name. The card's own tokens (what
 * Scryfall says it makes) are offered before anything is typed, so Mole Man's
 * Moloid is one tap; anything else is a name search over the token cards.
 * Several tokens share a name, so each result says what it is.
 */
function TokenPicker({ step, ownTokens, onChange }: { step: BehaviorStep; ownTokens: readonly string[]; onChange: (next: BehaviorStep) => void }) {
  const [text, setText] = useState('');
  const own = useLiveQuery(async () => {
    if (ownTokens.length === 0) return [];
    const byId = await getOracleCardsRaw(ownTokens);
    return ownTokens.map((id) => byId.get(id)).filter((c): c is OracleCard => !!c && /^Token\b/i.test(c.typeLine));
  }, [ownTokens.join()]);
  const found = useLiveQuery(() => searchTokenCards(text), [text]);
  const picked = useLiveQuery(() => (step.tid ? getOracleCardsRaw([step.tid]) : undefined), [step.tid]);
  const current = step.tid ? picked?.get(step.tid) : undefined;
  const choose = (c: OracleCard) => {
    onChange({ ...step, tid: c.oracleId, tn: c.name });
    setText('');
  };
  const list = text.trim() ? (found ?? []) : (own ?? []);
  return (
    <div className="behavior-token-pick">
      <p className="fine-print">
        {current ? (
          <>
            Makes <strong>{current.name}</strong>: {tokenLine(current)}
          </>
        ) : step.tid ? (
          <>Makes {step.tn ?? 'a token'} (not in the card database on this device yet)</>
        ) : (
          'Pick a token below, or search for one by name.'
        )}
      </p>
      <label className="field">
        <input
          type="search"
          value={text}
          aria-label="Search tokens by name"
          placeholder="Search tokens by name: Moloid, Everywhere, Beast…"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {list.length > 0 && (
        <div className="behavior-token-list" role="list">
          {!text.trim() && <span className="fine-print">This card makes:</span>}
          {list.map((c) => (
            <button
              key={c.oracleId}
              type="button"
              role="listitem"
              className={`behavior-token-opt${c.oracleId === step.tid ? ' is-on' : ''}`}
              aria-pressed={c.oracleId === step.tid}
              onClick={() => choose(c)}
            >
              <span className="behavior-token-name">{c.name}</span>
              <span className="behavior-token-line">{tokenLine(c)}</span>
            </button>
          ))}
        </div>
      )}
      {text.trim() && found && found.length === 0 && <p className="fine-print">No token starts with "{text.trim()}".</p>}
    </div>
  );
}

/** "1/1 Creature, Minion, green", "Land, taps for WUBRG": enough to tell twelve Beasts apart. */
function tokenLine(c: OracleCard): string {
  const type = c.typeLine.replace(/^Token\s*/i, '').replace(/\s+—\s+/, ', ');
  const pt = c.power != null && c.toughness != null ? `${c.power}/${c.toughness} ` : '';
  const colors = c.colors.length > 0 ? `, ${c.colors.join('')}` : '';
  const mana = c.produces ? `, taps for ${c.produces}` : '';
  const text = c.oracleText ? `. ${c.oracleText.replace(/\s*\([^)]*\)/g, '').split('\n')[0]}` : '';
  return `${pt}${type}${colors}${mana}${text}`.slice(0, 140);
}

/** The extra controls of the object-layer steps (rebuild plan F): which token, which counter, which type, which zone. */
/**
 * The keywords a goldfish can act on, as checkboxes. A keyword step needs at
 * least one, so the last tick is refused there; a token can have none.
 */
function KeywordChecks({ step, onChange, required = false }: { step: BehaviorStep; onChange: (next: BehaviorStep) => void; required?: boolean }) {
  const kw = cleanKeywords(step.kw);
  const toggle = (letter: string) => {
    const next = cleanKeywords(kw.includes(letter) ? kw.replace(letter, '') : kw + letter);
    if (!next && required) return;
    onChange(next ? { ...step, kw: next } : without(step, 'kw'));
  };
  return (
    <div className="behavior-obj-row" role="group" aria-label="Keywords">
      {BEHAVIOR_KEYWORDS.map((k) => (
        <label key={k.letter} className="behavior-check" title={k.hint}>
          <input type="checkbox" checked={kw.includes(k.letter)} onChange={() => toggle(k.letter)} />
          <span>{k.word[0]!.toUpperCase() + k.word.slice(1)}</span>
        </label>
      ))}
    </div>
  );
}

function ObjectControls({
  step,
  onChange,
  kind,
  ownTokens,
}: {
  step: BehaviorStep;
  onChange: (next: BehaviorStep) => void;
  kind: RuleKind;
  ownTokens: readonly string[];
}) {
  if (step.op === 'grantcast') {
    const how = grantCastInfo(step.gk) ?? GRANT_CASTS[0]!;
    const zone = step.from ?? 'graveyard';
    return (
      <div className="behavior-obj behavior-zones">
        <label className="field">
          <select
            value={zone}
            aria-label="Cards in which zone"
            onChange={(e) => {
              const from = e.target.value as BehaviorZone;
              // A kind that makes no sense from there falls back to a plain cast.
              const gk = how.zones.includes(from) ? how.id : 'cast';
              onChange({ ...step, from, gk, x: { kind: 'fixed', n: 1 } });
            }}
          >
            <option value="graveyard">Cards in your graveyard</option>
            <option value="librarytop">The top card of your library</option>
          </select>
        </label>
        <label className="field">
          <select
            value={how.id}
            aria-label="How they can be cast"
            onChange={(e) => {
              const next = grantCastInfo(e.target.value) ?? GRANT_CASTS[0]!;
              onChange({ ...step, gk: next.id, x: { kind: 'fixed', n: next.n ? 3 : 1 } });
            }}
          >
            {GRANT_CASTS.filter((g) => g.zones.includes(zone)).map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        {how.n && (
          <div className="behavior-obj-row">
            <span className="fine-print">{how.n}</span>
            <CountBox value={step.x.n ?? 0} max={MAX_CAST_N} label={how.n} onChange={(n) => onChange({ ...step, x: { kind: 'fixed', n } })} />
          </div>
        )}
      </div>
    );
  }
  if (step.op === 'keyword' || step.op === 'pump') {
    return (
      <div className="behavior-obj">
        {step.op === 'keyword' && <KeywordChecks step={step} onChange={onChange} required />}
        <label className="field">
          <select
            value={step.own ? 'own' : 'them'}
            aria-label="Who gets it"
            onChange={(e) => onChange(e.target.value === 'own' ? { ...without(step, 'q'), own: true } : without(step, 'own'))}
          >
            <option value="them">{kind === 'static' ? 'The creatures the criteria above find' : 'Your creatures'}</option>
            <option value="own">This card</option>
          </select>
        </label>
        {step.op === 'pump' && (
          <label className="behavior-check" title="+X/+0 rather than +X/+X. Nothing here reads toughness, so the two play out the same; this is for the rule reading as the card does.">
            <input type="checkbox" checked={!!step.po} onChange={(e) => onChange(e.target.checked ? { ...step, po: true } : without(step, 'po'))} />
            <span>Power only (+X/+0)</span>
          </label>
        )}
      </div>
    );
  }
  if (step.op === 'token') {
    const custom = step.tk === 'custom';
    const types = step.ty || 'C';
    const creature = types.includes('C');
    const toggleType = (letter: string) => {
      const next = types.includes(letter) ? types.replace(letter, '') : types + letter;
      // A token is something. Unticking the last type is refused, the way the
      // mana colors refuse their last one.
      if (!next) return;
      const ordered = [...'CAE'].filter((t) => next.includes(t)).join('');
      const base = { ...step, ty: ordered };
      onChange(ordered.includes('C') ? { ...base, tp: step.tp ?? 1, tt: step.tt ?? 1 } : without(base, 'tp', 'tt', 'kw'));
    };
    return (
      <div className="behavior-obj">
        <label className="field">
          <select
            value={step.tk ?? 'beast'}
            aria-label="Which token"
            onChange={(e) =>
              onChange(
                e.target.value === 'custom'
                  ? without({ ...step, tk: 'custom', ty: 'C', tp: 1, tt: 1 }, 'tid', 'tn')
                  : without({ ...step, tk: e.target.value }, 'ty', 'tp', 'tt', 'kw', 'tid', 'tn'),
              )
            }
          >
            {BEHAVIOR_TOKENS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {step.tk === 'card' && <TokenPicker step={step} ownTokens={ownTokens} onChange={onChange} />}
        {custom && (
          <>
            <div className="behavior-obj-row" role="group" aria-label="Its card types">
              {BEHAVIOR_TYPES.filter((t) => t.id !== 'L').map((t) => (
                <label key={t.id} className="behavior-check">
                  <input type="checkbox" checked={types.includes(t.id)} onChange={() => toggleType(t.id)} />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
            {creature && (
              <div className="behavior-obj-row">
                <label className="field behavior-n">
                  <input
                    type="number"
                    min={0}
                    max={MAX_TOKEN_PT}
                    inputMode="numeric"
                    aria-label="Power"
                    value={step.tp ?? 1}
                    onChange={(e) => onChange({ ...step, tp: Math.max(0, Math.min(MAX_TOKEN_PT, Math.round(Number(e.target.value) || 0))) })}
                  />
                </label>
                <span className="behavior-pt-slash">/</span>
                <label className="field behavior-n">
                  <input
                    type="number"
                    min={1}
                    max={MAX_TOKEN_PT}
                    inputMode="numeric"
                    aria-label="Toughness"
                    value={step.tt ?? 1}
                    onChange={(e) => onChange({ ...step, tt: Math.max(1, Math.min(MAX_TOKEN_PT, Math.round(Number(e.target.value) || 1))) })}
                  />
                </label>
              </div>
            )}
            {creature && <KeywordChecks step={step} onChange={onChange} />}
          </>
        )}
        <label className="field">
          <select
            value={step.attacking ? 'attacking' : step.tapped ? 'tapped' : 'untapped'}
            aria-label="How they arrive"
            onChange={(e) =>
              onChange(
                e.target.value === 'attacking'
                  ? { ...without(step, 'tapped'), attacking: true }
                  : e.target.value === 'tapped'
                    ? { ...without(step, 'attacking'), tapped: true }
                    : without(step, 'tapped', 'attacking'),
              )
            }
          >
            <option value="untapped">Arrive untapped</option>
            <option value="tapped">Arrive tapped</option>
            <option value="attacking">Arrive tapped and attacking</option>
          </select>
        </label>
      </div>
    );
  }
  if (step.op === 'copy') {
    return (
      <div className="behavior-obj">
        <label className="field">
          <select
            value={step.own ? 'own' : 'token'}
            aria-label="What the copy is"
            onChange={(e) =>
              onChange(e.target.value === 'own' ? { ...step, x: { kind: 'fixed', n: 1 }, own: true } : without(step, 'own'))
            }
          >
            <option value="token">A token copy, beside the original</option>
            <option value="own">This card enters as the copy (Clone)</option>
          </select>
        </label>
        <span className="fine-print">The copy has</span>
        <KeywordChecks step={step} onChange={onChange} />
        <label className="behavior-check" title="Kiki-Jiki, Splinter Twin, Flameshadow Conjuring: the copy is around for this turn only.">
          <input type="checkbox" checked={!!step.eot} onChange={(e) => onChange(e.target.checked ? { ...step, eot: true } : without(step, 'eot'))} />
          <span>Sacrificed at the end of the turn</span>
        </label>
      </div>
    );
  }
  if (step.op === 'counter') {
    return (
      <div className="behavior-obj behavior-zones">
        <label className="field">
          <select
            value={step.ck ?? 'p1p1'}
            aria-label="Which counters"
            onChange={(e) => onChange({ ...step, ck: e.target.value === 'charge' ? 'charge' : 'p1p1' })}
          >
            <option value="p1p1">+1/+1 counters</option>
            <option value="charge">Charge counters (or any other kind)</option>
          </select>
        </label>
        <label className="field">
          <select
            value={step.each ? 'each' : 'own'}
            aria-label="On which permanents"
            onChange={(e) => onChange(e.target.value === 'each' ? { ...step, each: true } : without(step, 'each', 'q'))}
          >
            <option value="own">On this card</option>
            <option value="each">On each of your creatures</option>
          </select>
        </label>
      </div>
    );
  }
  if (step.op === 'addtype') {
    return (
      <div className="behavior-obj behavior-zones">
        <label className="field">
          <select
            value={step.ty ?? 'L'}
            aria-label="Which type"
            onChange={(e) => {
              const ty = e.target.value;
              onChange(ty === 'L' ? { ...step, ty } : without({ ...step, ty }, 'sub'));
            }}
          >
            {BEHAVIOR_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {step.ty === 'L' && (
          <label className="field">
            <select
              value={step.sub ?? ''}
              aria-label="Which basic land type"
              onChange={(e) => onChange(e.target.value ? { ...step, sub: e.target.value } : without(step, 'sub'))}
            >
              <option value="">No basic land type</option>
              {Object.entries(BASIC_BY_COLOR).map(([color, name]) => (
                <option key={color} value={color}>
                  {name} (taps for {`{${color}}`})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  }
  if (step.op === 'landfrom') {
    return (
      <div className="behavior-obj">
        <label className="field">
          <select
            value={step.from ?? 'graveyard'}
            aria-label="From where"
            onChange={(e) => onChange({ ...step, from: e.target.value as BehaviorZone })}
          >
            <option value="graveyard">From your graveyard</option>
            <option value="librarytop">From the top of your library</option>
          </select>
        </label>
      </div>
    );
  }
  return null;
}

/** What a rule's steps need explaining, behind one disclosure. */
function StepNotes({ rule, kind }: { rule: BehaviorRule; kind: RuleKind }) {
  const has = (...ops: BehaviorStepKind[]) => rule.steps.some((s) => ops.includes(s.op));
  const amounts = [...rule.steps.flatMap((s) => [s.x, ...(s.qx ? [s.qx] : [])]), ...(rule.cond ? [rule.cond.x] : [])];
  const notes: { key: string; text: React.ReactNode }[] = [];
  if (has('move', 'flicker')) {
    notes.push({
      key: 'q',
      text: (
        <>
          Criteria use the card search syntax, matched against this deck: <code>t:basic</code>, <code>t:creature mv&lt;=3</code>,{' '}
          <code>o:"draw a card"</code>. Leave it empty for any card. <code>set:</code> and <code>is:foil</code> are about a
          printing, so they never match here. The battlefield holds every permanent you control now, creatures included, so a
          sacrifice can go and find one; how a card lands there is the picker beside the zones.
        </>
      ),
    });
  }
  if (has('mana')) {
    notes.push({
      key: 'mana',
      text: '"Add X mana" is your mana pool, not a permanent: the mana is there for the rest of the turn you make it and gone at the end of it, spent or not. A Treasure is the same mana with a keep attached, so use this for the mana that vanishes, like a landfall trigger or a ritual, and the Treasure step for the mana that waits.',
    });
  }
  if (has('flicker')) {
    notes.push({
      key: 'flicker',
      text: 'A flicker takes permanents off the battlefield and puts them straight back, which fires everything they do on the way in. What it costs is what they were already doing: the mana arrives tapped again, and a creature is summoning sick again, so it cannot attack this turn. A token that leaves does not come back.',
    });
  }
  if (rule.steps.some((s) => s.op === 'move' && s.to === 'exile' && s.play)) {
    notes.push({
      key: 'play',
      text: 'Playable from exile is the impulse draw: the cards sit in exile and the simulator casts them for their mana cost while the turn lasts (this turn, or through the end of your next turn), the way it would cards in hand. A land exiled this way is not played, and whatever is not cast in time stays in exile. The cards count as seen, like a draw.',
    });
  }
  if (rule.steps.some((s) => s.op === 'move' && s.from === 'library' && s.win)) {
    notes.push({
      key: 'look',
      text: 'Looking at the top cards takes the matches from among that many off the top and puts the rest on the bottom in a random order (or into your graveyard, if the card says so). Muxus looks at six for Goblins; a "search the whole library" would overstate it. When the deck has goals on the Plan tab, a search or a look goes for the first piece the plan is missing, within what the criteria allow; otherwise it takes a random match.',
    });
  }
  if (rule.steps.some((s) => (s.op === 'move' || s.op === 'self') && (s.to ?? '').startsWith('library'))) {
    notes.push({
      key: 'library',
      text: 'Into the library on its own means a random spot, which is what shuffling a card back in comes to. Top and bottom go where they say. Send more than one card to either and they arrive in a random order, because nothing decided which went first. Only the library is ever searched from the top down, so it is also the only zone you can take cards out of.',
    });
  }
  if (has('self')) {
    notes.push({
      key: 'self',
      text: '"Put this card into a zone" is the card talking about itself, and it happens instead of where the card would otherwise go: a spell that exiles itself rather than hitting the graveyard, or one that shuffles back into the library. On a permanent it also takes the card off the battlefield, so anything it was doing there stops. A commander goes back to the command zone instead, and costs two more each time.',
    });
  }
  if (has('token')) {
    notes.push({
      key: 'token',
      text: 'Tokens are permanents like any other: they count as creatures, wake "enters" rules, and attack when combat says so, from the turn after they arrive unless they have haste. A Treasure pays for something and is sacrificed; a Clue is cracked and a Food eaten when the turn has mana spare. A token found by name is built from its card: a land token like Everywhere taps for mana from the turn after it arrives, and a creature token has its printed power. A token that leaves the battlefield is gone.',
    });
  }
  if (has('counter')) {
    notes.push({
      key: 'counter',
      text: 'On this card, the counters go on the copy that just arrived if there are two. "On each of your creatures" puts them on every creature the criteria finds, Archangel of Thune\'s way. +1/+1 counters add to power; any other kind is only counted, which is what "the counters on it" reads, so an Everflowing Chalice is an entry rule putting "the times it was kicked" charge counters on it and a mana rule tapping for that many.',
    });
  }
  if (has('pump', 'keyword')) {
    notes.push({
      key: 'pump',
      text:
        kind === 'static'
          ? 'For as long as this card is out, every creature the criteria above finds gets it, the ones that arrive later included. The amount is read again whenever the battlefield changes. "This card" is the card holding the rule alone.'
          : 'Until end of turn, for the creatures on the battlefield now: a Craterhoof\'s +X/+X, read once as it resolves. Combat comes after the turn\'s spells, so a pump in a play or entry rule is in time for the attack. "This card" is prowess: the card holding the rule alone.',
    });
  }
  if (has('keyword')) {
    notes.push({
      key: 'keyword',
      text: 'Only the keywords a goldfish can act on. Haste lets a creature attack and tap for mana the turn it arrives. Vigilance lets one that tapped for mana attack anyway, as if that mana went on spells after combat. Double strike counts its power twice. Lifelink turns its combat damage into life, which wakes "When you gain life" rules. Infect deals poison instead of damage. Nothing blocks here, so flying, trample and the rest would change nothing. "This card" gives them to the card holding the rule and nothing else.',
    });
  }
  if (has('discount')) {
    notes.push({
      key: 'discount',
      text: 'While this card is out, each of your spells matching the criteria costs that much less, generic mana only: a Medallion never pays a pip, and a {G}{G} spell costs {G}{G} whatever is out. The amount is read whenever the battlefield changes, so "the counters on it" is Animar. A printed "Affinity for artifacts" is read off the card already.',
    });
  }
  if (has('poison')) {
    notes.push({
      key: 'poison',
      text: 'Poison counters on the opponent, the same counter your life is the other way: ten is the game. Printed infect and toxic are read off the card; this step is for the cards that say it in a sentence, Fynn and Triumph of the Hordes.',
    });
  }
  if (isOppTrigger(rule.on)) {
    notes.push({
      key: 'opp',
      text: 'Fires off the table set under "How it plays the deck": each opponent draws once and casts a spell or two after your turn, about half of them creatures, and nothing else of theirs is known. With nobody at the table the rule never fires. "Once each turn" is once per round of the table.',
    });
  }
  if (rule.tax) {
    notes.push({
      key: 'tax',
      text: `"Unless they pay" is the table's call: at the Taxes setting a one-mana tax is paid that share of the time, and a bigger one that much less often (a {${rule.tax}} tax is paid ${rule.tax === 1 ? 'at the setting' : `one ${rule.tax === 2 ? 'half' : rule.tax === 3 ? 'third' : rule.tax === 4 ? 'quarter' : `${rule.tax}th`} as often`}). A paid tax is a rule that did not fire.`,
    });
  }
  if (has('oppsac')) {
    notes.push({
      key: 'oppsac',
      text: 'An edict: each opponent loses that many creatures from their board, fewest first when they have fewer, and every rule watching their creatures die fires per creature. The opponents only ever have creatures here, so "sacrifices a permanent" and "sacrifices a creature" are the same step.',
    });
  }
  if (has('oppdraws')) {
    notes.push({
      key: 'oppdraws',
      text: 'Each opponent draws that many, which wakes every rule watching them draw: a wheel under a Sheoldred, a Prosperity under a Smothering Tithe. Their hands are not tracked, so the draws are only the events.',
    });
  }
  if (amounts.some((x) => x.kind === 'opponents' || x.kind === 'oppcreatures')) {
    notes.push({
      key: 'oppamount',
      text: '"Your opponents" is the number at the table, zero when nobody is set. "Opponents\' creatures" counts what has landed on their boards and not been removed: a creature per two spells they cast, less what this deck killed.',
    });
  }
  if (rule.on === 'lifegain') {
    notes.push({
      key: 'lifegain',
      text: 'Fires once per time you gain life: each lifelink creature that connects is its own time, so is a Food, so is a rule that gains life. "What woke it" is the life gained that time; "life gained this turn" is the running total, reset each turn.',
    });
  }
  if (amounts.some((x) => x.kind === 'cause')) {
    notes.push({
      key: 'cause',
      text: '"What woke it" is the number behind the event: on a life-gain rule the life gained, on an enters, dies or sacrifice rule the power of the permanent (as it was, counters and anthems included while it was out), on a cast rule the spell\'s mana value, on an opponent\'s spell or creature its mana value. On a rule nothing woke it reads zero.',
    });
  }
  if (rule.oneshot) {
    notes.push({
      key: 'oneshot',
      text: 'Only the first time each game, then never again: a Saga\'s first chapter written as an entry rule, a Class level you only reach once. Counted per card rather than per copy, so two copies share the one firing.',
    });
  }
  if (has('copy')) {
    notes.push({
      key: 'copy',
      text: 'The copy is of the biggest permanent the criteria find (your creatures when the box is empty), never this card itself. It is that card for everything: its power, its types, its own "when it enters" and "when it dies" rules fire for the copy too. A token copy ceases to exist when it leaves the battlefield; "this card enters as the copy" swaps this card for the copy, the way a Clone does. Nothing here copies a spell, or doubles tokens.',
    });
  }
  if (rule.steps.some((s) => s.op === 'token' && (s.tapped || s.attacking))) {
    notes.push({
      key: 'tokentapped',
      text: 'Tokens that arrive tapped make no mana and do not attack this turn, haste or not. "Attacking" tokens made during the attack (an attack trigger) connect this combat for their printed power; made anywhere else, attacking is only tapped.',
    });
  }
  if (has('addtype')) {
    notes.push({
      key: 'addtype',
      text: 'The permanents the criteria finds are that type as well, for everything that asks: t:land in another rule, "lands you control", landfall. The criteria reads what cards are printed as, so a rule cannot feed on the type it adds. A basic land type is a mana ability: a creature made a Forest taps for {G} from the next turn.',
    });
  }
  if (has('extramana')) {
    notes.push({
      key: 'extramana',
      text: 'Each permanent the criteria finds adds this much more, in these colors, whenever it taps for mana. Badgermole Cub is t:creature, 1, green.',
    });
  }
  if (has('grantcast')) {
    notes.push({
      key: 'grantcast',
      text: 'While this card is on the battlefield, the simulator looks in that zone for spells as well as in your hand. Retrace pays the mana cost plus a land card from your hand, and the card goes back to the graveyard if it is not a permanent, so it can be cast again. Flashback exiles it after. Escape exiles that many other cards from your graveyard. Lands are played, not cast: for those, use "Play lands from another zone" as well.',
    });
  }
  if (has('dredge', 'grantdredge')) {
    notes.push({
      key: 'dredge',
      text: 'Whenever you would draw a card, the draw step included, the simulator may dredge instead: mill that many and put the card back in your hand. It always does for a spell, since a known card beats a random one and the mill feeds the graveyard. It does for a land only when your hand holds none, and not while something lets you play lands from the graveyard. It cannot dredge with fewer cards than that left in the library. Milled cards count as seen, for the card that dredged them.',
    });
  }
  if (has('landfrom')) {
    notes.push({
      key: 'landfrom',
      text: 'Your land drop can come from there as well as from your hand, and does when it is as good: a land you play from the graveyard or the library is one your hand keeps. A fetch played from the graveyard goes back there when it cracks, so Ramunap Excavator plays it again next turn.',
    });
  }
  if (has('tapsfor')) {
    notes.push({
      key: 'tapsfor',
      text: 'This replaces the mana ability the card database read, and makes the card a mana source if it was not one. The amount is read every turn the pool is built, so it can count the charge counters on it or your creatures (Gaea\'s Cradle). A creature without haste is summoning sick the turn it arrives, and one that taps for mana does not attack that turn unless it has vigilance. A rock taps the turn it lands. With "spend it only on" filled in, the mana pays only for spells matching it (Beastcaller Savant, Cavern of Souls), and nothing else can use it.',
    });
  }
  if (has('gainlife', 'loselife') || amounts.some((x) => x.kind === 'life')) {
    notes.push({
      key: 'life',
      text: 'Your life starts at 40 in Commander and 20 elsewhere. Nobody across the table deals damage, so only your own rules move it. What it is for is paying: an ability pays life only while that leaves you at a quarter of your starting life or more.',
    });
  }
  if (rule.steps.some((s) => s.op === 'move' && s.pick)) {
    notes.push({
      key: 'pick',
      text: '"Greatest mana value first" takes the biggest card that matches, power breaking a tie: the creature a Reanimate wants. "Least useful first" takes a token first, then anything that makes no mana, then the cheapest: the creature a sacrifice wants. Otherwise it is a random match, the way a search shuffles.',
    });
  }
  if (kind === 'activate') {
    notes.push({
      key: 'activate',
      text: 'The simulator uses abilities after the turn\'s spells, with mana nothing in hand could use, then tries casting again. It will not sacrifice a mana source (this one or another) while a spell is in hand, sacrifices a creature only when something pays for it, and makes mana only when that mana reaches a spell in hand. {T} means the card is tapped for the turn: no mana from it and no attack.',
    });
  }
  if (amounts.some((x) => x.kind === 'prev')) {
    notes.push({
      key: 'prev',
      text: '"The previous X" is what the step before it actually reached, not what it asked for. That is what makes a Windfall writable: discard X where X is your hand, then draw the previous X. A step that found less than it wanted hands on the smaller number, and the first step of a rule has nothing before it, so it reads zero.',
    });
  }
  if (amounts.some((x) => x.kind === 'matching')) {
    notes.push({
      key: 'matching',
      text: '"Your permanents matching" counts what you control right now against the criteria under it: t:elf is Distant Melody. Empty counts every permanent, tokens and lands included. "Count different names" counts seven Forests as one, the way Field of the Dead wants its lands.',
    });
  }
  if (amounts.some((x) => x.kind === 'devotion')) {
    notes.push({
      key: 'devotion',
      text: 'Devotion counts the mana symbols of those colors in the costs of your permanents, this one included once it is out. A hybrid symbol counts once even toward two colors, and {G/P} counts toward green. Lands and tokens have no cost, so they add nothing. Pick one color for Nykthos: the one your deck leans on.',
    });
  }
  if (amounts.some((x) => !!x.op)) {
    notes.push({
      key: 'op',
      text: (
        <>
          <code>÷</code> rounds down and <code>÷↑</code> rounds up, because the cards print both. Nothing is capped: half a
          99-card library really is 49 cards, and a step stops only when the zone it is working on runs out.
        </>
      ),
    });
  }
  if (rule.steps.some((s) => s.op === 'move' && queryHasX(s.q))) {
    notes.push({
      key: 'x',
      text: (
        <>
          <code>[X]</code> is the one thing here the card search does not know. Write it anywhere a number goes, say what it is
          worth below, and <code>mv&lt;=[X]</code> becomes <code>mv&lt;=5</code> as the rule resolves. <code>[X-1]</code> and{' '}
          <code>[X+2]</code> work too; nothing fancier does, and nothing goes below zero. This one <em>is</em> capped, at{' '}
          {MAX_QUERY_X}: the query is compiled once per value of X before the game starts, so the range has to be a short one.
        </>
      ),
    });
  }
  if (notes.length === 0) return null;
  return (
    <HowWorked label="How these steps work">
      {notes.map((n) => (
        <p key={n.key} className="fine-print">
          {n.text}
        </p>
      ))}
    </HowWorked>
  );
}

/**
 * Other ways to cast the card (rebuild plan F5): a price and a zone rather than
 * something the card does, so they sit under the rules instead of among them.
 * The rules still run whichever way it was cast.
 */
function CastOptionsEditor({
  options,
  onChange,
  permanent,
  creature,
}: {
  options: CastOption[];
  onChange: (next: CastOption[]) => void;
  permanent: boolean;
  creature: boolean;
}) {
  const used = new Set(options.map((o) => o.kind));
  // Flashback and retrace cast a spell again, so a permanent is not offered
  // them; evoke is a creature's, warp a permanent's. Escape, mayhem and
  // madness are printed on both.
  const offered = CAST_OPTIONS.filter((o) => (!o.spellOnly || !permanent) && (!o.creatureOnly || creature) && (!o.permanentOnly || permanent));
  const set = (i: number, next: CastOption) => onChange(options.map((o, k) => (k === i ? next : o)));
  const add = () => {
    const kind = offered.find((o) => !used.has(o.id));
    if (kind) onChange([...options, { kind: kind.id, ...(kind.hasCost ? { cost: '' } : {}), ...(kind.n ? { n: kind.id === 'suspend' ? 4 : 3 } : {}) }]);
  };
  return (
    <>
      {options.length > 0 && <h4 className="deck-stats-head">Other ways to cast it</h4>}
      {options.map((o, i) => {
        const info = CAST_OPTIONS.find((c) => c.id === o.kind)!;
        const bad = info.hasCost && !normalizeCost(o.cost);
        return (
          <div className="behavior-rule behavior-cast" key={i}>
            <div className="behavior-rule-head">
              <label className="field behavior-trigger">
                <select
                  value={o.kind}
                  aria-label="How it is cast"
                  onChange={(e) => {
                    const next = CAST_OPTIONS.find((c) => c.id === e.target.value)!;
                    set(i, {
                      kind: next.id as CastOptionKind,
                      ...(next.hasCost ? { cost: o.cost ?? '' } : {}),
                      ...(next.n ? { n: o.n ?? (next.id === 'suspend' ? 4 : 3) } : {}),
                    });
                  }}
                >
                  {offered
                    .filter((c) => c.id === o.kind || !used.has(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                className="behavior-drop"
                onClick={() => onChange(options.filter((_o, k) => k !== i))}
                aria-label="Remove this way to cast it"
              >
                <Icon name="trash" />
              </button>
            </div>
            <p className="fine-print">{info.hint}</p>
            {(info.hasCost || info.n) && (
              <div className="behavior-zones">
                {info.hasCost && (
                  <label className="field">
                    <input
                      type="text"
                      value={o.cost ?? ''}
                      maxLength={40}
                      aria-label="Its cost"
                      placeholder="Cost, like {2}{U}"
                      onChange={(e) => set(i, { ...o, cost: e.target.value })}
                    />
                  </label>
                )}
                {info.n && (
                  <label className="field behavior-n behavior-cast-n">
                    <input
                      type="number"
                      min={info.id === 'suspend' ? 1 : 0}
                      max={MAX_CAST_N}
                      inputMode="numeric"
                      aria-label={info.n}
                      value={o.n ?? 1}
                      onChange={(e) => set(i, { ...o, n: Math.max(0, Math.min(MAX_CAST_N, Math.round(Number(e.target.value) || 0))) })}
                    />
                  </label>
                )}
                {info.n && <span className="fine-print">{info.n}</span>}
              </div>
            )}
            {bad && <p className="fine-print behavior-nomatch">Write the cost in mana symbols, like {'{2}{U}'} or {'{0}'}. It is not saved until it reads as one.</p>}
          </div>
        );
      })}
      {options.length < MAX_CAST_OPTIONS && offered.some((o) => !used.has(o.id)) && (
        <button type="button" className="behavior-add" onClick={add}>
          <Icon name="plus" />
          <span>Cast it another way</span>
        </button>
      )}
    </>
  );
}
