import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { BOTS, openingLines } from '../../src/bots/profiles';
import { endEvent, events, moveEvent, taunts, type Taunt } from '../../src/bots/taunts';

describe('bot speech', () => {
  it('has 20 distinct reactions per new character and leaves the other bots alone', () => {
    expect([...taunts.keys()].sort()).toEqual([...openingLines.keys()].sort());
    expect(BOTS.filter(b => !taunts.has(b.id)).map(b => b.id)).toEqual(['ladder-1800', 'machine']);
    const all = [...taunts.values()].flatMap(lines => events.map(key => lines[key].trim()));
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(140);
  });

  const cases: [string, string, Taunt, Taunt][] = [
    ['4k3/8/8/3q4/4P3/8/8/4K3', 'exd5', 'tookQueen', 'lostQueen'],
    ['4k3/8/8/8/8/8/3R4/K7', 'Re2+', 'check', 'checked'],
    ['4k3/8/8/8/8/8/8/4K2R', 'O-O', 'castle', 'theyCastle'],
    ['4k3/P7/8/8/8/8/8/4K3', 'a8=Q+', 'promote', 'theyPromote'],
    ['4k3/8/8/3r4/4P3/8/8/4K3', 'exd5', 'tookRook', 'lostRook'],
    ['4k3/8/8/3n4/4P3/8/8/4K3', 'exd5', 'freePiece', 'gavePiece'],
    ['4k3/8/8/3pP3/8/8/8/4K3', 'exd6', 'passant', 'theyPassant'],
    ['2k3q1/8/8/3N4/8/8/8/4K3', 'Ne7+', 'fork', 'forked'],
  ];
  for (const [fen, san, byBot, byPlayer] of cases) {
    it('recognises ' + byBot + ' and ' + byPlayer, () => {
      const flags = san === 'O-O' ? 'K -' : san === 'exd6' ? '- d6' : '- -';
      const board = new Chess(fen + ' w ' + flags + ' 0 1');
      const move = board.move(san);
      const after = board.fen();
      expect(moveEvent(board, move, 'black')).toBe(byBot);
      expect(moveEvent(board, move, 'white')).toBe(byPlayer);
      expect(board.fen()).toBe(after);
    });
  }

  it('ignores quiet moves and defended trades, and recognises Black giving check', () => {
    const board = new Chess();
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6']) {
      expect(moveEvent(board, board.move(san), 'white')).toBeUndefined();
    }
    const black = new Chess();
    for (const san of ['e4', 'e5', 'd4']) black.move(san);
    expect(moveEvent(black, black.move('Bb4+'), 'white')).toBe('check');
  });

  it('uses the final result from the bot perspective', () => {
    expect(endEvent('1-0', 'white')).toBe('loss');
    expect(endEvent('0-1', 'black')).toBe('loss');
    expect(endEvent('1-0', 'black')).toBe('win');
    expect(endEvent('0-1', 'white')).toBe('win');
    expect(endEvent('1/2-1/2', 'white')).toBe('draw');
    expect(endEvent('*', 'black')).toBeUndefined();
  });
});
