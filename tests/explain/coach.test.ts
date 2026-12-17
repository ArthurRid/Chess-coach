import { describe, expect, it } from 'vitest';
import { forkThreatAfter } from '../../src/core/explain/explain';
import { classOf, coachCard } from '../../src/core/explain/coach';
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
  it('puts judgements first, then book, missed chance, best, excellent and good', () => {
    expect(classOf(move({ ply: 2, judgement: 'Inaccuracy' }), 4)).toBe('inaccuracy');
    expect(classOf(move({ ply: 3, playedWasBest: true }), 4)).toBe('book');
    expect(classOf(move({ missedChance: true }), 4)).toBe('missed');
    expect(classOf(move({ playedWasBest: true }), 4)).toBe('best');
    expect(classOf(move({}), 4)).toBe('good');
    expect(classOf(move({ quality: 'excellent' }), 4)).toBe('excellent');
    expect(classOf(move({ quality: 'best' }), 4)).toBe('best');
    expect(classOf(move({ judgement: 'Blunder', missedChance: true }), 4)).toBe('blunder');
  });
});

describe('chance line in decided games', () => {
  const base = { ply: 20, moveNumber: 10, color: 'white', san: 'a3', uci: 'a2a3', scoreBefore: { kind: 'cp', cp: -900 }, scoreAfter: { kind: 'cp', cp: -1300 }, judgement: 'Blunder', missedChance: false, playedWasBest: false, best: null, replyLine: [], replyUci: [], alternatives: [] };
  const v2 = { ply: 20, color: 'white', pawnsLost: 4, practical: 0.02, objective: 0.3, loss: 0.3, cls: 'blunder', accuracy: 9 };
  const names = { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };
  const text = (chanceBefore: number, chanceAfter: number) =>
    coachCard({ ...base, chanceBefore, chanceAfter, v2 } as unknown as MoveReview, 'blunder', names, {}).text;
  it('says what was given away when the game was already lost', () => {
    expect(text(5, 3)).toContain('already lost, but this gave away about 4 pawns');
  });
  it('shows the winning chance when the game was still open', () => {
    expect(text(46, 18)).toContain('winning chance went from 46% to 18%');
  });
});

describe('chance line when a mate was missed', () => {
  it('names the mate that was there', () => {
    const m = {
      ply: 81, moveNumber: 41, color: 'white', san: 'Re6', uci: 'd6e6', judgement: 'Inaccuracy', missedChance: false, playedWasBest: false,
      scoreBefore: { kind: 'mate', mate: 1 }, scoreAfter: { kind: 'mate', mate: 5 }, chanceBefore: 99, chanceAfter: 99,
      best: { uci: 'c4f7', san: 'Qf7#', line: ['Qf7#'], score: { kind: 'mateGiven' } }, replyLine: [], replyUci: [], alternatives: [],
      v2: { ply: 81, color: 'white', pawnsLost: 2, practical: 0, objective: 0.08, loss: 0.08, cls: 'inaccuracy', accuracy: 52 },
    } as unknown as MoveReview;
    const text = coachCard(m, 'inaccuracy', { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' }, {}).text;
    expect(text).toContain('There was mate in one (Qf7#); after this move it takes 5.');
  });
});
