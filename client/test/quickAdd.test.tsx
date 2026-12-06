import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DeckFormat, OracleCard, Priced } from '@mtg/shared';
import { useQuickAdd } from '../src/search/quickAdd.js';
import { modeFlags } from '../src/components/cardSheet/modeFlags.js';
import type { AddTarget } from '../src/components/cardSheet/types.js';

// A search row's quick-add buttons and the card sheet's add buttons used to
// answer "where may this card go" separately: the row offered +Cmdr for any
// card and +Main for a token, the sheet did neither. Both now read addBoards;
// these render the row and compare it with what the sheet is told.

const card = (name: string, extra: Partial<OracleCard> = {}): Priced<OracleCard> =>
  ({
    oracleId: name,
    name,
    typeLine: 'Creature — Bear',
    oracleText: '',
    colorIdentity: ['G'],
    cmc: 2,
    legalities: { commander: 'legal' },
    defaultScryfallId: `${name}-default`,
    ...extra,
  }) as unknown as Priced<OracleCard>;

const bear = card('Grizzly Bears');
const legend = card('Legend', { typeLine: 'Legendary Creature — Human' });
const lurrus = card('Lurrus of the Dream-Den', {
  typeLine: 'Legendary Creature — Cat Nightmare',
  oracleText: 'Companion — Each permanent card in your starting deck has mana value 2 or less.\nLifelink',
});
const goblin = card('Goblin', { typeLine: 'Token Creature — Goblin' });

type DeckCtx = { format: DeckFormat; commanders: OracleCard[] };

/** The button texts a result row shows for `c` when searching from `target`. */
function rowButtons(target: AddTarget, deck: DeckCtx | undefined, c: Priced<OracleCard>): string[] {
  function Row() {
    return <>{useQuickAdd(target, deck).actionsFor(c)}</>;
  }
  return [...renderToStaticMarkup(<Row />).matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
}

const BUTTON_OF = { main: '+Main', side: '+SB', maybe: '+Maybe', commander: '+Cmdr', companion: '+Comp', token: '+Token' } as const;

/** The same question asked of the sheet: the zones its add buttons cover. */
function sheetButtons(target: AddTarget & { kind: 'deck' }, deck: DeckCtx | undefined, c: OracleCard): string[] {
  const flags = modeFlags(
    { propsMode: 'add', addFlow: null, editMode: false, hasWishView: false, addTarget: { ...target, format: deck?.format } },
    c,
    deck?.commanders ?? [],
  );
  return flags.addBoards.map((b) => BUTTON_OF[b]);
}

describe('quick-add buttons on a search row', () => {
  const deckTarget: AddTarget & { kind: 'deck' } = { kind: 'deck', deckId: 'd' };
  const edh: DeckCtx = { format: 'commander', commanders: [] };
  const modern: DeckCtx = { format: 'modern', commanders: [] };

  it('offers +Cmdr only to a card that can be the commander', () => {
    expect(rowButtons(deckTarget, edh, bear)).toEqual(['+Main', '+Maybe']);
    expect(rowButtons(deckTarget, edh, legend)).toEqual(['+Main', '+Maybe', '+Cmdr']);
    expect(rowButtons(deckTarget, edh, lurrus)).toEqual(['+Main', '+Maybe', '+Cmdr', '+Comp']);
  });

  it('stops offering +Cmdr once the zone holds someone the card cannot pair with', () => {
    expect(rowButtons(deckTarget, { format: 'commander', commanders: [legend] }, lurrus)).toEqual(['+Main', '+Maybe', '+Comp']);
  });

  it('sends a token to the token zone and nowhere else', () => {
    expect(rowButtons(deckTarget, edh, goblin)).toEqual(['+Token']);
    expect(rowButtons(deckTarget, modern, goblin)).toEqual(['+Token']);
  });

  it('a 60-card deck keeps its sideboard and has no command zone', () => {
    expect(rowButtons(deckTarget, modern, legend)).toEqual(['+Main', '+SB', '+Maybe']);
  });

  it('a binder gets one button whatever the card is', () => {
    const binder: AddTarget = { kind: 'deck', deckId: 'b', containerKind: 'binder' };
    expect(rowButtons(binder, undefined, goblin)).toHaveLength(1);
    expect(rowButtons(binder, undefined, legend)).toHaveLength(1);
  });

  it('shows the same zones as the card sheet, for every kind of card', () => {
    for (const deck of [edh, modern, { format: 'commander', commanders: [legend] } as DeckCtx]) {
      for (const c of [bear, legend, lurrus, goblin]) {
        expect(rowButtons(deckTarget, deck, c)).toEqual(sheetButtons(deckTarget, deck, c));
      }
    }
  });
});
