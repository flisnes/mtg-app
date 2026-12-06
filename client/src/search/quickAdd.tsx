import type { ReactNode } from 'react';
import type { DeckBoard, DeckFormat, OracleCard, Priced, Printing } from '@mtg/shared';
import { addDeckCard, addToCollection, addToWishlist, newId } from '../db/dataAccess.js';
import { isBasicLand } from '../deck/legality.js';
import { addBoards } from '../deck/boards.js';
import { containerMetaFor } from '../deck/containers.js';
import type { AddTarget } from '../components/cardSheet/types.js';
import { Icon } from '../components/icons.js';
import { useToast } from '../components/Toast.js';
import { useUndoToast } from '../components/useUndoToast.js';

// The add buttons on a search result row, and what `+` does with the result
// under the pointer. Both follow the search target: a deck adds to its boards,
// a list page to that list, anywhere else offers the generic trio.
//
// Which boards a card may go on is not decided here: addBoards (deck/boards.ts)
// answers that for this row and for the card sheet alike, so a token gets a
// tokens button and a vanilla 2/2 gets no +Cmdr from either.

/** A deck row's buttons, by zone: what is written on one, and what it says on hover. */
const DECK_BUTTON: Record<DeckBoard, { text: string; title: string }> = {
  main: { text: '+Main', title: 'Add to mainboard' },
  side: { text: '+SB', title: 'Add to sideboard' },
  maybe: { text: '+Maybe', title: 'Add to considering' },
  commander: { text: '+Cmdr', title: 'Add as commander' },
  companion: { text: '+Comp', title: 'Set as companion' },
  token: { text: '+Token', title: 'Add to tokens' },
};

/** What the toast adds after the card's name, for the zones worth naming. */
const BOARD_SUFFIX: Partial<Record<DeckBoard, string>> = {
  side: ' (sideboard)',
  commander: ' (commander)',
  maybe: ' (considering)',
  token: ' (tokens)',
};

/** The three lists a result row quick-adds to, in button order. Each name is
 *  also its icon. Row buttons stay +icon: a list row has no room for words, and
 *  the card sheet carries the labelled ones. */
type QuickList = 'collection' | 'wishlist' | 'tradelist';
const QUICK_LISTS: QuickList[] = ['collection', 'wishlist', 'tradelist'];

/** The printing a result is showing: the user's preference or a `set:` pin,
 *  else the card DB's representative. Quick-adds use it, NM / nonfoil / en;
 *  the sheet is for detail. */
export const shownId = (card: OracleCard, printing?: Printing) => printing?.scryfallId ?? card.defaultScryfallId;

export function useQuickAdd(
  target: AddTarget,
  /** The deck being searched from, once it has loaded: its format, and who is
   *  in its command zone (Commander swaps the sideboard for that zone, and
   *  only offers it to a card that may sit there). */
  deck: { format: DeckFormat; commanders: readonly OracleCard[] } | null | undefined,
): {
  quickAdd: (card: Priced<OracleCard>, printing?: Priced<Printing>) => void;
  actionsFor: (card: Priced<OracleCard>, printing?: Priced<Printing>) => ReactNode;
  targetHint: string | null;
} {
  const toast = useToast();
  const undoToast = useUndoToast();
  // Wording for the container being searched from (a deck, binder or box).
  const containerMeta = containerMetaFor(target);

  async function quickList(list: QuickList, card: OracleCard, printing?: Printing) {
    const eventId = newId();
    if (list === 'wishlist') await addToWishlist({ oracleId: card.oracleId, scryfallId: null, eventId });
    else
      await addToCollection({
        oracleId: card.oracleId,
        scryfallId: shownId(card, printing),
        condition: 'NM',
        finish: 'nonfoil',
        lang: 'en',
        ...(list === 'tradelist' ? { quantityForTrade: 1 } : {}),
        eventId,
      });
    undoToast(`${card.name} added to ${list}`, eventId);
  }
  const quickListButton = (list: QuickList, card: OracleCard, printing?: Printing) => (
    <button key={list} title={`Add to ${list}`} aria-label={`Add to ${list}`} onClick={() => quickList(list, card, printing)}>
      +<Icon name={list} size={16} />
    </button>
  );

  async function quickDeck(card: OracleCard, deckId: string, board: DeckBoard, noun = 'deck', printing?: Printing) {
    // A basic land in a deck defaults to "any printing": whatever's on top of
    // the lands box. Binders and boxes hold real cardboard, so they don't.
    const anyBasic = containerMeta.kind === 'deck' && isBasicLand(card);
    // The printing the result is showing, like the collection quick-adds: tap +
    // on an edition tile and that edition is what lands in the container.
    await addDeckCard({ deckId, oracleId: card.oracleId, board, anyBasic, scryfallId: shownId(card, printing) });
    if (board === 'companion') {
      toast(`${card.name} is the companion`);
      return;
    }
    toast(`Added ${card.name}${BOARD_SUFFIX[board] ?? ''} to ${noun}${anyBasic ? ' (any printing)' : ''}`);
  }

  /** The zones a result may be added to from this container, the default first. */
  const boardsFor = (card: OracleCard): DeckBoard[] =>
    addBoards({ card, containerKind: containerMeta.kind, format: deck?.format, commandZone: deck?.commanders ?? [] });

  /** What `+` does: whatever the first button in actionsFor would have done. */
  function quickAdd(card: Priced<OracleCard>, printing?: Priced<Printing>): void {
    switch (target.kind) {
      case 'deck':
        void quickDeck(
          card,
          target.deckId,
          boardsFor(card)[0] ?? 'main',
          containerMeta.kind === 'deck' ? 'deck' : containerMeta.noun,
          printing,
        );
        return;
      case 'wishlist':
      case 'tradelist':
        void quickList(target.kind, card, printing);
        return;
      default:
        void quickList('collection', card, printing);
    }
  }

  function actionsFor(card: Priced<OracleCard>, printing?: Priced<Printing>): ReactNode {
    switch (target.kind) {
      case 'deck': {
        // Storage is one pile: a single quick-add, no board buttons.
        if (containerMeta.kind !== 'deck') {
          return (
            <button
              title={`Add to ${containerMeta.noun}`}
              onClick={() => quickDeck(card, target.deckId, 'main', containerMeta.noun, printing)}
            >
              +<Icon name={containerMeta.icon} size={16} />
            </button>
          );
        }
        return (
          <>
            {boardsFor(card).map((board) => (
              <button
                key={board}
                title={
                  board === 'commander' && deck?.commanders.length === 1 ? 'Add as second commander' : DECK_BUTTON[board].title
                }
                onClick={() => quickDeck(card, target.deckId, board, 'deck', printing)}
              >
                {DECK_BUTTON[board].text}
              </button>
            ))}
          </>
        );
      }
      case 'collection':
      case 'wishlist':
      case 'tradelist':
        return quickListButton(target.kind, card, printing);
      default:
        return <>{QUICK_LISTS.map((list) => quickListButton(list, card, printing))}</>;
    }
  }

  const targetHint = {
    deck:
      containerMeta.kind === 'deck'
        ? 'Adding a result puts it in this deck (main or sideboard).'
        : `Adding a result files it in this ${containerMeta.noun}.`,
    collection: 'Adding a result puts it in your collection.',
    wishlist: 'Adding a result puts it on your wishlist.',
    tradelist: 'Adding a result puts it in your collection, marked for trade.',
    default: null,
  }[target.kind];

  return { quickAdd, actionsFor, targetHint };
}
