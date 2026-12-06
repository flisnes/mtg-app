import {
  BASIC_BY_COLOR,
  BASIC_LAND_TYPES,
  cleanKeywords,
  collectBehaviorQueries,
  collectBehaviorTokens,
  compileBehavior,
  decodeEffectProfile,
  decodeFetchProfile,
  decodeManaProfile,
  describeCastOption,
  manaStepColors,
  normalizeCost,
  queryHasX,
  sourceColors,
  substituteQueryX,
  BEHAVIOR_TOKENS,
  TOKEN_ABILITIES,
  X_VARIANTS,
  MAX_DREDGE,
  type BehaviorAmount,
  type BehaviorCondition,
  type CardBehavior,
  type CastOption,
  type CastOptionKind,
  type CompiledBehavior,
  type DeckBoard,
  type EffectProfile,
  type OracleCard,
  type TokenOption,
} from '@mtg/shared';
import { parseManaCost, type ParsedCost, type PipColor } from './manaCost.js';
import type { ManaUnit } from './canPay.js';
import { compileCardQuery, isNonDeckCard, NO_ORACLE_TAGS, toSearchableEntry, type OracleTagResolver } from '@mtg/shared';
import { cleanGoals, collectGoalQueries, type SimGoal } from './goals.js';

// The deck, flattened into the shape the simulator wants: one entry per
// distinct card, a library that is one number per copy, and every fact the turn
// sequencer needs precomputed so the inner loop does no parsing.
//
// Built on the main thread and posted to the worker, so everything here has to
// survive structured clone: plain objects and typed arrays, no classes and no
// functions.
//
// Colors live as a WUBRGC bitmask rather than an array, because the sequencer
// asks "does this land widen my coverage" once per candidate per turn per game,
// and an OR beats a set union a few million times over.

export const MASK_BITS = 'WUBRGC';

export function colorMask(colors: string | undefined): number {
  let mask = 0;
  if (!colors) return 0;
  for (const c of colors) {
    const i = MASK_BITS.indexOf(c);
    if (i >= 0) mask |= 1 << i;
  }
  return mask;
}

/** One shared ManaUnit per color mask, so building a turn's pool allocates nothing. */
export const UNIT_BY_MASK: readonly ManaUnit[] = Array.from({ length: 1 << MASK_BITS.length }, (_, mask) => ({
  colors: ([...MASK_BITS] as PipColor[]).filter((_c, i) => mask & (1 << i)),
}));

export function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

/**
 * What a card does in a game of Magic, as far as the mana model can see.
 *
 *   land       a land you put down for your land drop
 *   fetch      a land that trades itself for another land out of the library
 *   rock       an artifact that taps for mana
 *   dork       a creature that taps for mana, and is summoning sick
 *   landramp   a spell that puts a land onto the battlefield
 *   extraland  a permanent that lets you play more than one land a turn
 *   ritual     a spell that puts mana straight into your mana pool
 *   spell      everything else, which is to say the cards you are trying to cast
 *
 * A ritual used to be a plain spell, on the grounds that the sequencer had
 * nothing to spend the burst on. It does now: the pool is mana this turn, the
 * spend loop reads it, and a ritual is only cast when something in hand is
 * waiting on exactly the mana it makes. What still separates it from a Treasure
 * is that it does not keep, which is why the two are different things here and
 * not one with a flag.
 */
export type SimRole = 'land' | 'fetch' | 'rock' | 'dork' | 'landramp' | 'extraland' | 'ritual' | 'spell';

/**
 * Card types as bits, the permanent layer's vocabulary (rebuild plan F2). What
 * a card is printed as lives on SimCard.types; what a permanent is *now*, after
 * an Ashaya has made it a land too, lives on the battlefield.
 */
export const T_CREATURE = 1;
export const T_LAND = 2;
export const T_ARTIFACT = 4;
export const T_ENCHANTMENT = 8;
export const T_TOKEN = 16;
/** Type letters (BehaviorStep.ty) to bits. */
export const TYPE_BIT: Readonly<Record<string, number>> = { C: T_CREATURE, L: T_LAND, A: T_ARTIFACT, E: T_ENCHANTMENT };

/**
 * Keywords as bits, the three this model can act on (BEHAVIOR_KEYWORDS). Haste
 * lets a creature attack and tap for mana the turn it arrives. Vigilance lets
 * one that tapped for mana attack anyway: there is no main phase after combat,
 * so the mana it made is read as spent there. Double strike counts its power
 * twice.
 */
export const KW_HASTE = 1;
export const KW_VIGILANCE = 2;
export const KW_DOUBLE = 4;
/** Printed only — the authored keyword step has no letter for it. */
export const KW_DEFENDER = 8;
/** Rebuild plan §6 step 3: combat damage gains that much life, and wakes the life-gain rules. */
export const KW_LIFELINK = 16;
/** Combat damage is poison counters instead of damage. */
export const KW_INFECT = 32;
const KW_BY_LETTER: Readonly<Record<string, number>> = { H: KW_HASTE, V: KW_VIGILANCE, D: KW_DOUBLE, L: KW_LIFELINK, I: KW_INFECT };

/** A step's keyword letters as KW_ bits. */
export function keywordBits(kw: string | undefined): number {
  let bits = 0;
  for (const c of cleanKeywords(kw)) bits |= KW_BY_LETTER[c] ?? 0;
  return bits;
}

/** A cast option, parsed once so the spend loop never meets a string. */
export interface SimKicker {
  cost: ParsedCost;
  /** Multikicker: paid as many times as the mana allows. */
  multi: boolean;
}

export interface SimGraveyardCast {
  /**
   * `cast` is a plain cast for its mana cost, which only a grant hands out
   * (Muldrotha). Madness is mayhem with another name: cast the turn it was
   * discarded, for its own price (rebuild plan §6 step 4).
   */
  kind: 'flashback' | 'retrace' | 'escape' | 'mayhem' | 'madness' | 'cast';
  cost: ParsedCost;
  /** Escape: other cards exiled from the graveyard. */
  n: number;
}

export interface SimSuspend {
  cost: ParsedCost;
  /** Time counters. */
  n: number;
}

/**
 * A way into exile that the card can be cast back out of (rebuild plan §6
 * step 4). Foretell: `setup` is the {2} paid to exile it, `cast` the foretell
 * cost. Plot: `setup` is the plot cost and `cast` is free. Warp: `setup` is
 * the warp cost the creature is cast for, it is exiled at that end step, and
 * `cast` is null for its own mana cost from then on.
 */
export interface SimExileCast {
  kind: 'foretell' | 'plot' | 'warp';
  setup: ParsedCost;
  cast: ParsedCost | null;
}

/**
 * What an Equipment or an Aura gives the creature it is on, read off its
 * "Equipped creature gets +N/+M and has ..." line (rebuild plan §6 step 2).
 *
 * The floor version, no targeting: while it is on the battlefield the bonus
 * sits on your best attacker (`recompute` in simulate.ts), free of its equip
 * cost. Reconfigure and living weapon are left out, and so is any bonus behind
 * an "as long as".
 */
export interface SimAttach {
  /** Equipment pays an equip cost at sorcery speed, so it goes on from the turn after it lands. An Aura is on as it resolves. */
  equipment: boolean;
  /** Power and toughness per unit of `per`. */
  power: number;
  toughness: number;
  /** How many units: a fixed 1, or your permanents matching a query ("+1/+1 for each artifact you control"). */
  per: BehaviorAmount;
  /** Keywords it grants, as KW_ bits: haste, vigilance, double strike. */
  kw: number;
}

