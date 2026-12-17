import { afterAll, describe, expect, it } from 'vitest';
import { analyseGame, isComplete, secondPassPositions, type StoredAnalysis } from '../../src/core/review/analysis';
import { beingMated, buildReport, decidedMoves } from '../../src/core/review/report';
import { nodeStockfish } from '../helpers/nodeEngine';

const engine = nodeStockfish();
afterAll(() => engine.dispose());

const SETTINGS = { nodes: 60_000, multiPv: 1, alternatives: 3 };
const SCHOLARS_MATE = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'];

describe('game review with the real engine', () => {
  it('analyses every position and marks the move that allowed mate as a blunder', async () => {
    const analysis = await analyseGame({ engine, moves: SCHOLARS_MATE, settings: SETTINGS });
    expect(isComplete(analysis)).toBe(true);
    const report = buildReport(analysis);

    const nf6 = report.moves[5];
    expect(nf6.san).toBe('Nf6');
    expect(nf6.judgement).toBe('Blunder');
    expect(nf6.mateSequence).toBe('MateCreated');
    expect(nf6.best?.san).toMatch(/g6|Qe7|Qf6/);
    expect(nf6.alternatives.length).toBe(3);
    expect(nf6.replyLine[0]).toBe('Qxf7#');

    const mate = report.moves[6];
    expect(mate.playedWasBest).toBe(true);
    expect(mate.judgement).toBeNull();
    // Lichess counts a mate as +10 pawns, which is 97.5% (not 100%).
    expect(report.whiteWin.at(-1)).toBeGreaterThan(97);
    expect(report.counts.black.Blunder).toBe(1);
    expect(report.turningPoints).toContain(6);
  }, 60_000);

  it('carries on where an interrupted review stopped', async () => {
    let saved: StoredAnalysis | undefined;
    let calls = 0;
    const partial = await analyseGame({
      engine,
      moves: SCHOLARS_MATE,
      settings: SETTINGS,
      save: async (a) => {
        saved = structuredClone(a);
      },
      shouldStop: () => ++calls > 4,
    });
    expect(isComplete(partial)).toBe(false);
    const before = saved!.positions.filter(Boolean).length;
    expect(before).toBe(4);

    let analysedAgain = 0;
    const counting = { ...engine, info: engine.info, analyse: (...args: Parameters<typeof engine.analyse>) => { analysedAgain++; return engine.analyse(...args); } };
    const finished = await analyseGame({ engine: counting, moves: SCHOLARS_MATE, settings: SETTINGS, existing: saved });
    expect(isComplete(finished)).toBe(true);
    // 8 positions: 4 already done, the final checkmate needs no engine, so 3 first-pass searches remain,
    // plus one second-pass search (3 lines) for each marked move.
    const marked = secondPassPositions(finished).length;
    expect(marked).toBeGreaterThan(0);
    expect(analysedAgain).toBe(3 + marked);
  }, 60_000);

  it('starts over when the game has changed since it was analysed', async () => {
    const first = await analyseGame({ engine, moves: ['e4', 'e5'], settings: SETTINGS });
    const second = await analyseGame({ engine, moves: ['e4', 'c5'], settings: SETTINGS, existing: first });
    expect(second.moves).toEqual(['e4', 'c5']);
    expect(second.positions[2]).not.toEqual(first.positions[2]);
  }, 60_000);
});

describe('phase accuracy leaves out moves made while being mated', () => {
  it('flags only the side that is being mated', () => {

    const m = (color: 'white' | 'black', mateValue: number) => ({ color, scoreBefore: { kind: 'mate', mate: mateValue } }) as never;
    expect(beingMated(m('white', -3))).toBe(true);
    expect(beingMated(m('black', -3))).toBe(false);
    expect(beingMated(m('black', 2))).toBe(true);
  });
});

describe('a decided game counts for both players', () => {
  it('counts a game as decided only from a forced mate that is never missed again', () => {
    const at = (kind: 'cp' | 'mate') => ({ scoreBefore: kind === 'cp' ? { kind, cp: 300 } : { kind, mate: 2 } }) as never;
    expect(decidedMoves([at('cp'), at('mate'), at('cp'), at('mate'), at('mate')])).toEqual([false, false, false, true, true]);
  });
});
