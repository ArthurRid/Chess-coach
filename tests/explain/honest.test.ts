/**
 * When the board checks cannot prove why a move was bad, the card must say so
 * instead of guessing, and still show the engine's line (as tappable moves).
 * Position from a real review: 1.e4 e5 2.Qh5 Be7 3.Nf3?? (a deep 20-million-node
 * search confirms 3...d6! wins for Black: the knight takes the queen's escape square).
 */
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { cp } from '../../src/core/lichess/score';
import type { MoveReview } from '../../src/core/review/report';
import { explainMove } from '../../src/core/explain/explain';
import { coachCard, splitMoves } from '../../src/core/explain/coach';

function nf3(): MoveReview {
  const c = new Chess();
  for (const m of ['e4', 'e5', 'Qh5', 'Be7']) c.move(m);
  const fenBefore = c.fen();
  c.move('Nf3');
  return {
    ply: 5,
    moveNumber: 3,
    color: 'white',
    san: 'Nf3',
    uci: 'g1f3',
    fenBefore,
    fenAfter: c.fen(),
    scoreBefore: cp(45),
    scoreAfter: cp(-138),
    winBefore: 61,
    winAfter: 38,
    rating: 1500,
    chanceBefore: 58,
    chanceAfter: 32,
    accuracy: 13,
    quality: 'blunder',
    v2: { ply: 5, color: 'white', pawnsLost: 1.83, practical: 0.26, objective: 0.2, loss: 0.26, cls: 'blunder', accuracy: 13 },
    judgement: 'Blunder',
    lichessJudgement: 'Blunder',
    lichessAccuracy: 30,
    playedWasBest: false,
    best: { uci: 'b1c3', san: 'Nc3', line: ['Nc3', 'Nf6', 'Qe2'], score: cp(45) },
    alternatives: [],
    replyLine: ['d6', 'Ng1', 'Nf6', 'Qe2'],
    replyUci: ['d7d6', 'f3g1', 'g8f6', 'h5e2'],
    missedChance: false,
    phase: 'opening',
  };
}

const names = { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };

describe('honest explanations', () => {
  it('says the reason is not known instead of guessing', () => {
    const e = explainMove(nf3(), names);
    expect(e.whyBad).toContain("can't point to one simple reason");
    expect(e.whyBad).not.toContain('better game');
  });

  it('keeps the engine line tappable on the card', () => {
    const card = coachCard(nf3(), 'blunder', names);
    expect(card.text).toContain('d6 Ng1 Nf6 Qe2');
    const taps = splitMoves(card.text, card.lines).filter((p) => 'line' in p).map((p) => p.text);
    expect(taps).toEqual(['d6', 'Ng1', 'Nf6', 'Qe2']);
  });
});