export interface SimCard {
  oracleId: string;
  name: string;
  manaCost: string;
  cmc: number;
  role: SimRole;
  /** Playable for your land drop. A modal card with a land on the back is both. */
  land: boolean;
  /** Has a printed cost worth asking "could I cast this on turn N" about. */
  spell: boolean;
  /** Parsed once here so the inner loop never meets a regex. */
  cost: ParsedCost | null;
  /** Mana it makes, as a WUBRGC bitmask. Zero for a fetch, which makes none itself. */
  mask: number;
  /** How much mana it makes once online, or how many lands a land-ramp spell fetches. */
  adds: number;
  /** Whether it, or the land it finds, arrives tapped. */
  tapped: 'never' | 'always' | 'maybe';
  /** A fetch: which cards in this deck it could go and get, as indices into `cards`. */
  fetchTargets: number[];
  /** A land on the back face, so it is a land drop of last resort. */
  modal: boolean;
  /** All of `adds` is one color, chosen once. Lotus Field, Gilded Lotus. */
  oneColor: boolean;
  /** Mana with no nameable color: it pays generic and no pip. Exotic Orchard. */
  generic: boolean;
  /** Turns it stays online once it arrives, or 0 for forever. */
  life: number;
  /** Lands it costs you as it enters. */
  entry: number;
  /** Those lands go back to hand instead of the graveyard, so they can be replayed. */
  bounce: boolean;
  /** Colors this card gives every land you control while it is out. */
  grantMask: number;
  /** Copies in the library. Zero for a card that only sits in the command zone. */
  copies: number;
  /** In the command zone: always available, never drawn. */
  commander: boolean;
  /**
   * Stays on the battlefield once it resolves, so casting it does not put it in
   * the graveyard. Read off the type line and nothing else — the sequencer does
   * not track non-mana permanents, it only needs to know they are not in the
   * yard, because a behavior can go looking there.
   */
  permanent: boolean;
  /**
   * It is a creature on the front face, so it can attack and a rule can go
   * looking for it. Read off the type line for the same reason `permanent` is:
   * nothing here animates a Dryad Arbor or turns a Gideon sideways.
   */
  creature: boolean;
  /**
   * Printed power, or zero. `*` and `X` read as zero rather than as a guess,
   * which is the omission §11.4 asks for: "the greatest power among creatures
   * you control" comes out low on a deck full of them, never high.
   */
  power: number;
  /**
   * An instant on the front face, so the interaction policy can hold it up.
   * Off the type line like `permanent` and `creature`: nothing here knows what
   * a card is *for*, only when you are allowed to cast it.
   */
  instant: boolean;
  /**
   * Counted by the keep rule: the opener keeps a seven holding `keepMin` to
   * `keepMax` of these. Lands unless the Opening hand panel says otherwise,
   * because that panel's rule is the one the user set and the simulator
   * mulliganing on a different one made the two quietly disagree.
   */
  keeps: boolean;
  /**
   * The card's face, for the goldfish trace's battlefield. Small rather than
   * normal: a board row is a dozen tiles a hundred pixels wide, and the normal
   * scan is six times the bytes for pixels nobody sees.
   */
  image: string | null;
  /**
   * What it does to your hand, library and graveyard on resolution, or null for
   * the great majority of cards that do none of it unconditionally. Decoded
   * here so the inner loop never touches a tuple. See EffectProfile.
   */
  effect: EffectProfile | null;
  /**
   * What the *user* says it does, which replaces `effect` rather than adding to
   * it. Null for every card nobody has authored, which is nearly all of them.
   *
   * Replace and not merge, because the editor opens on `effect` rendered in the
   * same grammar: editing what we read and writing your own are one gesture, so
   * a saved behavior already contains whatever of the derived reading the user
   * wanted to keep. Merging would double every step they left alone.
   */
  behavior: CompiledBehavior | null;
  /** Front-face card types as T_ bits, plus T_TOKEN on a token. */
  types: number;
  /** Printed keywords as KW_ bits. */
  keywords: number;
  /**
   * A Theros god's condition: it is not a creature, and does not attack, while
   * your devotion to `want`'s colors (WUBRG as bits 1 to 16) is below `n`.
   * Null for every card that is simply what its type line says.
   */
  god: { want: number; n: number } | null;
  /** Printed toughness, or zero, read the way `power` is. */
  toughness: number;
  /**
   * A token, appended after the deck's own cards (rebuild plan F3). It has no
   * copies and no library slot; it exists only on the battlefield and ceases to
   * exist the moment it leaves.
   */
  token: boolean;
  /**
   * An authored mana ability whose amount reads the game (charge counters, your
   * creatures). Read every time the pool is built; null for the fixed `adds`.
   */
  manaAmount: BehaviorAmount | null;
  /**
   * Mana this card makes may only be spent on spells matching this query
   * ("t:instant or t:sorcery"), or null for mana that pays for anything.
   * Resolved through SimDeck.filters like every other criteria. An authored
   * mana ability sets it from its `q`; otherwise a database reading flagged
   * restricted sets it from the card's "spend this mana only" text
   * (`restrictionQuery`). A query with no filter behind it (SPEND_NOTHING)
   * pays for no spell at all.
   */
  spendQ: string | null;
  /** An authored mana ability that taps only while this holds (Mox Opal), or null. */
  manaCond: BehaviorCondition | null;
  kicker: SimKicker | null;
  gyCast: SimGraveyardCast | null;
  suspend: SimSuspend | null;
  /**
   * Evoke (rebuild plan §6 step 4): cast for this when its mana cost is out of
   * reach, sacrificed on arrival. Null when it has none, or when nothing on the
   * card happens on arrival or on death, since evoking a blank is a card thrown
   * away.
   */
  evoke: ParsedCost | null;
  /** Foretell, plot or warp: a way into exile it is cast back out of. See SimExileCast. */
  exileCast: SimExileCast | null;
  /** Convoke: untapped creatures pay the generic part. Delve: cards exiled from the graveyard do. */
  convoke: boolean;
  delve: boolean;
  /**
   * "As an additional cost to cast this spell, sacrifice a <creature>": the
   * query that finds what qualifies, '' for any permanent, null for no such
   * cost. The spell waits in hand until the board has one. A rule on the card
   * is trusted to do the sacrificing (the shipped verdicts do); a card with no
   * rule sacrifices the least useful match as it is cast.
   */
  addlSac: string | null;
  /**
   * Dredge N of its own: printed, or from a "While it is in your graveyard"
   * rule, which replaces the printed number. 0 for none. A grant from another
   * card (The Necrobloom) is read off the battlefield instead.
   */
  dredge: number;
  /** Printed "Equipped/Enchanted creature gets ..." bonus, or null. See SimAttach. */
  attach: SimAttach | null;
  /** Printed "Toxic N": poison counters alongside its combat damage, or 0. */
  toxic: number;
  /**
   * Printed "Affinity for <these>" (rebuild plan §6 step 8), as the query that
   * counts them: it costs {1} less for each permanent you control matching it.
   * Null for every card without the keyword.
   */
  affinity: string | null;
  /**
   * A printed tax or lock that lands on you as well as the table (rebuild
   * plan §6 step 1 leftovers): Thalia's "noncreature spells cost {1} more",
   * Winter Orb, Rule of Law. The sentence, or null. Not applied to the deck's
   * own numbers, which is why it has to be said: these cards read as blanks and
   * the deck's own curve comes out faster than it is.
   */
  stax: string | null;
  /**
   * A printed counterspell (rebuild plan E4): 0 for none, else which of the
   * table's spells it can hit: 1 any, 2 creature spells, 3 noncreature spells.
   * Read off the first sentence ("Counter target noncreature spell"), so a
   * modal or conditional counter stays 0, the floor side. Under the `answer`
   * policy it waits in hand for an opponent's spell.
   */
  counter: 0 | 1 | 2 | 3;
  /**
   * Printed creature removal (rebuild plan E4): "destroy target creature",
   * "exile target permanent", "target creature gets -N/-N". It kills one
   * creature on the opponent with the most when it resolves, and under the
   * `answer` policy waits in hand until there is one. Burn is not read as
   * removal (it keeps going face), nor is a wrath (it would hit your board).
   */
  removal: boolean;
}

/**
 * How much of the deck the simulator actually plays out, in copies.
 *
 * §11.4's point: every unmodelled card is an effect we fail to *apply*, never
 * one we invent, so the trajectory curves come out systematically pessimistic
 * and the bias is largest for the decks doing the most interesting things. The
 * fix is not to model more cards, it is to say how many we modelled — which
 * makes the pessimism visible instead of load-bearing, and doubles as this
 * feature's own progress metric.
 *
 * "Blank" is not an accusation. A Lightning Bolt resolving as a blank is the
 * model being right: it does nothing to your hand, your library or your mana.
 * The number that matters is on top of this one and needs the oracle tags —
 * see missedDrawCopies().
 */
export interface SimCoverage {
  /** Copies in the library, the denominator everything else is out of. */
  library: number;
  /** Lands, which resolve by being put onto the battlefield and nothing else. */
  lands: number;
  /** Ramp: rocks, dorks, land ramp, fetches, extra land drops. */
  mana: number;
  /** Non-land cards carrying an effect profile the sequencer resolves. */
  effects: number;
  /** Of those, ones where at least one amount is a floor we could not read exactly. */
  floored: number;
  /** Everything else: cast, pays its cost, leaves your hand, does nothing. */
  blanks: number;
  /**
   * Copies playing out the way the user said rather than the way the card
   * database read them. Counted apart from the buckets above, like `floored`,
   * because an authored card is still a land or a spell.
   *
   * This is the one number on the report that points the other way. Everything
   * else here exists because §11.4's unmodelled cards bias the curves *down*,
   * so the panel can call them a floor. An authored behavior can bias them up,
   * and a reader who cannot see how much of the deck is authored cannot price
   * that in.
   */
  authored: number;
  /**
   * Copies playing a default behavior that ships with the app (the reviewed
   * EDH staples, `defaultBehaviors.ts`). Apart from `authored` because nobody
   * in this deck chose them; they are written to err low, but they are still a
   * reading above the database's, and the coverage line says how many.
   */
  defaults: number;
  /**
   * Copies whose printed tax or lock hits your own spells too (SimCard.stax)
   * and is not applied. The one count here that says the numbers run *high*.
   */
  stax: number;
}

/**
 * One move step's criteria, resolved against this deck.
 *
 * The Scryfall parser runs here, once per distinct criteria string per deck
 * build, and what reaches the worker is a byte per card. That is the only
 * arrangement that makes a query affordable: the alternative is parsing and
 * matching inside a loop that runs twenty thousand games deep.
 */
export interface SimFilter {
  q: string;
  /**
   * 1 where `cards[i]` matches. One row of `cards.length` normally; when
   * `varies`, `X_VARIANTS` rows stacked, so the value of `[X]` indexes a row
   * and the lookup is still a single byte.
   *
   * Each of those is itself `SimDeck.variants` rows, one per combination of
   * the types a static rule can add (rebuild plan F6): with an Ashaya out a
   * creature is a Forest land, and `t:land` has to find it. The row for a card
   * is `(x * variants + v) * cards.length`, with `v` the permanent's added-type
   * bits, and zero everywhere off the battlefield.
   */
  match: Uint8Array;
  /** The query holds an `[X]`, so `match` is a stack rather than a row. */
  varies: boolean;
}

