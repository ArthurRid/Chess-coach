/**
 * Running the engine over a game. The result is saved after every position, so
 * an interrupted review (app closed, phone locked) carries on where it stopped.
 */
import { Chess } from 'chess.js';
import type { Engine, SearchLimits } from '../../engine/types';
import { cp, mated, whiteScoreFromEngine, type Color, type WhiteScore } from '../lichess/score';

export const ANALYSIS_VERSION = 1;

/** Lichess's server analysis uses 1,000,000 nodes per position; we show the top 3 moves. */
export const DEFAULT_SETTINGS: Required<Pick<SearchLimits, 'nodes' | 'multiPv'>> = { nodes: 1_000_000, multiPv: 3 };

/** Longest engine line kept per alternative (Lichess keeps 12 plies). */
export const MAX_LINE_PLIES = 12;

export interface StoredLine {
  score: WhiteScore;
  /** UCI moves from this position. */
  pv: string[];
}

export interface PositionEval {
  /** White-relative score of the position (best line's score). */
  score: WhiteScore;
  /** Best lines, best first. Empty when the game is over in this position. */
  lines: StoredLine[];
  depth: number;
}

export interface StoredAnalysis {
  version: number;
  engineId: string;
  settings: { nodes: number; multiPv: number };
  /** The moves this analysis belongs to; a changed game needs a new analysis. */
  moves: string[];
  /** One entry per position: index 0 is the start, index i is after move i. */
  positions: Array<PositionEval | null>;
  startedAt: number;
  completedAt?: number;
}

export function positionsOf(moves: ReadonlyArray<string>): string[] {
  const chess = new Chess();
  const fens = [chess.fen()];
  for (const san of moves) {
    chess.move(san);
    fens.push(chess.fen());
  }
  return fens;
}

const sideToMove = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

/** Positions where the game is over get their score from the rules, not the engine. */
export function terminalEval(fen: string): PositionEval | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { score: whiteScoreFromEngine(mated, sideToMove(fen)), lines: [], depth: 0 };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { score: cp(0), lines: [], depth: 0 };
  return null;
}

export function isUsable(existing: StoredAnalysis | undefined, moves: ReadonlyArray<string>, engineId: string): existing is StoredAnalysis {
  return (
    !!existing &&
    existing.version === ANALYSIS_VERSION &&
    existing.engineId === engineId &&
    existing.moves.length === moves.length &&
    existing.moves.every((m, i) => m === moves[i])
  );
}

export function isComplete(analysis: StoredAnalysis): boolean {
  return analysis.positions.length === analysis.moves.length + 1 && analysis.positions.every((p) => p !== null);
}

export interface AnalyseOptions {
  engine: Engine;
  moves: ReadonlyArray<string>;
  existing?: StoredAnalysis;
  settings?: { nodes: number; multiPv: number };
  onProgress?: (done: number, total: number, analysis: StoredAnalysis) => void;
  /** Called after every position, to save progress. */
  save?: (analysis: StoredAnalysis) => Promise<void>;
  shouldStop?: () => boolean;
}

export async function analyseGame(options: AnalyseOptions): Promise<StoredAnalysis> {
  const { engine, moves } = options;
  const settings = options.settings ?? DEFAULT_SETTINGS;
  const fens = positionsOf(moves);
  const analysis: StoredAnalysis = isUsable(options.existing, moves, engine.info.id)
    ? { ...options.existing!, positions: [...options.existing!.positions] }
    : {
        version: ANALYSIS_VERSION,
        engineId: engine.info.id,
        settings,
        moves: [...moves],
        positions: fens.map(() => null),
        startedAt: Date.now(),
      };

  const done = () => analysis.positions.filter((p) => p !== null).length;
  await engine.newGame();
  for (let i = 0; i < fens.length; i++) {
    if (analysis.positions[i]) continue;
    if (options.shouldStop?.()) break;
    const fen = fens[i];
    const terminal = terminalEval(fen);
    if (terminal) {
      analysis.positions[i] = terminal;
    } else {
      const result = await engine.analyse(fen, { nodes: settings.nodes, multiPv: settings.multiPv });
      const stm = sideToMove(fen);
      const lines = result.lines.map((l) => ({
        score: whiteScoreFromEngine(l.score, stm),
        pv: l.pv.slice(0, MAX_LINE_PLIES),
      }));
      if (lines.length === 0) throw new Error(`The engine returned no move for position ${i}.`);
      analysis.positions[i] = { score: lines[0].score, lines, depth: result.depth };
    }
    await options.save?.(analysis);
    options.onProgress?.(done(), fens.length, analysis);
  }
  if (isComplete(analysis)) {
    analysis.completedAt ??= Date.now();
    await options.save?.(analysis);
  }
  return analysis;
}
