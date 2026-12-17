import { describe, expect, it } from 'vitest';
import { classify, expectedPoints, gameAccuracyV2, judgeMoveV2, pawns } from '../src/core/accuracy2';
import { cp, mate, mateGiven, type Score } from '../src/core/lichess/score';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const move = (before: number, after: number, best = false) =>
  judgeMoveV2({ ply: 1, color: 'white', fenBefore: START, scoreBefore: cp(before), scoreAfter: cp(after), playedWasBest: best }, { rating: 1000, k: 8, p: 1, classifyOnCombined: true });

describe('coach accuracy v2', () => {
  it('expected points rise with the score and are 0.5 at equality', () => {
    expect(expectedPoints(0, 1000)).toBeCloseTo(0.5, 6);
    expect(expectedPoints(3, 1000)).toBeGreaterThan(expectedPoints(1, 1000));
    // A beginner converts +5 far less often than a master.
    expect(expectedPoints(5, 900)).toBeLessThan(expectedPoints(5, 2600));
  });
  it('a shorter mate is always worth more than a longer one and than any capped score', () => {
    expect(pawns(mate(2))).toBeGreaterThan(pawns(mate(10)));
    expect(pawns(mate(25))).toBeGreaterThan(pawns(cp(5000)));
  });
  it('still punishes giving away a rook in a lost position', () => {
    const lost = move(-1200, -1700);
    const level = move(0, -500);
    expect(lost.objective).toBeCloseTo(level.objective, 6);
    expect(lost.cls).toBe('blunder');
  });
  it('does not call a slower win a blunder', () => {
    expect(move(1200, 800).cls).not.toBe('blunder');
  });
  it('a best move scores 100 and is Best', () => {
    const m = move(30, 30, true);
    expect(m.accuracy).toBe(100);
    expect(m.cls).toBe('best');
  });
  it('uses the published thresholds', () => {
    expect(classify(0.015, false)).toBe('excellent');
    expect(classify(0.04, false)).toBe('good');
    expect(classify(0.08, false)).toBe('inaccuracy');
    expect(classify(0.15, false)).toBe('mistake');
    expect(classify(0.25, false)).toBe('blunder');
  });
  it('game accuracy: one blunder pulls a power mean below the plain mean', () => {
    const ms = [move(0, 0, true), move(0, 0, true), move(0, -600)];
    expect(gameAccuracyV2(ms, 0)!).toBeLessThan(gameAccuracyV2(ms, 1)!);
  });
});

describe('coach accuracy v2 matches the reference calculation used for fitting', () => {
  // Expected values from the Python script that fitted k and p (scripts not shipped); same inputs.
  const cases: Record<string, { white: number; black: number; ws: number[] }> = {
    level: { white: 87.79653952293718, black: 76.1021015962646, ws: [0.3, 0.2, 0.4, -0.6, -0.5, -0.5, -2.5, -2.4, 1.0, 0.9, 0.9] },
    lost: { white: 96.50145228544679, black: 100.0, ws: [-6, -6.2, -9, -9.1, -14, -13.5, -25, -24, -1004, -1003, -1002] },
    won: { white: 94.00062765018254, black: 24.175135992162033, ws: [4, 4.1, 8, 7.9, 12, 11, 1003, 1002, 1001, 1000] },
  };
  // 1000 + N: White mates in N; -1000 - N: Black mates in N; 1000 itself: White has mated; -1000: White is mated.
  const score = (v: number): Score => (v === 1000 ? mateGiven : Math.abs(v) >= 1000 ? mate(v > 0 ? v - 1000 : v + 1000) : cp(Math.round(v * 100)));
  for (const [name, c] of Object.entries(cases)) {
    it(name, () => {
      const settings = { rating: 1200, k: 7, p: 0.5, classifyOnCombined: true };
      const moves = c.ws.slice(0, -1).map((v, i) =>
        judgeMoveV2({ ply: i + 1, color: i % 2 === 0 ? 'white' : 'black', fenBefore: START, scoreBefore: score(v), scoreAfter: score(c.ws[i + 1]), playedWasBest: false }, settings),
      );
      expect(gameAccuracyV2(moves.filter((m) => m.color === 'white'), 0.5)!).toBeCloseTo(c.white, 6);
      expect(gameAccuracyV2(moves.filter((m) => m.color === 'black'), 0.5)!).toBeCloseTo(c.black, 6);
    });
  }
});

describe('coach accuracy v2 in won positions', () => {
  const judge = (before: Score, after: Score) =>
    judgeMoveV2({ ply: 1, color: 'white', fenBefore: START, scoreBefore: before, scoreAfter: after, playedWasBest: false });
  it('a missed mate in one still counts, but is not a blunder while far ahead', () => {
    const m = judge(mate(1), mate(5));
    expect(['inaccuracy', 'mistake']).toContain(m.cls);
    expect(m.accuracy).toBeLessThan(80);
  });
  it('giving back half of a big lead counts', () => {
    expect(judge(cp(1480), cp(830)).accuracy).toBeLessThan(50);
  });
  it('a non-engine move that gives up pawns is never called Best', () => {
    expect(judge(cp(1800), cp(1750)).cls).not.toBe('best');
  });
});

describe('coach accuracy v2: the engine move is never penalised', () => {
  it('scores 100 even when the score drifts down', () => {
    const m = judgeMoveV2({ ply: 1, color: 'white', fenBefore: START, scoreBefore: cp(-860), scoreAfter: cp(-1530), playedWasBest: true });
    expect(m.accuracy).toBe(100);
    expect(m.cls).toBe('best');
  });
});
