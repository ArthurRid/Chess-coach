import { describe, expect, it } from 'vitest';
import { LineCollector, parseBestMove, parseInfo } from '../../src/engine/uci';

describe('UCI parsing', () => {
  it('reads a centipawn info line with a principal variation', () => {
    const info = parseInfo('info depth 18 seldepth 24 multipv 2 score cp -35 nodes 812345 nps 450000 hashfull 120 time 1805 pv e7e5 g1f3 b8c6');
    expect(info).toEqual({
      depth: 18,
      multipv: 2,
      score: { kind: 'cp', cp: -35 },
      nodes: 812345,
      nps: 450000,
      timeMs: 1805,
      pv: ['e7e5', 'g1f3', 'b8c6'],
    });
  });

  it('reads mate scores and bounds', () => {
    expect(parseInfo('info depth 12 score mate -3 pv a1a2')?.score).toEqual({ kind: 'mate', mate: -3 });
    expect(parseInfo('info depth 12 score cp 50 lowerbound nodes 10 pv a1a2')?.bound).toBe('lower');
  });

  it('ignores info strings and non-info lines', () => {
    expect(parseInfo('info string NNUE evaluation using nn-61e7af4bb97d.nnue')).toBeNull();
    expect(parseInfo('readyok')).toBeNull();
  });

  it('reads bestmove, including "(none)" in a finished game', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('bestmove (none)')).toBeNull();
    expect(parseBestMove('info depth 1')).toBeUndefined();
  });

  it('keeps the latest exact line per multipv slot and skips bound scores', () => {
    const c = new LineCollector();
    c.push(parseInfo('info depth 10 multipv 1 score cp 20 nodes 100 pv e2e4')!);
    c.push(parseInfo('info depth 10 multipv 2 score cp 10 nodes 120 pv d2d4')!);
    c.push(parseInfo('info depth 11 multipv 1 score cp 90 lowerbound nodes 150 pv e2e4')!);
    c.push(parseInfo('info depth 11 multipv 1 score cp 25 nodes 200 pv e2e4 e7e5')!);
    expect(c.result().map((l) => [l.multipv, l.depth, l.pv.join(' ')])).toEqual([
      [1, 11, 'e2e4 e7e5'],
      [2, 10, 'd2d4'],
    ]);
    expect(c.nodes).toBe(200);
  });
});
