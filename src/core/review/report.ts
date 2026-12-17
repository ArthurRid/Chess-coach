/**
 * Turns engine scores into the post-game report: coach accuracy and move classes
 * (docs/ACCURACY_V2.md), the Lichess-exact judgements and accuracy kept alongside
 * for reference, plus best moves, alternatives, missed chances and turning points.
 * Pure functions, no browser APIs.
 */
import { Chess } from 'chess.js';
import { moveAccuracy, gameAccuracy, phaseAccuracies } from '../lichess/accuracy';
import { judgeMove, type Judgement, type MateSequence } from '../lichess/advice';
import { boardFromFen, divide, phaseOf, type Division, type GamePhase } from '../lichess/divider';
import { pov, type Color, type WhiteScore } from '../lichess/score';
import { winPercentFromScore } from '../lichess/winPercent';
import type { StoredAnalysis } from './analysis';
import { DEFAULT_V2, expectedPoints, gameAccuracyV2, judgeMoveV2, pawns, type V2Class, type V2Move } from '../accuracy2';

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
  /** Mover's winning chance (0..100) before and after the move, on Lichess's curve. */
  winBefore: number;
  winAfter: number;
  /** Mover's expected score (0..100) at the player's level before and after the move. */
  chanceBefore: number;
  chanceAfter: number;
  /** Player level (Lichess-scale rating) the coach numbers use. */
  rating: number;
  /** Coach accuracy of this move (0..100). */
  accuracy: number;
  /** Coach class of the move (Best, Excellent, Good, Inaccuracy, Mistake, Blunder, forced). */
  quality: V2Class;
  /** The coach measurement behind `quality`. */
  v2: V2Move;
  /** Inaccuracy / Mistake / Blunder by the coach classes (null for better moves). */
  judgement: Judgement | null;
  /** Lichess's exact judgement and move accuracy, kept for reference. */
  lichessJudgement: Judgement | null;
  lichessAccuracy: number;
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
  /** Coach accuracy per player. */
  accuracy: { white: number | null; black: number | null };
  /** Coach accuracy per player and game phase. */
  phaseAccuracy: ReturnType<typeof phaseAccuracies>;
  /** Phases the game reached but that are not scored for either player (too few moves before the game was decided). */
  ungradedPhases: GamePhase[];
  /** Lichess's exact numbers, kept for reference and parity tests. */
  lichessAccuracy: { white: number | null; black: number | null };
  lichessPhaseAccuracy: ReturnType<typeof phaseAccuracies>;
  lichessCounts: Record<Color, JudgementCounts>;
  /** Player level (Lichess-scale rating) the coach numbers were computed for. */
  rating: number;
  division: Division;
  /** Coach inaccuracies, mistakes and blunders per player. */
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

export interface ReportOptions {
  /** Player level on the Lichess rating scale; scores moves with that level's expected points. */
  rating?: number;
}

const JUDGEMENT_OF: Partial<Record<V2Class, Judgement>> = { inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' };

/** The mover was already being mated by force before this move. */
export function beingMated(m: MoveReview): boolean {
  const before = pov(m.scoreBefore, m.color);
  return before.kind === 'mate' && before.mate < 0;
}

/**
 * For each move, whether the game was already decided before it: a forced mate was on the board
 * and stayed on the board until the end (a mate that was later missed does not count, since the
 * game was still open then).
 */
export function decidedMoves(moves: ReadonlyArray<Pick<MoveReview, 'scoreBefore'>>): boolean[] {
  const decided = new Array<boolean>(moves.length).fill(false);
  for (let i = moves.length - 1; i >= 0 && moves[i].scoreBefore.kind === 'mate'; i--) decided[i] = true;
  return decided;
}

/** A phase is scored only if both players made at least this many moves in it before the game was decided. */
export const PHASE_MIN_MOVES = 3;

export function buildReport(analysis: StoredAnalysis, options: ReportOptions = {}): GameReport {
  const rating = options.rating ?? DEFAULT_V2.rating;
  const settings = { ...DEFAULT_V2, rating };
  const positions = analysis.positions;
  if (positions.some((p) => p === null)) throw new Error('The analysis is not finished yet.');
  const evals = positions.map((p) => p!.score);

  const chess = new Chess();
  const boards = [boardFromFen(chess.fen())];
  const moves: MoveReview[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const lichessCounts = { white: emptyCounts(), black: emptyCounts() };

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
    if (advice) lichessCounts[color][advice.judgement]++;
    const v2 = judgeMoveV2({ ply, color, fenBefore, scoreBefore: before.score, scoreAfter: after.score, playedWasBest }, settings);
    const judgement = JUDGEMENT_OF[v2.cls] ?? null;
    if (judgement) counts[color][judgement]++;
    const side = (score: WhiteScore) => (color === 'white' ? pawns(score) : -pawns(score));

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
      rating,
      chanceBefore: 100 * expectedPoints(side(before.score), rating),
      chanceAfter: 100 * expectedPoints(side(after.score), rating),
      accuracy: v2.accuracy,
      quality: v2.cls,
      v2,
      judgement,
      lichessJudgement: advice?.judgement ?? null,
      lichessAccuracy: moveAccuracy(winBefore, winAfter),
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
    if (opponentErred && !m.playedWasBest && m.chanceBefore - m.chanceAfter >= MISSED_CHANCE_MIN_DROP) {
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

  const coachAccuracy = (filter: (m: MoveReview) => boolean) => ({
    white: gameAccuracyV2(moves.filter((m) => m.color === 'white' && filter(m)).map((m) => m.v2), settings.p),
    black: gameAccuracyV2(moves.filter((m) => m.color === 'black' && filter(m)).map((m) => m.v2), settings.p),
  });
  const phaseAccuracy: GameReport['phaseAccuracy'] = { white: {}, black: {} };
  const ungradedPhases: GamePhase[] = [];
  const decided = decidedMoves(moves);
  if (division.middle !== null) {
    for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
      // Moves made once a forced mate is on the board say little about how a phase was played, so
      // a phase is scored for both players or for neither (they still count in the game accuracy, as on Chess.com).
      const inPhase = (m: MoveReview) => m.phase === phase && !decided[m.ply - 1];
      const reached = moves.some((m) => m.phase === phase);
      const enough = (['white', 'black'] as const).every((c) => moves.filter((m) => m.color === c && inPhase(m)).length >= PHASE_MIN_MOVES);
      if (!enough) {
        if (reached) ungradedPhases.push(phase);
        continue;
      }
      const a = coachAccuracy(inPhase);
      if (a.white !== null) phaseAccuracy.white[phase] = a.white;
      if (a.black !== null) phaseAccuracy.black[phase] = a.black;
    }
  }

  return {
    moves,
    whiteWin,
    accuracy: coachAccuracy(() => true),
    phaseAccuracy,
    ungradedPhases,
    lichessAccuracy: gameAccuracy(evals),
    lichessPhaseAccuracy: phaseAccuracies(evals, division),
    lichessCounts,
    rating,
    division,
    counts,
    turningPoints: swings,
    missedChances,
  };
}