export interface SimDeck {
  cards: SimCard[];
  /** One entry per copy in the library: an index into `cards`. */
  library: Int32Array;
  /** Cards in the command zone, which you have every game and never draw. */
  commanders: number[];
  /** False when the card DB predates the mana profile, which reads identically to "no mana". */
  hasManaData: boolean;
  /** How much of the library the sequencer resolves rather than blanks. */
  coverage: SimCoverage;
  /** Every criteria string the deck's behaviors use, precompiled. Usually empty. */
  filters: SimFilter[];
  /** Token kinds, by `tokenKey`, to their index in `cards`. */
  tokens: Record<string, number>;
  /**
   * The distinct types static rules add, as `ty` plus `sub` ("LG" is a Forest
   * land). Bit g of a permanent's added-type set is `typeGrants[g]`.
   */
  typeGrants: string[];
  /** `2 ** typeGrants.length`: the filter rows per `[X]` value. */
  variants: number;
  /**
   * The deck's goals (rebuild plan E1), read at the end of each simulated
   * turn, and what a search goes looking for. Their criteria are in `filters`.
   */
  goals: SimGoal[];
}

/** More added types than this and the grants past it are dropped: the filter stack doubles with each. */
export const MAX_TYPE_GRANTS = 3;

export interface DeckRow {
  quantity: number;
  board: DeckBoard;
  oracle?: OracleCard;
}

const faces = (typeLine: string) => typeLine.split('//').map((f) => f.trim());
const isLandFace = (face: string) => /\bLand\b/.test(face);
/** The front face decides where a cast card ends up: on the battlefield, or in the yard. */
const isPermanentFace = (face: string) => /\b(Creature|Artifact|Enchantment|Planeswalker|Battle|Land)\b/i.test(face);
const isCreatureFace = (face: string) => /\bCreature\b/i.test(face);
/** An instant, which is the one card type you are allowed to hold up. */
const isInstantFace = (face: string) => /\bInstant\b/i.test(face);
/** Printed power as a number. A `*` or an `X` is worth nothing rather than a guess. */
const powerOf = (raw: string | null | undefined): number => {
  if (!raw) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function roleOf(oracle: OracleCard, landFront: boolean, landAnywhere: boolean): SimRole {
  // Krosan Verge and the Landscape cycle both tap for {C} and search. They are
  // filed as the colorless land they are and the search half is dropped,
  // because it costs {2} and a turn. Same call phase 3 made, same reason.
  if (oracle.fetch && !oracle.produces) return 'fetch';
  if (landAnywhere) return 'land';
  const kind = decodeManaProfile(oracle.mana)?.kind;
  if (kind === 'rock' || kind === 'dork' || kind === 'landramp') return kind;
  // Burst mana. A plain spell until the sequencer had a mana pool to put it in;
  // see SimRole. The colors and the amount are already on the mana profile, so
  // nothing here reads text.
  if (kind === 'ritual') return 'ritual';
  // An Exploration is not a source and never was, which is why it sat in
  // 'spell' until phase 9. What it is, is a second land drop every turn, and
  // the sequencer has had a land-drop loop to hang that on since this phase.
  if (kind === 'extraland') return 'extraland';
  return landFront ? 'land' : 'spell';
}

/** A land the simulator can put onto the battlefield, and what it is worth there. */
interface LandInfo {
  index: number;
  typeLine: string;
  basic: boolean;
}

/**
 * @param behaviors Authored behavior for this deck, by oracleId. Omitted by
 * every caller that only wants the card database's reading — the goldfish trace
 * and the stats sheet both pass one, the acceptance rig does not.
 */
export function buildSimDeck(
  rows: readonly DeckRow[],
  behaviors?: ReadonlyMap<string, CardBehavior>,
  /** The Opening hand panel's keep query. Blank or absent keeps on lands. */
  keepQuery?: string,
  /** Which of `behaviors` are shipped defaults rather than the user's, by oracleId. */
  defaulted?: ReadonlySet<string>,
  /**
   * The token cards a rule names out of the card database (`tk: 'card'`), by
   * oracle id. A rule whose token is missing here makes nothing, which is the
   * floor side: the caller loads them and the deck is rebuilt when they land.
   */
  tokenOracles?: ReadonlyMap<string, OracleCard>,
  /** The Plan tab's goals, as stored. Cleaned here so the worker never sees a malformed one. */
  goals?: readonly SimGoal[],
  /** The turns simulated, which caps a goal's turn. */
  maxTurn = 8,
  /**
   * What `otag:` resolves against in the keep query and in every criteria
   * string. Without one such a term reads as name text, which is what the
   * rigs and the golden suite have always run on.
   */
  tags: OracleTagResolver = NO_ORACLE_TAGS,
): SimDeck {
  const cards: SimCard[] = [];
  /** The card behind each entry of `cards`, kept only long enough to run the filters. */
  const oracles: OracleCard[] = [];
  const byOracle = new Map<string, number>();
  const commanders: number[] = [];
  const landInfo: LandInfo[] = [];
  const fetchInfo: { index: number; types: string; basicOnly: boolean }[] = [];
  let libraryCopies = 0;
  let profiled = 0;

  for (const r of rows) {
    const o = r.oracle;
    if (!o || r.quantity <= 0) continue;
    if (r.board !== 'main' && r.board !== 'commander') continue;
    if (isNonDeckCard(o)) continue;

    const existing = byOracle.get(o.oracleId);
    if (existing !== undefined) {
      if (r.board === 'main') {
        const card = cards[existing]!;
        card.copies += r.quantity;
        card.commander = false;
        libraryCopies += r.quantity;
      }
      continue;
    }

    const parts = faces(o.typeLine);
    const landFront = isLandFace(parts[0] ?? '');
    const landAnywhere = parts.some(isLandFace);
    const role = roleOf(o, landFront, landAnywhere);
    const profile = decodeManaProfile(o.mana);
    const fetch = role === 'fetch' ? decodeFetchProfile(o.fetch) : null;
    if (profile || fetch) profiled++;

    const index = cards.length;
    byOracle.set(o.oracleId, index);
    const behavior = compileBehavior(behaviors?.get(o.oracleId));
    const card = simCardOf(o, behavior, r.board === 'main' ? r.quantity : 0, r.board === 'commander');
    if (behavior) applyAuthoredObject(card, behavior);
    cards.push(card);
    oracles.push(o);

    if (r.board === 'main') {
      libraryCopies += r.quantity;
      // Only the library can answer a search, and only a land that makes mana
      // is worth finding: a Bojuka Bog is findable and pays for nothing.
      if (role === 'land' && colorMask(o.produces) !== 0) {
        landInfo.push({ index, typeLine: o.typeLine, basic: /^Basic\b/i.test(o.typeLine) });
      }
    } else {
      commanders.push(index);
    }
    if (fetch) fetchInfo.push({ index, types: fetch.types, basicOnly: fetch.basicOnly });
  }

  // A source whose color is chosen as it enters (Coldsteel Heart, Chrome Mox's
  // imprint) is read by the database as every color. You would choose one the
  // deck can use, so it is narrowed to the deck's own identity: still generous
  // (the choice is made once, not per spell), no longer a five-color rock in a
  // mono-green deck.
  const deckMask = oracles.reduce((mask, o) => mask | colorMask(Array.isArray(o.colorIdentity) ? o.colorIdentity.join('') : String(o.colorIdentity ?? '')), 0);
  if (deckMask !== 0) {
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]!;
      if (card.behavior?.tap || popcount(card.mask) < 5 || !printedChosenColor(oracles[i]!.oracleText)) continue;
      card.mask &= deckMask;
    }
  }

  for (const f of fetchInfo) {
    const wanted = [...f.types].map((letter) => BASIC_LAND_TYPES[letter]).filter((t): t is string => !!t);
    const targets: number[] = [];
    for (const land of landInfo) {
      if (f.basicOnly && !land.basic) continue;
      if (!wanted.some((type) => new RegExp(`\\b${type}\\b`).test(land.typeLine))) continue;
      targets.push(land.index);
    }
    const card = cards[f.index]!;
    card.fetchTargets = targets;
    // A fetch makes no mana of its own, so its mask is what it could go and
    // get. The sequencer needs that to decide which land drop widens its colors
    // without rescanning the library once per candidate per turn; what it
    // actually finds is resolved against the library at the time.
    card.mask = targets.reduce((mask, i) => mask | cards[i]!.mask, 0);
  }

  // Tokens, after every real card, so no library slot and no fetch target ever
  // points at one. What makes them cards at all is that everything reading a
  // permanent — filters, entry watchers, the creature count, combat — then
  // works on a Beast token without knowing it is one.
  const tokenSpecs = new Map<string, TokenOption>();
  for (const card of cards) collectBehaviorTokens(card.behavior, tokenSpecs);
  // A Treasure is a source, not a card, everywhere but one: a rule watching
  // for sacrifices (rebuild plan E3) has to be able to ask whether the thing
  // sacrificed was an artifact. So it gets a card, only in a deck that asks.
  if (cards.some((c) => (c.behavior?.sacrifice.length ?? 0) > 0)) tokenSpecs.set('treasure', BEHAVIOR_TOKENS[0]!);
  const tokens: Record<string, number> = {};
  for (const [key, spec] of tokenSpecs) {
    const made = spec.oracleId ? tokenFromCard(spec.oracleId, tokenOracles, behaviors) : tokenCard(key, spec);
    if (!made) continue;
    tokens[key] = cards.length;
    cards.push(made.card);
    oracles.push(made.oracle);
  }

  const library = new Int32Array(libraryCopies);
  let at = 0;
  for (let i = 0; i < cards.length; i++) {
    for (let c = 0; c < cards[i]!.copies; c++) library[at++] = i;
  }

  const coverage: SimCoverage = { library: libraryCopies, lands: 0, mana: 0, effects: 0, floored: 0, blanks: 0, authored: 0, defaults: 0, stax: 0 };
  for (const card of cards) {
    if (card.stax && (card.copies > 0 || card.commander)) coverage.stax += Math.max(1, card.copies);
    if (card.copies <= 0) continue;
    if (card.role === 'land' || card.role === 'fetch') coverage.lands += card.copies;
    else if (card.role !== 'spell') coverage.mana += card.copies;
    else if (card.effect || card.behavior || card.attach || card.affinity) coverage.effects += card.copies;
    else coverage.blanks += card.copies;
    if (card.behavior && defaulted?.has(card.oracleId)) coverage.defaults += card.copies;
    else if (card.behavior) coverage.authored += card.copies;
    // Counted apart from the buckets above, not instead of them: a Read the
    // Bones is modelled *and* flagged, and both facts belong on the line.
    if (card.effect?.unknown && !card.behavior) coverage.floored += card.copies;
  }

  applyKeepQuery(cards, oracles, keepQuery, tags);

  const typeGrants = collectTypeGrants(cards);
  const variants = 1 << typeGrants.length;
  const cleanedGoals = cleanGoals(goals ?? [], maxTurn);
  return {
    cards,
    library,
    commanders,
    hasManaData: profiled > 0,
    coverage,
    filters: buildFilters(cards, oracles, typeGrants, cleanedGoals, tags),
    tokens,
    typeGrants,
    variants,
    goals: cleanedGoals,
  };
}

