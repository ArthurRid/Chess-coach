/**
 * Judging a move the player tries in Retry, with exactly the same rule as the
 * review: the engine scores the position after the tried move (same search as
 * the review), and the coach classes (docs/ACCURACY_V2.md) compare it with the
 * score before, at the same player level as the review.
 * Any legal move can be tried, including promotions to any piece.
 */
import { Chess } from 'chess.js';
import type { Engine } from '../../engine/types';
import { DEFAULT_V2, expectedPoints, judgeMoveV2, pawns } from '../accuracy2';
import type { Judgement } from '../lichess/advice';
import { whiteScoreFromEngine, type WhiteScore } from '../lichess/score';
import { DEFAULT_SETTINGS, terminalEval } from './analysis';
import type { MoveReview } from './report';

export type TryClass = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface TryVerdict {
  uci: string;
  san: string;
  fenAfter: string;
  scoreAfter: WhiteScore;
  cls: TryClass;
  judgement: Judgement | null;
  /** The mover's winning chance (0..100, expected score at the player's level) before the move, after the tried move, and after the game move. */
  chanceBefore: number;
  chanceAfter: number;
  chancePlayed: number;
  /** The tried move is the move played in the game. */
  isPlayed: boolean;
}

/** Plays `uci` (e.g. "e7e8n") from the position before `move`. Null when illegal. */
export function playTry(move: MoveReview, uci: string): { san: string; fenAfter: string } | null {
  const chess = new Chess(move.fenBefore);
  try {
    const played = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { san: played.san, fenAfter: chess.fen() };
  } catch {
    return null;
  }
}

/** The verdict for a tried move, once the score of the position after it is known. Pure. */
export function classifyTry(move: MoveReview, uci: string, san: string, fenAfter: string, scoreAfter: WhiteScore): TryVerdict {
  const isBest = move.best?.uci === uci;
  const rating = move.rating ?? DEFAULT_V2.rating;
  const v2 = judgeMoveV2(
    { ply: move.ply, color: move.color, fenBefore: move.fenBefore, scoreBefore: move.scoreBefore, scoreAfter, playedWasBest: isBest },
    { ...DEFAULT_V2, rating },
  );
  const cls: TryClass = v2.cls === 'forced' ? 'best' : v2.cls;
  const judgement: Judgement | null = cls === 'inaccuracy' ? 'Inaccuracy' : cls === 'mistake' ? 'Mistake' : cls === 'blunder' ? 'Blunder' : null;
  const chance = (score: WhiteScore) => 100 * expectedPoints(move.color === 'white' ? pawns(score) : -pawns(score), rating);
  return {
    uci,
    san,
    fenAfter,
    scoreAfter,
    cls,
    judgement,
    chanceBefore: chance(move.scoreBefore),
    chanceAfter: chance(scoreAfter),
    chancePlayed: chance(move.scoreAfter),
    isPlayed: uci === move.uci,
  };
}

/** Scores the position after the tried move with the same search the review uses, then classifies it. */
export async function judgeTry(engine: Engine, move: MoveReview, uci: string, nodes = DEFAULT_SETTINGS.nodes): Promise<TryVerdict | null> {
  const played = playTry(move, uci);
  if (!played) return null;
  // The game move already has its score from the review: reuse it so both always agree.
  if (uci === move.uci) return classifyTry(move, uci, played.san, played.fenAfter, move.scoreAfter);
  const terminal = terminalEval(played.fenAfter);
  let score: WhiteScore;
  if (terminal) {
    score = terminal.score;
  } else {
    const result = await engine.analyse(played.fenAfter, { nodes, multiPv: 1 });
    const line = result.lines[0];
    if (!line) return null;
    score = whiteScoreFromEngine(line.score, played.fenAfter.split(' ')[1] === 'b' ? 'black' : 'white');
  }
  return classifyTry(move, uci, played.san, played.fenAfter, score);
}
