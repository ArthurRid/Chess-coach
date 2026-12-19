import { expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { playQueued, projectedFen, type Premove } from '../src/board/premoves';

it('projects chained moves without changing the saved position and plays one per reply', () => {
  const b = new Chess();
  b.move('e4');
  const q: Premove[] = [{from:'g1',to:'f3'}, {from:'f3',to:'g5'}];
  expect(projectedFen(b.fen(), q)).toContain('6N1');
  expect(b.history()).toEqual(['e4']);
  b.move('e5');
  expect(playQueued(b,q)?.san).toBe('Nf3');
  expect(b.history()).toEqual(['e4','e5','Nf3']);
  b.move('Nc6');
  expect(playQueued(b,q.slice(1))?.san).toBe('Ng5');
});

it('cancels on check and does not skip to a later legal move', () => {
  const b = new Chess();
  for (const move of ['d4','e5','Nc3','Bb4']) b.move(move);
  expect(playQueued(b,[{from:'c3',to:'d5'}, {from:'a2',to:'a3'}])).toBeUndefined();
  b.move('a3');
  b.move('Bxc3');
  expect(b.inCheck()).toBe(true);
  expect(playQueued(b,[{from:'g1',to:'f3'}])).toBeUndefined();
});

it('supports en passant and black recaptures', () => {
  const b = new Chess();
  for (const move of ['e4','a6','e5','d5']) b.move(move);
  expect(playQueued(b,[{from:'e5',to:'d6'}])?.san).toBe('exd6');
  expect(playQueued(b,[{from:'c7',to:'d6'}])?.san).toBe('cxd6');
});

it('projects and executes castling and automatic queen promotion', () => {
  for (const [fen, move] of [
    ['4k3/8/8/8/8/8/8/4K2R w K - 0 1',{from:'e1',to:'g1'}],
    ['4k3/8/8/8/8/8/p7/4K3 b - - 0 1',{from:'a2',to:'a1'}],
  ] as const) {
    const b = new Chess(fen);
    const preview = projectedFen(fen.replace(/ [wb] /, b.turn() === 'w' ? ' b ' : ' w '),[move]);
    expect(playQueued(b,[move])).toBeDefined();
    expect(b.fen().split(' ')[0]).toBe(preview);
  }
});

it('does not project the opponent’s piece when a planned source was captured', () => {
  const b = new Chess('4k3/8/8/8/8/5n2/8/4K3 b - - 0 1');
  expect(projectedFen(b.fen(), [{ from: 'f3', to: 'g5' }])).toBe(b.fen().split(' ')[0]);
});