/** A card of the deck as the sequencer sees it, before any authored rule changes what it is. */
function simCardOf(o: OracleCard, behavior: CompiledBehavior | null, copies: number, commander: boolean): SimCard {
  const parts = faces(o.typeLine);
  const landFront = isLandFace(parts[0] ?? '');
  const landAnywhere = parts.some(isLandFace);
  const role = roleOf(o, landFront, landAnywhere);
  const profile = decodeManaProfile(o.mana);
  const fetch = role === 'fetch' ? decodeFetchProfile(o.fetch) : null;
  const card: SimCard = {
    oracleId: o.oracleId,
    name: o.name,
    manaCost: o.manaCost ?? '',
    cmc: o.cmc,
    role,
    land: landAnywhere || role === 'fetch',
    // A land has nothing to pay, so it has nothing to check.
    spell: !landFront && !!o.manaCost,
    cost: landFront ? null : parseManaCost(o.manaCost),
    // The profile's colors, not `produces` — see sourceColors(). A card whose
    // mana has no nameable color keeps an empty mask and pays generic only.
    mask: colorMask(profile ? sourceColors(profile, o.produces) : o.produces),
    // A utility land that taps for nothing still costs you your land drop and
    // adds no mana, which is exactly what a zero says.
    adds: profile?.adds ?? (role === 'land' && !o.produces ? 0 : 1),
    tapped: fetch?.tapped ?? profile?.tapped ?? 'never',
    fetchTargets: [],
    modal: landAnywhere && !landFront,
    oneColor: !!profile?.oneColor && (profile?.adds ?? 0) > 1,
    generic: !!profile?.opponent,
    life: profile?.life ?? 0,
    entry: profile?.entry ?? 0,
    bounce: !!profile?.bounce,
    grantMask: colorMask(o.grants),
    copies,
    commander,
    permanent: isPermanentFace(parts[0] ?? ''),
    creature: isCreatureFace(parts[0] ?? ''),
    power: powerOf(o.power),
    instant: isInstantFace(parts[0] ?? ''),
    keeps: landAnywhere || role === 'fetch',
    image: o.imageSmall ?? o.imageNormal ?? null,
    effect: decodeEffectProfile(o.effect),
    behavior,
    types: typeBits(parts[0] ?? ''),
    keywords: printedKeywords(o.oracleText),
    god: godClause(o.oracleText),
    toughness: powerOf(o.toughness),
    token: false,
    // An amount the database floored at one ("for each Elf you control"), or
    // read as a flat one (Gaea's Cradle), is read off the card when its words
    // say what to count, so it can be zero, which on most turns it is.
    manaAmount: profile && (role === 'rock' || role === 'dork' || role === 'land') ? printedManaAmount(o.oracleText) : null,
    spendQ: profile?.restricted ? restrictionQuery(o.oracleText) : null,
    manaCond: null,
    kicker: null,
    gyCast: null,
    suspend: null,
    evoke: null,
    exileCast: null,
    convoke: false,
    delve: false,
    addlSac: printedAdditionalSacrifice(o.oracleText),
    dredge: printedDredge(o.oracleText),
    attach: printedAttach(o.typeLine, o.oracleText),
    toxic: printedToxic(o.oracleText),
    affinity: printedAffinity(o.oracleText),
    stax: printedSymmetricTax(o.oracleText),
    counter: isInstantFace(parts[0] ?? '') ? printedCounter(o.oracleText) : 0,
    removal: !landFront && !isPermanentFace(parts[0] ?? '') ? printedRemoval(o.oracleText) : false,
  };
  // The other ways the card prints to cast it (rebuild plan §6 step 4), before
  // an authored option replaces any of them in applyAuthoredObject.
  applyCastOptions(card, printedCastOptions(o.oracleText, behavior));
  return card;
}

/** The kinds that share one slot on the card: an authored one replaces the printed one of the same slot. */
const CAST_SLOT: Readonly<Record<CastOptionKind, 'kicker' | 'graveyard' | 'suspend' | 'evoke' | 'exile' | 'convoke' | 'delve'>> = {
  kicker: 'kicker',
  multikicker: 'kicker',
  flashback: 'graveyard',
  retrace: 'graveyard',
  escape: 'graveyard',
  mayhem: 'graveyard',
  madness: 'graveyard',
  suspend: 'suspend',
  evoke: 'evoke',
  foretell: 'exile',
  plot: 'exile',
  warp: 'exile',
  convoke: 'convoke',
  delve: 'delve',
};

/**
 * Something happens when this card arrives or dies, so an evoke is worth
 * paying for: an arrival or death rule, or a one-shot reading of its text.
 */
function evokeWorth(card: SimCard): boolean {
  const b = card.behavior;
  if (b) return b.etb.length > 0 || b.play.length > 0 || b.death.length > 0;
  return !!card.effect && !card.effect.repeatable;
}

/** File a list of cast options onto the card, parsed once so the spend loop never meets a string. */
function applyCastOptions(card: SimCard, options: readonly CastOption[]): void {
  for (const o of options) {
    const cost = o.cost ? parseManaCost(normalizeCost(o.cost)) : null;
    switch (o.kind) {
      case 'kicker':
      case 'multikicker':
        if (cost) card.kicker = { cost, multi: o.kind === 'multikicker' };
        break;
      case 'retrace':
        if (card.cost) card.gyCast = { kind: 'retrace', cost: card.cost, n: 0 };
        break;
      case 'flashback':
      case 'escape':
      case 'mayhem':
      case 'madness':
        if (cost) card.gyCast = { kind: o.kind, cost, n: o.n ?? 0 };
        break;
      case 'suspend':
        if (cost) card.suspend = { cost, n: Math.max(1, o.n ?? 1) };
        break;
      case 'evoke':
        // Only a creature, and only one worth evoking. Read after the rules
        // are on the card, so an authored arrival rule makes it worth it.
        if (cost && card.creature && evokeWorth(card)) card.evoke = cost;
        break;
      case 'foretell':
        if (cost) card.exileCast = { kind: 'foretell', setup: FORETELL_SETUP, cast: cost };
        break;
      case 'plot':
        if (cost) card.exileCast = { kind: 'plot', setup: cost, cast: FREE_COST };
        break;
      case 'warp':
        if (cost && card.permanent) card.exileCast = { kind: 'warp', setup: cost, cast: null };
        break;
      case 'convoke':
        card.convoke = true;
        break;
      case 'delve':
        card.delve = true;
        break;
    }
  }
}

const FORETELL_SETUP: ParsedCost = parseManaCost('{2}');
const FREE_COST: ParsedCost = parseManaCost('{0}');

/** An authored option empties the printed one of the same slot before it is applied. */
function clearCastSlot(card: SimCard, slot: (typeof CAST_SLOT)[CastOptionKind]): void {
  switch (slot) {
    case 'kicker':
      card.kicker = null;
      break;
    case 'graveyard':
      card.gyCast = null;
      break;
    case 'suspend':
      card.suspend = null;
      break;
    case 'evoke':
      card.evoke = null;
      break;
    case 'exile':
      card.exileCast = null;
      break;
    case 'convoke':
      card.convoke = false;
      break;
    case 'delve':
      card.delve = false;
      break;
  }
}

const CAST_KEYWORDS = new Set<string>(['kicker', 'multikicker', 'flashback', 'retrace', 'mayhem', 'madness', 'evoke', 'foretell', 'plot', 'warp', 'convoke', 'delve']);
/** `kicker {2}`, `foretell {1}{U}`, `convoke`, `suspend 3—{0}`: one keyword and its cost, as one comma-separated part of a keyword line. */
const CAST_PART = /^([a-z]+)(?: (\d+))?(?:\s*[—–-]\s*|\s+)?((?:\{[^}]+\})+)?$/;
/** "Escape—{2}{U}, Exile five other cards from your graveyard." */
const ESCAPE_LINE = /^escape\s*[—–-]\s*((?:\{[^}]+\})+), exile (\w+) other cards?/i;
/** "Flashback—{1}{U}, Pay 3 life.": a keyword whose cost has more to it than mana. */
const COST_WITH_RIDER = /^[a-z]+(?: \d+)?\s*[—–-]\s*(?:\{[^}]+\})+,\s*\S/i;
const SMALL_NUMBERS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/**
 * The other ways to cast it that the card prints as keywords (rebuild plan §6
 * step 4): kicker, flashback, escape, suspend, madness, evoke, foretell, plot,
 * warp, convoke, delve, retrace, mayhem. Read off the keyword lines the way
 * printed haste is; a kicker whose cost is not plain mana ("Kicker—Sacrifice
 * an artifact", "{B} and/or {R}") is not read. Kicker and multikicker only
 * count when a rule on the card reads "the times it was kicked": kicking a
 * card whose kicker the model cannot see is mana thrown away.
 */
