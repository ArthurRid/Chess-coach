/**
 * The two-pass analysis: 1 line for every position (the scores the marks use,
 * as Lichess does), then 3 lines only for the positions before a marked move.
 * Uses a scripted engine, so every number is known in advance.
 */
import { describe, expect, it } from 'vitest';
import type { Engine, EngineResult, SearchLimits } from '../../src/engine/types';
import { cp } from '../../src/core/lichess/score';
import { analyseGame, isComplete, isUsable, positionsOf, secondPassPositions, type StoredAnalysis } from '../../src/core/review/analysis';
import { buildReport } from '../../src/core/review/report';

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6'];
const FENS = positionsOf(MOVES);
const SETTINGS = { nodes: 1000, multiPv: 1, alternatives: 3 };

/** Level until Nf3, after which Black is 5 pawns up for good: only Nf3 is a blunder. */
function scriptedEngine() {
  const calls: Array<{ index: number; multiPv: number }> = [];
  const engine: Engine = {
    info: { name: 'script', id: 'script-1' },
    newGame: async () => undefined,
    stop: () => undefined,
    dispose: () => undefined,
    analyse: async (fen: string, limits: SearchLimits): Promise<EngineResult> => {
      const index = FENS.indexOf(fen);
      calls.push({ index, multiPv: limits.multiPv ?? 1 });
      const white = fen.split(' ')[1] === 'w';
      const best = white ? ['a2a3', 'h2h3', 'b2b3'] : ['a7a6', 'h7h6', 'b7b6'];
      const value = index === 3 ? 500 : index === 4 ? -500 : 0;
      const lines = best.slice(0, limits.multiPv ?? 1).map((m, i) => ({ multipv: i + 1, score: cp(value - i * 10), pv: [m], depth: 10 }));
      return { lines, bestMove: lines[0].pv[0], depth: 10, nodes: 1000, nps: 1000, timeMs: 1 };
    },
  };
  return { engine, calls };
}

describe('two-pass analysis', () => {
  it('searches every position with 1 line, then only the marked move again with 3 lines', async () => {
    const { engine, calls } = scriptedEngine();
    const analysis = await analyseGame({ engine, moves: MOVES, settings: SETTINGS });
    expect(calls.filter((c) => c.multiPv === 1).map((c) => c.index)).toEqual([0, 1, 2, 3, 4]);
    expect(calls.filter((c) => c.multiPv === 3)).toEqual([{ index: 2, multiPv: 3 }]);
    expect(isComplete(analysis)).toBe(true);
    expect(secondPassPositions(analysis)).toEqual([2]);

    const report = buildReport(analysis);
    const nf3 = report.moves[2];
    expect(nf3.judgement).toBe('Blunder');
    expect(nf3.alternatives.map((a) => a.uci)).toEqual(['a2a3', 'h2h3', 'b2b3']);
    // Unmarked moves only have the first pass's best move.
    expect(report.moves[0].alternatives).toHaveLength(1);
  });

  it('the second pass never changes a mark or a score', async () => {
    const { engine } = scriptedEngine();
    const full = await analyseGame({ engine, moves: MOVES, settings: SETTINGS });
    const onePass = await analyseGame({ engine, moves: MOVES, settings: { ...SETTINGS, alternatives: 1 } });
    const a = buildReport(full);
    const b = buildReport(onePass);
    expect(a.moves.map((m) => m.judgement)).toEqual(b.moves.map((m) => m.judgement));
    expect(a.accuracy).toEqual(b.accuracy);
    expect(a.whiteWin).toEqual(b.whiteWin);
  });

  it('carries on in the second pass after an interruption', async () => {
    const { engine, calls } = scriptedEngine();
    let saved: StoredAnalysis | undefined;
    let n = 0;
    const partial = await analyseGame({
      engine,
      moves: MOVES,
      settings: SETTINGS,
      save: async (x) => {
        saved = structuredClone(x);
      },
      shouldStop: () => ++n > 5, // stops after the first pass
    });
    expect(isComplete(partial)).toBe(false);
    calls.length = 0;
    const done = await analyseGame({ engine, moves: MOVES, settings: SETTINGS, existing: saved });
    expect(isComplete(done)).toBe(true);
    expect(calls).toEqual([{ index: 2, multiPv: 3 }]);
  });

  it('does not reuse an analysis made with the old one-pass method', async () => {
    const { engine } = scriptedEngine();
    const current = await analyseGame({ engine, moves: MOVES, settings: SETTINGS });
    const old = { ...current, version: 1 };
    expect(isUsable(old, MOVES, 'script-1')).toBe(false);
    expect(isUsable(current, MOVES, 'script-1')).toBe(true);
  });
});
