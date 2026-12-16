import { describe, expect, it } from 'vitest';
import { splitMoves, type CardLine } from '../../src/core/explain/coach';

const LINE: CardLine = { fen: 'x', sans: ['d6', 'Ng1', 'Nf6', 'Qe2', 'c5'] };
const taps = (parts: ReturnType<typeof splitMoves>) => parts.filter((p) => 'line' in p).map((p) => p.text);

describe('tappable moves in card text', () => {
  it('turns a quoted line into tappable moves, keeping the text around it', () => {
    const text = 'Its main line after Nf3 is d6 Ng1 Nf6 Qe2. Your winning chance went from 61% to 38%.';
    const parts = splitMoves(text, [LINE]);
    expect(taps(parts)).toEqual(['d6', 'Ng1', 'Nf6', 'Qe2']);
    expect(parts.map((p) => p.text).join('')).toBe(text);
    const qe2 = parts.find((p) => p.text === 'Qe2');
    expect(qe2 && 'index' in qe2 ? qe2.index : -1).toBe(3);
  });

  it('leaves a square name alone', () => {
    expect(taps(splitMoves('The bishop on d6 was left undefended.', [LINE]))).toEqual([]);
  });

  it('only matches a line from its first move', () => {
    expect(taps(splitMoves('Then Nf6 Qe2 follows.', [LINE]))).toEqual([]);
  });

  it('works with a single piece move and several lines', () => {
    const lines: CardLine[] = [{ fen: 'a', sans: ['Qxf7#'] }, { fen: 'b', sans: ['g6', 'Qf3'] }];
    const parts = splitMoves('Your opponent can force checkmate: Qxf7#. g6 Qf3 was better.', lines);
    expect(parts.filter((p) => 'line' in p).map((p) => [p.text, 'line' in p && p.line])).toEqual([
      ['Qxf7#', 0],
      ['g6', 1],
      ['Qf3', 1],
    ]);
  });
});