export function printedCastOptions(text: string | null | undefined, behavior: CompiledBehavior | null): CastOption[] {
  if (!text) return [];
  const out: CastOption[] = [];
  const seen = new Set<string>();
  const add = (o: CastOption) => {
    if (seen.has(o.kind)) return;
    seen.add(o.kind);
    out.push(o);
  };
  const readsKicked = !!behavior && JSON.stringify(behavior).includes('"kicked"');
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\([^)]*\)/g, '').trim();
    if (!line) continue;
    const escape = ESCAPE_LINE.exec(line);
    if (escape) {
      const cost = normalizeCost(escape[1]);
      const n = SMALL_NUMBERS[escape[2]!.toLowerCase()] ?? (/^\d+$/.test(escape[2]!) ? Number(escape[2]) : null);
      if (cost && n !== null) add({ kind: 'escape', cost, n });
      continue;
    }
    // "Flashback—{1}{U}, Pay 3 life": the dash means the price has a rider
    // beyond the mana, which this does not read. A plain "Flashback {3}{R}"
    // has none.
    if (COST_WITH_RIDER.test(line)) continue;
    for (const part of line.split(/,\s*/)) {
      const m = CAST_PART.exec(part.trim().toLowerCase());
      if (!m) continue;
      const word = m[1]!;
      const cost = m[3] ? normalizeCost(m[3]) : null;
      if (word === 'suspend') {
        const n = m[2] ? Number(m[2]) : 0;
        if (cost && n >= 1) add({ kind: 'suspend', cost, n });
        continue;
      }
      if (!CAST_KEYWORDS.has(word) || m[2]) continue;
      if (word === 'convoke' || word === 'delve' || word === 'retrace') {
        if (!cost) add({ kind: word });
        continue;
      }
      if (!cost) continue;
      if ((word === 'kicker' || word === 'multikicker') && !readsKicked) continue;
      add({ kind: word as CastOptionKind, cost });
    }
  }
  return out;
}

/** The sacrificed thing's words, as the query that finds it; "permanent" is any. */
const SAC_WORDS: Readonly<Record<string, string>> = {
  creature: 't:creature',
  artifact: 't:artifact',
  enchantment: 't:enchantment',
  land: 't:land',
  planeswalker: 't:planeswalker',
  permanent: '',
  token: 't:token',
};
const ADDITIONAL_SAC = /\bas an additional cost to cast this spell, sacrifice (?:an?|one) ([a-z ]+?)\./i;

/**
 * "As an additional cost to cast this spell, sacrifice a creature" (rebuild
 * plan §6 step 4), as the query for what qualifies, '' for any permanent, or
 * null when the card has no such line or names something this cannot find
 * ("a Goblin", "two creatures", "a creature or discard a card").
 */
export function printedAdditionalSacrifice(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = ADDITIONAL_SAC.exec(text.replace(/\([^)]*\)/g, ''));
  if (!m) return null;
  const words = m[1]!.toLowerCase().split(/ or an? | or /);
  const parts: string[] = [];
  for (const w of words) {
    const q = SAC_WORDS[w.replace(/^nontoken /, '').trim()];
    if (q === undefined) return null;
    if (q === '') return '';
    parts.push(w.startsWith('nontoken ') ? `${q} -t:token` : q);
  }
  return parts.join(' or ');
}

/** The printed cast options as a phrase for the Model tab, or null. */
export function describeCastWays(options: readonly CastOption[]): string | null {
  if (options.length === 0) return null;
  return options.map(describeCastOption).join('. ');
}

/**
 * Spend-only criteria that match no spell: abilities-only mana (Pit Automaton),
 * or a restriction this reader cannot say (spells from your graveyard, the
 * chosen type). Never compiled into a filter, and a spendQ with no filter
 * pays for nothing, which is the floor side of §11.4.
 */
export const SPEND_NOTHING = 'spend:nothing';
/** "Spend this mana only to cast your commander" (Jeweled Lotus). Filled by buildFilters. */
export const SPEND_COMMANDER = 'spend:commander';

/** Words before "spell" that name a card type, a supertype or a color; anything else single is a subtype. */
const SPEND_WORDS: Readonly<Record<string, string>> = {
  instant: 't:instant',
  sorcery: 't:sorcery',
  creature: 't:creature',
  artifact: 't:artifact',
  enchantment: 't:enchantment',
  planeswalker: 't:planeswalker',
  battle: 't:battle',
  legendary: 't:legendary',
  noncreature: '-t:creature',
  nonartifact: '-t:artifact',
  colorless: 'c:c',
  multicolored: 'c:m',
};
/** Words that make a restriction something this reader cannot say. */
const SPEND_UNKNOWN = /\b(chosen|kicked|monocolored|face-down|foretell|flashback|commander|graveyard|exile|own|watermark|colors?|that|with|without|from|of)\b|\{/;

/**
 * A database mana reading flagged restricted, as the spells it may pay for.
 * The DB keeps only the flag, so this reads the card's own words: "Spend this
 * mana only to cast instant or sorcery spells" is `(t:instant or t:sorcery)`,
 * "... Dragon spells" is `(t:dragon)`, "... creature spells with mana value 4
 * or greater" adds `mv>=4`. Ability clauses ("or activate abilities of
 * artifacts") are dropped, since restricted mana never pays for abilities
 * here, and an alternative it cannot read is dropped with them: each one
 * dropped is spells the mana would pay for and does not, never the reverse.
 * Several "spend only" clauses on one card are joined with `or`.
 */
export function restrictionQuery(text: string | null | undefined): string {
  const parts: string[] = [];
  for (const m of (text ?? '').matchAll(/spend this mana only ([^.]*)/gi)) {
    const q = spendClause(m[1]!.toLowerCase());
    if (q === SPEND_COMMANDER) return SPEND_COMMANDER;
    if (q && !parts.includes(q)) parts.push(q);
  }
  if (parts.length === 0) return SPEND_NOTHING;
  return parts.length === 1 ? parts[0]! : parts.map((p) => `(${p})`).join(' or ');
}

function spendClause(clause: string): string | null {
  if (/\bcast your commander\b/.test(clause)) return SPEND_COMMANDER;
  const m = /\bcast (?:an? )?(.*?)\bspells?\b(.*)$/.exec(clause);
  if (!m) return null;
  const list = m[1]!.trim();
  const rest = m[2]!.trim();
  // What follows the first "spell": nothing, another alternative (dropped), or
  // a mana value floor. Anything else qualifies the spell in a way that is
  // not a search term ("from your graveyard", "of the chosen type").
  let mv = '';
  const mvm = /^with mana value (\d+) or greater\b/.exec(rest);
  if (mvm) mv = `mv>=${mvm[1]}`;
  else if (rest && !/^(or|and|and\/or)\b/.test(rest)) return null;
  const items = list ? list.split(/\s*,\s*(?:and\/or |and |or )?|\s+(?:and\/or|or|and)\s+/).filter(Boolean) : [];
  const terms: string[] = [];
  for (const item of items) {
    if (SPEND_UNKNOWN.test(item)) continue;
    const words = item.replace(/^(an?|the) /, '').split(/\s+/);
    if (!words.every((w) => /^[a-z]+$/.test(w))) continue;
    terms.push(words.map((w) => SPEND_WORDS[w] ?? `t:${w}`).join(' '));
  }
  if (items.length > 0 && terms.length === 0) return null;
  const any = terms.length === 0 ? '' : terms.length === 1 ? terms[0]! : `(${terms.join(' or ')})`;
  const q = [any, mv].filter(Boolean).join(' ');
  return q || null;
}

/** The front face's card types, as T_ bits. */
function typeBits(face: string): number {
  let bits = 0;
  if (/\bCreature\b/i.test(face)) bits |= T_CREATURE;
  if (/\bLand\b/i.test(face)) bits |= T_LAND;
  if (/\bArtifact\b/i.test(face)) bits |= T_ARTIFACT;
  if (/\bEnchantment\b/i.test(face)) bits |= T_ENCHANTMENT;
  return bits;
}

/**
 * Keywords printed on the card as keywords, not ones it hands out. A keyword
 * line is a comma list of short words ("Flying, haste"); "creatures you control
 * gain haste" is a sentence and does not count.
 */
export function printedKeywords(text: string | null | undefined): number {
  if (!text) return 0;
  let bits = 0;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\([^)]*\)/g, '').trim().toLowerCase();
    if (!line) continue;
    const parts = line.split(/,\s*/);
    if (!parts.every((p) => p.split(/\s+/).length <= 3)) continue;
    if (parts.includes('haste')) bits |= KW_HASTE;
    if (parts.includes('vigilance')) bits |= KW_VIGILANCE;
    if (parts.includes('double strike')) bits |= KW_DOUBLE;
    if (parts.includes('defender')) bits |= KW_DEFENDER;
    if (parts.includes('lifelink')) bits |= KW_LIFELINK;
    if (parts.includes('infect')) bits |= KW_INFECT;
  }
  return bits;
}

