/**
 * Turns engine scores into the post-game report: Lichess-exact judgements and
 * accuracy, plus best moves, alternatives, missed chances and turning points.
 * Pure functions, no browser APIs.
 */
import { Chess } from 'chess.js';
import { moveAccuracy, gameAccuracy, phaseAccuracies } from '../lichess/accuracy';
import { judgeMove, type Judgement, type MateSequence } from '../lichess/advice';
import { boardFromFen, divide, phaseOf, type Division, type GamePhase } from '../lichess/divider';
import { pov, type Color, type WhiteScore } from '../lichess/score';
import { winPercentFromScore } from '../lichess/winPercent';
import type { StoredAnalysis } from './analysis';

export interface LineReview {
  uci: string;
  san: string;
  /** The line in SAN, starting with this move. */
  line: string[];
  score: WhiteScore;
}

export interface MoveReview {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  scoreBefore: WhiteScore;
  scoreAfter: WhiteScore;
  /** Mover's winning chance (0..100) before and after the move. */
  winBefore: number;
  winAfter: number;
  accuracy: number;
  judgement: Judgement | null;
  mateSequence?: MateSequence;
  playedWasBest: boolean;
  /** Engine's best move in the position before this move. */
  best: LineReview | null;
  /** Top engine moves in the position before this move (best first). */
  alternatives: LineReview[];
  /** The engine's expected continuation after the move that was played. */
  replyLine: string[];
  /** The same continuation in UCI notation. */
  replyUci: string[];
  /** Our own rule: after an opponent's mistake or blunder, this move gave back 10+ points of winning chance. */
  missedChance: boolean;
  phase: GamePhase;
}

export type JudgementCounts = Record<Judgement, number>;

export interface GameReport {
  moves: MoveReview[];
  /** White's winning chance (0..100) for every position, starting position first. */
  whiteWin: number[];
  accuracy: { white: number | null; black: number | null };
  phaseAccuracy: ReturnType<typeof phaseAccuracies>;
  division: Division;
  counts: Record<Color, JudgementCounts>;
  /** Plies of the biggest swings in the game. */
  turningPoints: number[];
  missedChances: number[];
}

export const TURNING_POINT_MIN_SWING = 15;
export const MAX_TURNING_POINTS = 5;
export const MISSED_CHANCE_MIN_DROP = 10;

export function uciToSanLine(fen: string, uciMoves: ReadonlyArray<string>): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of uciMoves) {
    try {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      sans.push(move.san);
    } catch {
      break;
    }
  }
  return sans;
}

const emptyCounts = (): JudgementCounts => ({ Inaccuracy: 0, Mistake: 0, Blunder: 0 });

export function buildReport(analysis: StoredAnalysis): GameReport {
  const positions = analysis.positions;
  if (positions.some((p) => p === null)) throw new Error('The analysis is not finished yet.');
  const evals = positions.map((p) => p!.score);

  const chess = new Chess();
  const boards = [boardFromFen(chess.fen())];
  const moves: MoveReview[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };

  analysis.moves.forEach((san, index) => {
    const ply = index + 1;
    const fenBefore = chess.fen();
    const played = chess.move(san);
    const fenAfter = chess.fen();
    boards.push(boardFromFen(fenAfter));
    const uci = played.from + played.to + (played.promotion ?? '');
    const color: Color = played.color === 'w' ? 'white' : 'black';
    const before = positions[index]!;
    const after = positions[ply]!;

    // The best move and its score come from the first pass (the one the marks use);
    // the other top moves from the second pass, when it ran for this position.
    const toReview = (l: { pv: string[]; score: WhiteScore }): LineReview => {
      const line = uciToSanLine(fenBefore, l.pv);
      return { uci: l.pv[0], san: line[0] ?? l.pv[0], line, score: l.score };
    };
    const alternatives: LineReview[] = before.lines.slice(0, 1).map(toReview);
    for (const l of before.alternatives ?? before.lines.slice(1)) {
      if (l.pv[0] && !alternatives.some((a) => a.uci === l.pv[0])) alternatives.push(toReview(l));
    }
    const best = alternatives[0] ?? null;
    const playedWasBest = best?.uci === uci;
    const advice = judgeMove({ ply: index, eval: before.score }, { ply, eval: after.score }, playedWasBest);
    if (advice) counts[color][advice.judgement]++;

    const winBefore = winPercentFromScore(pov(before.score, color));
    const winAfter = winPercentFromScore(pov(after.score, color));
    moves.push({
      ply,
      moveNumber: Math.ceil(ply / 2),
      color,
      san: played.san,
      uci,
      fenBefore,
      fenAfter,
      scoreBefore: before.score,
      scoreAfter: after.score,
      winBefore,
      winAfter,
      accuracy: moveAccuracy(winBefore, winAfter),
      judgement: advice?.judgement ?? null,
      mateSequence: advice?.mateSequence,
      playedWasBest,
      best,
      alternatives,
      replyLine: uciToSanLine(fenAfter, after.lines[0]?.pv ?? []),
      replyUci: after.lines[0]?.pv ?? [],
      missedChance: false,
      phase: 'opening',
    });
  });

  const division = divide(boards);
  for (const m of moves) m.phase = phaseOf(m.ply - 1, division);

  // Missed chances: the opponent just made a mistake or blunder, and this move gave much of it back.
  const missedChances: number[] = [];
  for (let i = 1; i < moves.length; i++) {
    const previous = moves[i - 1];
    const m = moves[i];
    const opponentErred = previous.judgement === 'Mistake' || previous.judgement === 'Blunder';
    if (opponentErred && !m.playedWasBest && m.winBefore - m.winAfter >= MISSED_CHANCE_MIN_DROP) {
      m.missedChance = true;
      missedChances.push(m.ply);
    }
  }

  const whiteWin = evals.map((s) => winPercentFromScore(s));
  const swings = whiteWin
    .slice(1)
    .map((w, i) => ({ ply: i + 1, swing: Math.abs(w - whiteWin[i]) }))
    .filter((s) => s.swing >= TURNING_POINT_MIN_SWING)
    .sort((a, b) => b.swing - a.swing)
    .slice(0, MAX_TURNING_POINTS)
    .map((s) => s.ply)
    .sort((a, b) => a - b);

  return {
    moves,
    whiteWin,
    accuracy: gameAccuracy(evals),
    phaseAccuracy: phaseAccuracies(evals, division),
    division,
    counts,
    turningPoints: swings,
    missedChances,
  };
}
