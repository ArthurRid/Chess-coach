/**
 * Running the engine over a game, in two passes:
 * 1. every position with 1 line, the same setting Lichess uses (1,000,000 nodes,
 *    MultiPV 1). These scores drive the marks, accuracy and graph.
 * 2. 3 lines only for the positions before a marked move or missed chance, so
 *    those cards can show alternatives. This pass never changes a mark.
 * The result is saved after every search, so an interrupted review (app closed,
 * phone locked) carries on where it stopped.
 */
import { Chess } from 'chess.js';
import type { Engine } from '../../engine/types';
import { cp, mated, whiteScoreFromEngine, type Color, type WhiteScore } from '../lichess/score';
import { buildReport } from './report';

/** 2: two passes (1 line everywhere, then 3 lines for marked moves). Version 1 analyses are redone. */
export const ANALYSIS_VERSION = 2;

export interface AnalysisSettings {
  /** Nodes per search. Lichess's server analysis uses 1,000,000. */
  nodes: number;
  /** Lines in the first pass. Lichess uses 1. */
  multiPv: number;
  /** Lines in the second pass, for the positions before marked moves. */
  alternatives: number;
}

export const DEFAULT_SETTINGS: AnalysisSettings = { nodes: 1_000_000, multiPv: 1, alternatives: 3 };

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
  /** Second pass: the top lines (best first), only for positions before a marked move. */
  alternatives?: StoredLine[];
}

export interface StoredAnalysis {
  version: number;
  engineId: string;
  settings: AnalysisSettings;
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

/**
 * An earlier analysis reused for a changed move list (a move added or taken back):
 * the score of position i only depends on the moves up to i, so every position
 * before the first changed move is kept. Undefined if nothing can be reused.
 */
export function carryOver(existing: StoredAnalysis | undefined, moves: ReadonlyArray<string>, engineId: string): StoredAnalysis | undefined {
  if (!existing || existing.version !== ANALYSIS_VERSION || existing.engineId !== engineId) return undefined;
  const prev: StoredAnalysis = existing;
  if (isUsable(prev, moves, engineId)) return prev;
  const old: StoredAnalysis = existing;
  let same = 0;
  while (same < moves.length && same < old.moves.length && moves[same] === old.moves[same]) same++;
  const positions: Array<PositionEval | null> = Array.from({ length: moves.length + 1 }, (_, i) => (i <= same ? old.positions[i] ?? null : null));
  const { completedAt: _done, ...rest } = old;
  return { ...rest, moves: [...moves], positions };
}

/** The first pass is done: every position has a score. */
export function firstPassDone(analysis: StoredAnalysis): boolean {
  return analysis.positions.length === analysis.moves.length + 1 && analysis.positions.every((p) => p !== null);
}

/**
 * Positions that need the second pass: the position before every move that
 * got a mark (inaccuracy, mistake, blunder) or is a missed chance. Needs the first pass.
 */
export function secondPassPositions(analysis: StoredAnalysis): number[] {
  // Coach marks and Lichess's own marks both get the deeper look.
  const report = buildReport(analysis);
  return report.moves.filter((m) => m.judgement || m.lichessJudgement || m.missedChance).map((m) => m.ply - 1);
}

export function isComplete(analysis: StoredAnalysis): boolean {
  if (!firstPassDone(analysis)) return false;
  if ((analysis.settings.alternatives ?? 1) <= 1) return true;
  return secondPassPositions(analysis).every((i) => analysis.positions[i]!.lines.length === 0 || !!analysis.positions[i]!.alternatives);
}

export interface AnalyseOptions {
  engine: Engine;
  moves: ReadonlyArray<string>;
  existing?: StoredAnalysis;
  settings?: AnalysisSettings;
  /** `total` grows once the first pass shows how many positions need the second pass. */
  onProgress?: (done: number, total: number, analysis: StoredAnalysis) => void;
  /** Called after every position, to save progress. */
  save?: (analysis: StoredAnalysis) => Promise<void>;
  shouldStop?: () => boolean;
  /** Only the first pass (used while the game is still being played). */
  firstPassOnly?: boolean;
}

export async function analyseGame(options: AnalyseOptions): Promise<StoredAnalysis> {
  const { engine, moves } = options;
  const settings = options.settings ?? DEFAULT_SETTINGS;
  const fens = positionsOf(moves);
  const reused = carryOver(options.existing, moves, engine.info.id);
  const analysis: StoredAnalysis = reused
    ? { ...reused, positions: [...reused.positions] }
    : {
        version: ANALYSIS_VERSION,
        engineId: engine.info.id,
        settings,
        moves: [...moves],
        positions: fens.map(() => null),
        startedAt: Date.now(),
      };
  const toLines = (fen: string, result: Awaited<ReturnType<Engine['analyse']>>): StoredLine[] => {
    const stm = sideToMove(fen);
    return result.lines.map((l) => ({ score: whiteScoreFromEngine(l.score, stm), pv: l.pv.slice(0, MAX_LINE_PLIES) }));
  };

  // Pass 1: every position, 1 line.
  let extra = 0;
  let extraDone = 0;
  const report = () => options.onProgress?.(analysis.positions.filter((p) => p !== null).length + extraDone, fens.length + extra, analysis);
  await engine.newGame();
  for (let i = 0; i < fens.length; i++) {
    if (analysis.positions[i]) continue;
    if (options.shouldStop?.()) return analysis;
    const fen = fens[i];
    const terminal = terminalEval(fen);
    if (terminal) {
      analysis.positions[i] = terminal;
    } else {
      const result = await engine.analyse(fen, { nodes: analysis.settings.nodes, multiPv: analysis.settings.multiPv });
      const lines = toLines(fen, result);
      if (lines.length === 0) throw new Error(`The engine returned no move for position ${i}.`);
      analysis.positions[i] = { score: lines[0].score, lines, depth: result.depth };
    }
    await options.save?.(analysis);
    report();
  }

  // Pass 2: more lines, only where a card needs them.
  if (!options.firstPassOnly && (analysis.settings.alternatives ?? 1) > 1) {
    const todo = secondPassPositions(analysis).filter((i) => analysis.positions[i]!.lines.length > 0);
    extra = todo.length;
    extraDone = todo.filter((i) => analysis.positions[i]!.alternatives).length;
    report();
    for (const i of todo) {
      const position = analysis.positions[i]!;
      if (position.alternatives) continue;
      if (options.shouldStop?.()) return analysis;
      const result = await engine.analyse(fens[i], { nodes: analysis.settings.nodes, multiPv: analysis.settings.alternatives });
      analysis.positions[i] = { ...position, alternatives: toLines(fens[i], result) };
      extraDone++;
      await options.save?.(analysis);
      report();
    }
  }

  if (!options.firstPassOnly && isComplete(analysis)) {
    analysis.completedAt ??= Date.now();
    await options.save?.(analysis);
  }
  return analysis;
}