/** A printed "Toxic N" keyword line, or 0. Read the way the keywords above are. */
export function printedToxic(text: string | null | undefined): number {
  if (!text) return 0;
  const m = /^(?:[a-z ,]*,\s*)?toxic (\d+)\b/im.exec(text.replace(/\([^)]*\)/g, ''));
  return m ? Math.min(MAX_TOXIC, Number(m[1])) : 0;
}
/** Bigger than any printed toxic number. */
const MAX_TOXIC = 10;

/** The words after "Affinity for" this reader can count, as queries. Anything else is unread. */
const AFFINITY_FOR: Readonly<Record<string, string>> = {
  artifacts: 't:artifact',
  equipment: 't:equipment',
  enchantments: 't:enchantment',
  creatures: 't:creature',
  plains: 't:plains',
  islands: 't:island',
  swamps: 't:swamp',
  mountains: 't:mountain',
  forests: 't:forest',
  tokens: 't:token',
  historic: 't:legendary or t:artifact or t:saga',
  planeswalkers: 't:planeswalker',
  'artifact creatures': 't:artifact t:creature',
};

/**
 * A printed "Affinity for <these>" line (rebuild plan §6 step 8), as the query
 * counting the permanents it costs {1} less for each of, or null.
 */
export function printedAffinity(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /^affinity for ([a-z ]+?)\s*$/im.exec(text.replace(/\([^)]*\)/g, ''));
  return m ? (AFFINITY_FOR[m[1]!.trim().toLowerCase()] ?? null) : null;
}

/**
 * A printed tax or lock that lands on you too (rebuild plan §6 step 1
 * leftovers): the sentence, or null. Symmetric means the sentence does not
 * name opponents. "Noncreature spells cost {1} more to cast" (Thalia, Sphere,
 * Thorn), "each player can't cast more than one spell each turn" (Rule of
 * Law, Eidolon), "don't untap during their controllers' untap steps" (Winter
 * Orb, Static Orb), "players skip their untap steps" (Stasis), "each player
 * can't draw more than one card each turn" (Spirit of the Labyrinth). The
 * simulator does not apply any of it to the deck's own game; this is the flag.
 */
export function printedSymmetricTax(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const raw of text.replace(/\([^)]*\)/g, '').split(/\n|(?<=\.)\s+/)) {
    const line = raw.trim();
    // "Those creatures don't untap" is a targeted effect, not a lock.
    if (!line || /\bopponent/i.test(line) || /^(?:they|those|that|it|the exiled)\b/i.test(line)) continue;
    if (SYMMETRIC_TAX.some((re) => re.test(line))) return line.replace(/\.$/, '');
  }
  return null;
}
const SYMMETRIC_TAX: readonly RegExp[] = [
  /^(?:[a-z-]+ )*spells cost \{\d\} more to cast/i,
  /^(?:each|every) player can't (?:cast|draw|activate|play)/i,
  /^players can't (?:cast|draw|activate|play|untap)/i,
  /don't untap during their controllers' untap steps/i,
  /players skip their untap steps/i,
  /players can't untap more than/i,
];

/**
 * A printed counterspell (rebuild plan E4), off the card's first sentence:
 * "Counter target spell" is 1, "counter target creature spell" 2, "counter
 * target noncreature spell" (and instant, sorcery, artifact, enchantment,
 * planeswalker) 3. Anything that leads with a choice ("Choose one"), a
 * condition ("if") or a different sentence (Mana Leak's "unless its
 * controller pays" is kept: the table pays a tax the way it pays Rhystic
 * Study's, so that one is read as "unless they pay" too) stays 0. Abilities,
 * "target spell that targets" and "with mana value" clauses are 0: the
 * table's spells carry no such facts.
 */
export function printedCounter(text: string | null | undefined): 0 | 1 | 2 | 3 {
  if (!text) return 0;
  const clean = text.replace(/\([^)]*\)/g, '');
  const first = clean.split(/\n|(?<=\.)\s+/)[0]?.trim() ?? '';
  const m = /^counter target ((?:[a-z]+ )*)spell\b([^.]*)/i.exec(first);
  if (!m) return 0;
  const words = m[1]!.trim().toLowerCase();
  const rest = m[2]!.toLowerCase();
  // "that targets", "with mana value 4 or less", "if": facts about the spell
  // the table model does not have, so the card cannot be sure of a target.
  if (/\bthat\b|\bwith\b|\bif\b/.test(rest) || /\bthat\b|\bwith\b/.test(words)) return 0;
  // "unless its controller pays {N}" is read as the counter it is; how often
  // the table pays is the same knob as every other tax.
  if (words === '') return 1;
  if (words === 'creature') return 2;
  if (/^(?:noncreature|instant|sorcery|artifact|enchantment|planeswalker|instant or sorcery|artifact or enchantment|noncreature, nonland)$/.test(words)) return 3;
  return 0;
}

/**
 * Printed creature removal (rebuild plan E4), off the first sentence of an
 * instant or sorcery: "destroy target creature", "exile target creature",
 * "destroy target permanent", "exile target nonland permanent", "destroy
 * target artifact, creature or enchantment", "target creature gets -N/-N",
 * "destroy target creature or planeswalker". Anything conditional ("if it has
 * mana value 2 or less", "with power 4 or greater", "an opponent controls" is
 * fine) stays false, as does a wrath ("all creatures"), a bounce, and burn.
 */
export function printedRemoval(text: string | null | undefined): boolean {
  if (!text) return false;
  const clean = text.replace(/\([^)]*\)/g, '');
  const first = clean.split(/\n|(?<=\.)\s+/)[0]?.trim() ?? '';
  // The target list runs to the end of the sentence, or to a clause that
  // qualifies it (with mana value, if, that, unless), which makes it a
  // conditional and so unread.
  const m = /^(?:destroy|exile) target ([a-z][a-z, -]*?)(?: an opponent controls| you don't control)?(?:\.|$| (with|if|that|unless)\b)/i.exec(first);
  if (m) {
    if (m[2]) return false;
    const types = m[1]!.toLowerCase().split(/, (?:or )?| or /);
    // Any list naming creatures or permanents, with one adjective allowed
    // (nonblack, nontoken, attacking, nonland); "target artifact or
    // enchantment" is not creature removal, and neither is a noncreature
    // permanent.
    return types.some((t) => /^(?!noncreature )(?:[a-z-]+ )?(?:creature|permanent)$/.test(t.trim()));
  }
  const shrink = /^target creature(?: an opponent controls)? gets -(\d+)\/-(\d+) until end of turn\.?$/i.exec(first);
  if (shrink) return Number(shrink[2]) >= 3;
  return false;
}

/**
 * A mana source whose color is chosen as it enters, or is a card's colors
 * (Chrome Mox's imprint): the database says every color, and the deck says
 * which it would be. See buildSimDeck.
 */
export function printedChosenColor(text: string | null | undefined): boolean {
  return !!text && /\b(?:choose a color|of the chosen color|the exiled card's colors?)\b/i.test(text.replace(/\([^)]*\)/g, ''));
}

/** Words after "for each" that name a type the criteria can count; anything else single is a subtype. */
const PER_WORDS: Readonly<Record<string, string>> = {
  creature: 't:creature',
  artifact: 't:artifact',
  enchantment: 't:enchantment',
  land: 't:land',
  permanent: '',
  'basic land': 't:basic',
  'untapped creature': 't:creature',
  'artifact creature': 't:artifact t:creature',
  'nontoken creature': 't:creature -t:token',
  'legendary creature': 't:legendary t:creature',
  // Plurals the trailing-s rule gets wrong.
  elve: 't:elf',
  wolve: 't:wolf',
  dwarve: 't:dwarf',
  allie: 't:ally',
  faerie: 't:faerie',
  zombie: 't:zombie',
};

/**
 * The amount of a mana ability the database floored at one, read off the card
 * when its words say what to count (rebuild plan §6 step 1 leftovers): "Add
 * {G} for each Elf you control" is your permanents matching t:elf, which is
 * zero with no Elves out, where the floor said one. "For each charge counter
 * on it" is the counters on it. Null when the words say something this cannot
 * count (Bloom Tender's colors, an opponent's board), which keeps the floor.
 */
export function printedManaAmount(text: string | null | undefined): BehaviorAmount | null {
  if (!text) return null;
  const clean = text.replace(/\([^)]*\)/g, '');
  // Only when the "Add" line is the card's one mana ability, or the database
  // already said it could not count it: a Nykthos has a plain {C} too, and
  // reading its devotion line onto that would be the wrong number both ways.
  const addLines = clean.split('\n').filter((l) => /\badd\b/i.test(l));
  if (addLines.length !== 1) return null;
  const line = addLines[0]!;
  if (/\bopponent|each player\b/i.test(line)) return null;
  if (/for each (?:charge |\+1\/\+1 )?counter on (?:it|this)/i.test(line)) return { kind: 'counters' };
  if (/for each card in your hand/i.test(line)) return { kind: 'hand' };
  // "for each Elf you control", "for each Elf on the battlefield" (yours is the
  // floor of everyone's), "where X is the number of creatures you control".
  const m = /(?:for each|equal to the number of|where x is the number of) ([a-z+\/ -]+?)s? (?:you control|on the battlefield|that entered)/i.exec(line);
  if (!m) return null;
  const words = m[1]!.trim().toLowerCase();
  const known = PER_WORDS[words];
  if (known !== undefined) return known ? { kind: 'matching', q: known } : { kind: 'matching' };
  // One word, a subtype: Elf, Zombie, Snake, Forest.
  return /^[a-z]+$/.test(words) ? { kind: 'matching', q: `t:${words}` } : null;
}

