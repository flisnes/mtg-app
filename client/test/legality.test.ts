import { describe, expect, it } from 'vitest';
import type { DeckBoard, OracleCard } from '@mtg/shared';
import { checkDeckLegality, type LegalityCard } from '../src/deck/legality.js';
import { addBoards, boardForFormat, boardOptions } from '../src/deck/boards.js';

const card = (name: string, extra: Partial<OracleCard> = {}): OracleCard =>
  ({
    oracleId: name,
    name,
    typeLine: 'Creature — Human',
    oracleText: '',
    colorIdentity: ['W'],
    cmc: 1,
    legalities: { commander: 'legal' },
    ...extra,
  }) as unknown as OracleCard;

const lurrus = card('Lurrus of the Dream-Den', {
  typeLine: 'Legendary Creature — Cat Nightmare',
  oracleText: 'Companion — Each permanent card in your starting deck has mana value 2 or less.\nLifelink',
  cmc: 3,
});
const commander = card('Commander', { typeLine: 'Legendary Creature — Human' });
const plains = card('Plains', { typeLine: 'Basic Land — Plains', cmc: 0 });

const slot = (oracle: OracleCard, board: DeckBoard, quantity = 1): LegalityCard => ({
  oracleId: oracle.oracleId,
  quantity,
  board,
  oracle,
});

/** 1 commander + 99 Plains: exactly 100. */
const hundred = (): LegalityCard[] => [slot(commander, 'commander'), slot(plains, 'main', 99)];

describe('companion and considering', () => {
  it('a companion does not count toward the 100', () => {
    const report = checkDeckLegality('commander', [...hundred(), slot(lurrus, 'companion')]);
    expect(report.problems).toEqual([]);
  });

  it('considering counts toward nothing, not even singleton or banned checks', () => {
    const banned = card('Banned Thing', { legalities: { commander: 'banned' } as OracleCard['legalities'] });
    const report = checkDeckLegality('commander', [...hundred(), slot(banned, 'maybe', 3), slot(commander, 'maybe')]);
    expect(report.problems).toEqual([]);
  });

  it('checks the companion restriction against the starting deck', () => {
    const big = card('Big Permanent', { cmc: 3 });
    const rows = [slot(commander, 'commander'), slot(plains, 'main', 98), slot(big, 'main'), slot(lurrus, 'companion')];
    const report = checkDeckLegality('commander', rows);
    expect(report.problems.some((p) => p.includes('companion requirement'))).toBe(true);
  });

  it('refuses a non-companion in the companion zone', () => {
    const report = checkDeckLegality('commander', [...hundred(), slot(plains, 'companion')]);
    expect(report.problems.some((p) => p.includes('no Companion ability'))).toBe(true);
  });

  it('commander decks offer no sideboard, and companion only to companions', () => {
    const zones = (o: OracleCard) => boardOptions({ cards: [o], commanderDeck: true, commandZone: [], from: 'main' });
    expect(zones(plains).map((z) => z.board)).toEqual(['main', 'commander', 'maybe']);
    expect(zones(lurrus).find((z) => z.board === 'companion')?.refusal).toBeUndefined();
    const modern = boardOptions({ cards: [plains], commanderDeck: false, commandZone: [], from: 'main' });
    expect(modern.map((z) => z.board)).toEqual(['main', 'side', 'maybe']);
  });

  it('tidies a commander sideboard into companion and considering', () => {
    expect(boardForFormat('side', lurrus, true, false)).toBe('companion');
    expect(boardForFormat('side', lurrus, true, true)).toBe('maybe');
    expect(boardForFormat('side', plains, true, false)).toBe('maybe');
    expect(boardForFormat('companion', lurrus, false, false)).toBe('side');
    expect(boardForFormat('main', plains, true, false)).toBeUndefined();
  });
});

describe('where an add may put a card', () => {
  const bear = card('Grizzly Bears');
  const goblin = card('Goblin', { typeLine: 'Token Creature — Goblin' });
  const partnerA = card('Partner A', { typeLine: 'Legendary Creature — Human', oracleText: 'Partner' });
  const partnerB = card('Partner B', { typeLine: 'Legendary Creature — Elf', oracleText: 'Partner' });
  const edh = (o: OracleCard, commandZone: OracleCard[] = []) => addBoards({ card: o, format: 'commander', commandZone });

  it('the command zone is only offered to a card that may sit there', () => {
    expect(edh(bear)).not.toContain('commander');
    expect(edh(commander)).toContain('commander');
    // One commander in: only a card that pairs with them gets in beside them.
    expect(edh(partnerB, [partnerA])).toContain('commander');
    expect(edh(commander, [partnerA])).not.toContain('commander');
    // Two is the ceiling, even for a third partner.
    expect(edh(card('Partner C', { typeLine: 'Legendary Creature — Orc', oracleText: 'Partner' }), [partnerA, partnerB])).not.toContain('commander');
  });

  it('no command zone outside Commander, no sideboard inside it', () => {
    expect(addBoards({ card: commander, format: 'modern', commandZone: [] })).toEqual(['main', 'side', 'maybe']);
    expect(edh(commander)).toEqual(['main', 'maybe', 'commander']);
    // A deck whose format has not loaded yet reads as "not Commander".
    expect(addBoards({ card: commander, commandZone: [] })).toEqual(['main', 'side', 'maybe']);
  });

  it('a token only ever goes to the token zone, and a plain add lands there', () => {
    expect(edh(goblin)).toEqual(['token']);
    expect(addBoards({ card: goblin, format: 'modern', commandZone: [] })[0]).toBe('token');
  });

  it('a binder or box is one pile, tokens included', () => {
    expect(addBoards({ card: goblin, containerKind: 'box', commandZone: [] })).toEqual(['main']);
    expect(addBoards({ card: lurrus, containerKind: 'binder', format: 'commander', commandZone: [] })).toEqual(['main']);
  });

  it('agrees with the zones a slot may move to once it is in the deck', () => {
    // Every zone an add offers must be one the same card could be moved to.
    for (const o of [bear, commander, lurrus, goblin]) {
      for (const commanderDeck of [true, false]) {
        const open = boardOptions({ cards: [o], commanderDeck, commandZone: [] })
          .filter((z) => !z.refusal)
          .map((z) => z.board);
        const offered = addBoards({ card: o, format: commanderDeck ? 'commander' : 'modern', commandZone: [] });
        expect(open).toEqual(expect.arrayContaining(offered));
      }
    }
  });
});

describe('deck size', () => {
  it('reports the size only when it is off', () => {
    expect(checkDeckLegality('commander', hundred()).size).toBeUndefined();
    const short = checkDeckLegality('commander', [slot(commander, 'commander'), slot(plains, 'main', 64)]);
    expect(short.size).toEqual({ count: 65, need: 100 });
  });
});
