/**
 * Analysis during the game: positions are searched as they appear, a take-back
 * only discards the positions after it, and nothing runs twice.
 */
import { describe, expect, it } from 'vitest';
import type { Engine, EngineResult, SearchLimits } from '../../src/engine/types';
import { cp } from '../../src/core/lichess/score';
import { analyseGame, carryOver, firstPassDone, isComplete, positionsOf, type StoredAnalysis } from '../../src/core/review/analysis';
import { BackgroundAnalyser } from '../../src/core/review/background';

function scripted() {
  const searched: string[] = [];
  let created = 0;
  const engine: Engine = {
    info: { name: 'script', id: 'script-1' },
    newGame: async () => undefined,
    stop: () => undefined,
    dispose: () => undefined,
    analyse: async (fen: string, limits: SearchLimits): Promise<EngineResult> => {
      searched.push(`${fen}|${limits.multiPv ?? 1}`);
      await new Promise((r) => setTimeout(r, 1));
      const white = fen.split(' ')[1] === 'w';
      const best = white ? ['a2a3', 'h2h3', 'b2b3'] : ['a7a6', 'h7h6', 'b7b6'];
      const lines = best.slice(0, limits.multiPv ?? 1).map((m, i) => ({ multipv: i + 1, score: cp(-i * 10), pv: [m], depth: 10 }));
      return { lines, bestMove: lines[0].pv[0], depth: 10, nodes: 1000, nps: 1000, timeMs: 1 };
    },
  };
  return { engine, searched, createEngine: async () => (created++, engine), created: () => created };
}

const SETTINGS = { nodes: 1000, multiPv: 1, alternatives: 3 };

describe('carryOver', () => {
  it('keeps the positions before the first changed move', async () => {
    const { engine } = scripted();
    const a = await analyseGame({ engine, moves: ['e4', 'e5', 'Nf3'], settings: SETTINGS });
    const b = carryOver(a, ['e4', 'e5', 'Bc4', 'Nc6'], 'script-1')!;
    expect(b.moves).toEqual(['e4', 'e5', 'Bc4', 'Nc6']);
    expect(b.positions.map((p) => p !== null)).toEqual([true, true, true, false, false]);
    expect(b.completedAt).toBeUndefined();
    expect(carryOver(a, ['d4'], 'other-engine')).toBeUndefined();
  });

  it('a review after a take-back only searches the new positions', async () => {
    const { engine, searched } = scripted();
    const a = await analyseGame({ engine, moves: ['e4', 'e5', 'Nf3'], settings: SETTINGS, firstPassOnly: true });
    searched.length = 0;
    await analyseGame({ engine, moves: ['e4', 'e5', 'Bc4'], existing: a, settings: SETTINGS, firstPassOnly: true });
    expect(searched).toEqual([`${positionsOf(['e4', 'e5', 'Bc4'])[3]}|1`]);
  });
});

describe('BackgroundAnalyser', () => {
  function setup() {
    const s = scripted();
    let stored: StoredAnalysis | undefined;
    let completed: StoredAnalysis | undefined;
    const analyser = new BackgroundAnalyser({
      createEngine: s.createEngine,
      load: async () => stored,
      save: async (a) => {
        stored = structuredClone(a);
      },
      onComplete: (a) => (completed = a),
    });
    return { ...s, analyser, stored: () => stored, completed: () => completed };
  }

  it('analyses each move as it is played, then finishes the review when the game ends', async () => {
    const t = setup();
    const moves: string[] = [];
    for (const m of ['e4', 'e5', 'Nf3', 'Nc6']) {
      moves.push(m);
      t.analyser.update(moves, false);
    }
    await t.analyser.idle();
    expect(firstPassDone(t.stored()!)).toBe(true);
    expect(t.searched.every((x) => x.endsWith('|1'))).toBe(true);
    // No position searched twice.
    expect(new Set(t.searched).size).toBe(t.searched.length);
    expect(t.completed()).toBeUndefined();

    t.analyser.update(moves, true);
    await t.analyser.idle();
    expect(isComplete(t.completed()!)).toBe(true);
    expect(t.created()).toBe(1);
  });

  it('a take-back throws away only the positions after it', async () => {
    const t = setup();
    t.analyser.update(['e4', 'e5', 'Nf3'], false);
    await t.analyser.idle();
    t.searched.length = 0;
    t.analyser.update(['e4', 'e5'], false);
    t.analyser.update(['e4', 'e5', 'Bc4'], false);
    await t.analyser.idle();
    expect(t.searched).toEqual([`${positionsOf(['e4', 'e5', 'Bc4'])[3]}|1`]);
    expect(t.stored()!.moves).toEqual(['e4', 'e5', 'Bc4']);
  });

  it('does not load the engine when the analysis is already complete', async () => {
    const t = setup();
    t.analyser.update(['e4', 'e5'], true);
    await t.analyser.idle();
    const s2 = scripted();
    const again = new BackgroundAnalyser({ createEngine: s2.createEngine, load: async () => t.stored(), save: async () => undefined });
    again.update(['e4', 'e5'], true);
    await again.idle();
    expect(s2.created()).toBe(0);
  });

  it('stops saving once closed', async () => {
    const t = setup();
    t.analyser.update(['e4', 'e5', 'Nf3', 'Nc6'], false);
    t.analyser.close();
    await t.analyser.idle();
    expect(t.stored()?.positions.filter(Boolean).length ?? 0).toBeLessThan(5);
  });
});