/**
 * The printed combat keywords this model acts on, for the Model tab: what a
 * card does in a fight that the type line does not say. Null when nothing.
 */
export function describeCombatKeywords(kw: number, toxic: number): string | null {
  const words: string[] = [];
  if (kw & KW_LIFELINK) words.push('lifelink: its combat damage gains you life');
  if (kw & KW_INFECT) words.push('infect: its combat damage is poison instead');
  if (toxic > 0) words.push(`toxic ${toxic}: ${toxic} poison counter${toxic === 1 ? '' : 's'} alongside its combat damage`);
  if (kw & KW_DOUBLE) words.push('double strike: its power counts twice');
  if (words.length === 0) return null;
  const line = words.join('; ');
  return line[0]!.toUpperCase() + line.slice(1);
}

/** "As long as your devotion to black is less than five, this isn't a creature." */
const GOD_CLAUSE =
  /\bas long as your devotion to ([a-z ]+?) is less than ([a-z]+|\d+)\b[^.\n]*isn't a creature/i;
const GOD_NUMBERS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const GOD_COLORS: Readonly<Record<string, number>> = { white: 1, blue: 2, black: 4, red: 8, green: 16 };

/**
 * The devotion condition of a Theros god, or null. Erebos attacked for five
 * on an empty board; below the threshold the card is not a creature at all,
 * and the simulator tracks devotion already (v0.177), so this is a reading,
 * not a guess.
 */
export function godClause(text: string | null | undefined): { want: number; n: number } | null {
  const m = GOD_CLAUSE.exec(text ?? '');
  if (!m) return null;
  let want = 0;
  for (const [name, bit] of Object.entries(GOD_COLORS)) if (m[1]!.includes(name)) want |= bit;
  const n = GOD_NUMBERS[m[2]!.toLowerCase()] ?? Number(m[2]);
  return want && Number.isFinite(n) ? { want, n } : null;
}

/**
 * A printed "Dredge N" keyword line, or 0. Read like the keywords above: the
 * card database has no field for it, and it is a keyword, not a reading.
 */
export function printedDredge(text: string | null | undefined): number {
  if (!text) return 0;
  const m = /^dredge (\d+)\b/im.exec(text.replace(/\([^)]*\)/g, ''));
  return m ? Math.min(MAX_DREDGE, Number(m[1])) : 0;
}

/** "for each <these> you control" on an attachment's bonus, as the query that counts them. Anything else is unread. */
const ATTACH_PER: Readonly<Record<string, string>> = {
  artifact: 't:artifact',
  enchantment: 't:enchantment',
  'artifact and/or enchantment': 't:artifact or t:enchantment',
  'artifact and enchantment': 't:artifact or t:enchantment',
  // Last of the three, so the sentence (ATTACH_PER_WORDS) says this one.
  'artifact or enchantment': 't:artifact or t:enchantment',
  creature: 't:creature',
  land: 't:land',
  plains: 't:plains',
  island: 't:island',
  swamp: 't:swamp',
  mountain: 't:mountain',
  forest: 't:forest',
  'basic land': 't:basic',
};
/** Bigger than any real bonus; a reading past it is a misparse. */
const MAX_ATTACH_BONUS = 20;

/**
 * An Equipment's or an Aura's printed bonus (rebuild plan §6 step 2), or null
 * for a card that is neither, one this reader will not touch, or one whose
 * bonus is nothing the model can act on.
 *
 * Read: sentences that *start* "Equipped creature gets +N/+M" or "Enchanted
 * creature has ...", a flat bonus or "+N/+M for each <artifact | enchantment |
 * creature | land | basic type> you control", and haste, vigilance and double
 * strike among the keywords. Not read, so the card plays as its type line
 * alone: a creature on the front face (reconfigure, bestow), living weapon
 * (the shipped defaults play those as the token they make), an Aura that is
 * not plainly "Enchant creature", a bonus behind "as long as", a "for each"
 * this table cannot count, and a bonus that costs toughness (Skullclamp's
 * +1/-1 kills the creature it is for).
 */
export function printedAttach(typeLine: string, text: string | null | undefined): SimAttach | null {
  const front = typeLine.split('//')[0] ?? '';
  if (/\bCreature\b/i.test(front)) return null;
  const equipment = /\bEquipment\b/.test(front);
  if (!equipment && !/\bAura\b/.test(front)) return null;
  if (!text) return null;
  const plain = text.replace(/\([^)]*\)/g, '');
  if (/\b(living weapon|reconfigure)\b/i.test(plain)) return null;
  if (!equipment && !/^enchant creature( you control)?\s*$/im.test(plain)) return null;
  const who = equipment ? 'equipped' : 'enchanted';
  let power = 0;
  let toughness = 0;
  let per: BehaviorAmount | null = null;
  let kw = 0;
  for (const raw of plain.split(/(?<=\.)\s+|\n/)) {
    const sentence = raw.trim().toLowerCase();
    if (!sentence.startsWith(`${who} creature `)) continue;
    if (/\b(as long as|if|unless|only|instead)\b/.test(sentence)) continue;
    if (sentence.includes('haste')) kw |= KW_HASTE;
    if (sentence.includes('vigilance')) kw |= KW_VIGILANCE;
    if (sentence.includes('double strike')) kw |= KW_DOUBLE;
    if (sentence.includes('lifelink')) kw |= KW_LIFELINK;
    if (sentence.includes('infect')) kw |= KW_INFECT;
    const m = /\bgets ([+-]\d+)\/([+-]\d+)(.*)$/.exec(sentence);
    if (!m) continue;
    const p = Number(m[1]);
    const t = Number(m[2]);
    if (!Number.isFinite(p) || !Number.isFinite(t) || t < 0 || p < 0 || p > MAX_ATTACH_BONUS || t > MAX_ATTACH_BONUS) continue;
    // "+1/+1 for each artifact you control": the thing counted has to be one
    // the table can count, or the whole bonus is left unread. " and " with the
    // spaces, so "and/or" stays inside the phrase.
    const rest = m[3] ?? '';
    const each = /^ for each (.+?)(?: you control)?(?:[,.]| and | that | with |$)/.exec(rest);
    const perQ = each ? ATTACH_PER[each[1]!.trim()] : undefined;
    if ((rest.startsWith(' for each') || /\bwhere\b/.test(rest)) && !perQ) continue;
    // One bonus per card: the first readable one wins, which is the printed one on every card we have looked at.
    if (power > 0 || toughness > 0) continue;
    power = p;
    toughness = t;
    per = perQ ? { kind: 'matching', q: perQ } : { kind: 'fixed', n: 1 };
  }
  if (!per && kw === 0) return null;
  return { equipment, power, toughness, per: per ?? { kind: 'fixed', n: 1 }, kw };
}

/** "+2/+2 and double strike on your best attacker", for the Model tab. */
export function describeAttach(a: SimAttach): string {
  const parts: string[] = [];
  if (a.power > 0 || a.toughness > 0) {
    const bonus = `+${a.power}/+${a.toughness}`;
    parts.push(a.per.kind === 'matching' ? `${bonus} per ${ATTACH_PER_WORDS[a.per.q ?? ''] ?? 'permanent matching'} you control` : bonus);
  }
  const words: string[] = [];
  if (a.kw & KW_HASTE) words.push('haste');
  if (a.kw & KW_VIGILANCE) words.push('vigilance');
  if (a.kw & KW_DOUBLE) words.push('double strike');
  if (a.kw & KW_LIFELINK) words.push('lifelink');
  if (a.kw & KW_INFECT) words.push('infect');
  if (words.length > 0) parts.push(words.join(', '));
  return `${parts.join(' and ')} on your best attacker`;
}
const ATTACH_PER_WORDS: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(ATTACH_PER).map(([w, q]) => [q, w]));

/**
 * The parts of an authored behavior that change what the card *is* rather than
 * what it does (rebuild plan F4, F5): a mana ability written by hand, and the
 * other ways it can be cast. Read once here so the sequencer only meets fields.
 */
function applyAuthoredObject(card: SimCard, b: CompiledBehavior): void {
  // "This card has haste" is what the card is, the same as a printed keyword,
  // so summoning sickness reads it on arrival like one.
  for (const rule of b.statics) for (const step of rule.steps) if (step.op === 'keyword' && step.own) card.keywords |= keywordBits(step.kw);
  const tap = b.tap;
  if (tap && card.permanent) {
    // An authored mana ability replaces the one the database read, the same
    // way every other rule replaces its reading. A land stays a land drop.
    card.role = card.land ? 'land' : card.creature ? 'dork' : 'rock';
    card.mask = colorMask(manaStepColors(tap));
    card.generic = false;
    card.life = 0;
    card.entry = 0;
    card.bounce = false;
    // A condition makes even a fixed amount one that is read every turn.
    const fixed = tap.x.kind === 'fixed' && !tap.x.op && !b.tapCond;
    card.adds = fixed ? (tap.x.n ?? 0) : 0;
    card.manaAmount = fixed ? null : tap.x;
    card.manaCond = b.tapCond;
    card.oneColor = !!tap.oneColor;
    card.spendQ = tap.q || null;
    // card.tapped stays: an authored mana ability says what the card taps for,
    // not when it untaps — zeroing it dropped the database's enters-tapped
    // reading, so a hand-ruled Coldsteel Heart tapped a turn early.
  }
  if (b.dredge > 0) card.dredge = b.dredge;
  // An authored way to cast replaces the printed one of the same slot, the way
  // every other rule replaces its reading; the other slots keep their print.
  for (const o of b.options) clearCastSlot(card, CAST_SLOT[o.kind]);
  applyCastOptions(card, b.options);
}

