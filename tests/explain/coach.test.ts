import { describe, expect, it } from 'vitest';
import { forkThreatAfter } from '../../src/core/explain/explain';
import { classOf } from '../../src/core/explain/coach';
import type { MoveReview } from '../../src/core/review/report';

describe('fork threats', () => {
  it('sees that Nb4 threatens Nxc2+, forking king and rook', () => {
    const fen = 'r1bq1rk1/ppppbppp/2n2n2/6Q1/4P3/2N2N2/PPPP1PPP/R1B1KB1R b KQ - 6 6';
    const threat = forkThreatAfter(fen, 'c6b4');
    expect(threat?.san).toBe('Nxc2+');
    expect(threat?.fork.targets.map((t) => t.type).sort()).toEqual(['k', 'r']);
  });

  it('finds nothing for a quiet developing move', () => {
    expect(forkThreatAfter('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'g8f6')).toBeNull();
  });
});

describe('move classes', () => {
  const move = (over: Partial<MoveReview>) => ({ ply: 10, judgement: null, missedChance: false, playedWasBest: false, ...over }) as MoveReview;
  it('puts Lichess judgements first, then book, missed chance, best and good', () => {
    expect(classOf(move({ ply: 2, judgement: 'Inaccuracy' }), 4)).toBe('inaccuracy');
    expect(classOf(move({ ply: 3, playedWasBest: true }), 4)).toBe('book');
    expect(classOf(move({ missedChance: true }), 4)).toBe('missed');
    expect(classOf(move({ playedWasBest: true }), 4)).toBe('best');
    expect(classOf(move({}), 4)).toBe('good');
    expect(classOf(move({ judgement: 'Blunder', missedChance: true }), 4)).toBe('blunder');
  });
});
