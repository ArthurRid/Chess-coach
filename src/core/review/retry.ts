/**
 * Judging a move the player tries in Retry, with exactly the same rule as the
 * review: the engine scores the position after the tried move (same search as
 * the review), and Lichess's judgement compares it with the score before.
 * Any legal move can be tried, including promotions to any piece.
 */
import { Chess } from 'chess.js';
import type { Engine } from '../../engine/types';
import { judgeMove, type Judgement } from '../lichess/advice';
import { pov, whiteScoreFromEngine, type WhiteScore } from '../lichess/score';
import { winPercentFromScore } from '../lichess/winPercent';
import { DEFAULT_SETTINGS, terminalEval } from './analysis';
import type { MoveReview } from './report';

export type TryClass = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface TryVerdict {
  uci: string;
  san: string;
  fenAfter: string;
  scoreAfter: WhiteScore;
  cls: TryClass;
  judgement: Judgement | null;
  /** The mover's winning chance (0..100) before the move, after the tried move, and after the game move. */
  winBefore: number;
  winAfter: number;
  winPlayed: number;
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
  const advice = judgeMove({ ply: move.ply - 1, eval: move.scoreBefore }, { ply: move.ply, eval: scoreAfter }, isBest);
  const judgement = advice?.judgement ?? null;
  const cls: TryClass = judgement ? (judgement.toLowerCase() as TryClass) : isBest ? 'best' : 'good';
  return {
    uci,
    san,
    fenAfter,
    scoreAfter,
    cls,
    judgement,
    winBefore: move.winBefore,
    winAfter: winPercentFromScore(pov(scoreAfter, move.color)),
    winPlayed: move.winAfter,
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