/**
 * A token straight out of the card database: an Everywhere is a land that taps
 * for every color, a Moloid a 1/1 Minion, read the way a real card is. Its own
 * rules, if anyone wrote some, come along like any card's.
 */
function tokenFromCard(
  oracleId: string,
  tokenOracles: ReadonlyMap<string, OracleCard> | undefined,
  behaviors: ReadonlyMap<string, CardBehavior> | undefined,
): { card: SimCard; oracle: OracleCard } | null {
  const oracle = tokenOracles?.get(oracleId);
  if (!oracle) return null;
  // A Clue or a Food found by name cracks like the catalog's: the printed
  // ability is what the catalog entry already says, and finding the token in
  // the database should not lose it (rebuild plan §6 step 1 leftovers).
  const behavior = compileBehavior(behaviors?.get(oracleId) ?? TOKEN_ABILITIES[oracle.name.toLowerCase()]);
  const card = simCardOf(oracle, behavior, 0, false);
  if (behavior) applyAuthoredObject(card, behavior);
  // Never cast and never in a hand: a token only exists on the battlefield.
  card.spell = false;
  card.cost = null;
  card.permanent = true;
  card.keeps = false;
  card.token = true;
  card.types |= T_TOKEN;
  return { card, oracle };
}

/** A token kind as a card, and the oracle row its filters are matched against. */
function tokenCard(key: string, spec: TokenOption): { card: SimCard; oracle: OracleCard } {
  const words = [...spec.types].map((t) => ({ C: 'Creature', A: 'Artifact', E: 'Enchantment', L: 'Land' })[t] ?? '');
  const typeLine = `Token ${words.filter(Boolean).join(' ')}${spec.sub ? ` — ${spec.sub}` : ''}`;
  let types = T_TOKEN;
  for (const t of spec.types) types |= TYPE_BIT[t] ?? 0;
  const creature = (types & T_CREATURE) !== 0;
  const oracle = {
    oracleId: `token:${key}`,
    name: spec.name,
    manaCost: null,
    cmc: 0,
    typeLine,
    oracleText: null,
    colors: [...(spec.colors ?? '')],
    colorIdentity: [...(spec.colors ?? '')],
    rarity: 'common',
    imageSmall: null,
    imageNormal: null,
    defaultScryfallId: '',
    power: creature ? String(spec.power ?? 0) : null,
    toughness: creature ? String(spec.toughness ?? 0) : null,
  } as unknown as OracleCard;
  const card: SimCard = {
    oracleId: oracle.oracleId,
    name: spec.name,
    manaCost: '',
    cmc: 0,
    role: 'spell',
    land: false,
    spell: false,
    cost: null,
    mask: 0,
    adds: 0,
    tapped: 'never',
    fetchTargets: [],
    modal: false,
    oneColor: false,
    generic: false,
    life: 0,
    entry: 0,
    bounce: false,
    grantMask: 0,
    copies: 0,
    commander: false,
    permanent: true,
    creature,
    power: creature ? (spec.power ?? 0) : 0,
    instant: false,
    keeps: false,
    image: null,
    effect: null,
    // A Clue cracks for a card and a Food is eaten (rebuild plan E3).
    behavior: compileBehavior(TOKEN_ABILITIES[key]),
    types,
    // Only a custom token carries keywords, as the key's last field.
    keywords: key.startsWith('custom:') ? keywordBits(key.slice(key.lastIndexOf(':') + 1)) : 0,
    god: null,
    toughness: creature ? (spec.toughness ?? 0) : 0,
    token: true,
    manaAmount: null,
    spendQ: null,
    manaCond: null,
    kicker: null,
    gyCast: null,
    suspend: null,
    evoke: null,
    exileCast: null,
    convoke: false,
    delve: false,
    addlSac: null,
    dredge: 0,
    attach: null,
    toxic: 0,
    affinity: null,
    stax: null,
    counter: 0,
    removal: false,
  };
  return { card, oracle };
}

/** Every distinct type a static `addtype` step grants, capped at MAX_TYPE_GRANTS. */
function collectTypeGrants(cards: readonly SimCard[]): string[] {
  const out: string[] = [];
  for (const card of cards) {
    for (const rule of card.behavior?.statics ?? []) {
      for (const step of rule.steps) {
        if (step.op !== 'addtype' || !step.ty) continue;
        const g = `${step.ty}${step.sub ?? ''}`;
        if (!out.includes(g) && out.length < MAX_TYPE_GRANTS) out.push(g);
      }
    }
  }
  return out;
}

/** The type line a grant adds: "Land Forest". */
export function grantTypeWords(grant: string): string {
  const word = ({ C: 'Creature', A: 'Artifact', E: 'Enchantment', L: 'Land' } as Record<string, string>)[grant[0] ?? ''] ?? '';
  const sub = grant[1] ? (BASIC_BY_COLOR[grant[1]] ?? '') : '';
  return `${word}${sub ? ` ${sub}` : ''}`;
}

/** Re-point `keeps` at the user's keep query, when there is one that parses to something. */
function applyKeepQuery(cards: SimCard[], oracles: readonly OracleCard[], q: string | undefined, tags: OracleTagResolver): void {
  if (!q?.trim()) return;
  const compiled = compileCardQuery(q, tags);
  if (compiled.isEmpty) return;
  for (let i = 0; i < cards.length; i++) cards[i]!.keeps = compiled.matches(toSearchableEntry(oracles[i]!));
}

/**
 * Turn every criteria string the deck's behaviors mention into a per-card
 * bitmask, using the same query engine as the search bar. `t:basic` means in
 * here exactly what it means up there, which is the only reason offering a
 * query string at all is reasonable rather than cruel.
 *
 * Two terms cannot match and the editor says so: `set:` and `is:foil` are about
 * a printing, and a simulated deck is a list of cards rather than a list of
 * copies. A card that matches nothing is not an error — it is a deck where that
 * step finds nothing, which is what the trace will show.
 */
function buildFilters(
  cards: readonly SimCard[],
  oracles: readonly OracleCard[],
  typeGrants: readonly string[],
  goals: readonly SimGoal[],
  tags: OracleTagResolver,
): SimFilter[] {
  const queries = new Set<string>();
  for (const card of cards) collectBehaviorQueries(card.behavior, queries);
  // The goals' criteria (rebuild plan E1) go through the same compile.
  collectGoalQueries(goals, queries);
  // An attachment's "+1/+1 for each artifact you control" counts through the same filters, and so does affinity.
  for (const card of cards) if (card.attach?.per.q) queries.add(card.attach.per.q);
  for (const card of cards) if (card.affinity) queries.add(card.affinity);
  // And a printed additional cost's "sacrifice a creature" (rebuild plan §6 step 4).
  for (const card of cards) if (card.addlSac) queries.add(card.addlSac);
  // And a mana amount read off the card ("for each Elf you control").
  for (const card of cards) if (card.manaAmount?.q) queries.add(card.manaAmount.q);
  let commanderOnly = false;
  for (const card of cards) {
    if (card.spendQ === SPEND_COMMANDER) commanderOnly = true;
    else if (card.spendQ && card.spendQ !== SPEND_NOTHING) queries.add(card.spendQ);
  }
  const n = cards.length;
  const variants = 1 << typeGrants.length;
  const filters: SimFilter[] = [];
  // Not a search term: "your commander" is a fact about this deck, not a card.
  if (commanderOnly) {
    const match = new Uint8Array(variants * n);
    for (let v = 0; v < variants; v++) for (let i = 0; i < n; i++) if (cards[i]!.commander) match[v * n + i] = 1;
    filters.push({ q: SPEND_COMMANDER, match, varies: false });
  }
  if (queries.size === 0) return filters;
  // One searchable entry per card per combination of added types. Variant 0
  // is the card as printed, which is every card off the battlefield and every
  // card in a deck with no `addtype` rule, so that deck pays for one row.
  const entries = Array.from({ length: variants }, (_v, v) =>
    oracles.map((o) => {
      if (v === 0) return toSearchableEntry(o);
      const added = typeGrants.filter((_g, g) => v & (1 << g)).map(grantTypeWords);
      return toSearchableEntry({ ...o, typeLine: `${o.typeLine} ${added.join(' ')}` });
    }),
  );

  /** One row of the bitmask per variant, for one fully-resolved query string. */
  const fill = (match: Uint8Array, x: number, resolved: string) => {
    const compiled = compileCardQuery(resolved, tags);
    for (let v = 0; v < variants; v++) {
      const base = (x * variants + v) * n;
      const rows = entries[v]!;
      // An empty query is every card, which is also what an absent one means, so
      // the two agree rather than one of them quietly matching nothing.
      for (let i = 0; i < rows.length; i++) {
        if (compiled.isEmpty || compiled.matches(rows[i]!)) match[base + i] = 1;
      }
    }
  };

  for (const q of queries) {
    if (!queryHasX(q)) {
      const match = new Uint8Array(variants * n);
      fill(match, 0, q);
      filters.push({ q, match, varies: false });
      continue;
    }
    // `mv<=[X]` has no single answer, so it gets twenty-one of them. The
    // placeholder is filled by an amount and amounts are clamped to
    // MAX_BEHAVIOR_AMOUNT, so the range is closed and small enough to just
    // enumerate — which is what keeps the parser out of the game loop.
    const match = new Uint8Array(X_VARIANTS * variants * n);
    for (let x = 0; x < X_VARIANTS; x++) fill(match, x, substituteQueryX(q, x));
    filters.push({ q, match, varies: true });
  }
  return filters;
}
