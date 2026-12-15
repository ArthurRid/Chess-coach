/**
 * Accuracy, exactly as Lichess computes it.
 *
 * Ported from lila (AGPL-3.0): modules/analyse/src/main/AccuracyPercent.scala
 * and scalalib (MIT): Maths.scala. Rewritten in TypeScript; see THIRD_PARTY_NOTICES.md.
 * https://github.com/lichess-org/lila
 */
import { forceAsCp, pov, type Color, type WhiteScore } from './score';
import { winPercentFromCp, winPercentFromScore } from './winPercent';

/** Accuracy (0..100) of one move, from the mover's win% before and after it. */
export function moveAccuracy(winPercentBefore: number, winPercentAfter: number): number {
  if (winPercentAfter >= winPercentBefore) return 100;
  const winDiff = winPercentBefore - winPercentAfter;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * winDiff) + -3.166924740191411;
  // "uncertainty bonus (due to imperfect analysis)"
  return Math.max(0, Math.min(100, raw + 1));
}

/**
 * Per-move accuracies for one player.
 * `evals` holds the White-relative score of every position, starting with the
 * position before the first move (Lichess's `infosWithInitial`).
 */
export function moveAccuracies(
  evals: ReadonlyArray<WhiteScore | null>,
  player: Color,
  startColor: Color = 'white',
): Array<number> {
  const aligned = player === startColor ? evals : evals.slice(1);
  const result: number[] = [];
  for (let i = 0; i + 1 < aligned.length; i += 2) {
    const before = aligned[i];
    const after = aligned[i + 1];
    if (before && after) {
      result.push(moveAccuracy(winPercentFromScore(pov(before, player)), winPercentFromScore(pov(after, player))));
    }
  }
  return result;
}

export function mean(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function harmonicMean(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  return values.length / values.reduce((acc, v) => acc + 1 / Math.max(1, v), 0);
}

export function weightedMean(pairs: ReadonlyArray<readonly [number, number]>): number | null {
  if (pairs.length === 0) return null;
  let sum = 0;
  let weights = 0;
  for (const [value, weight] of pairs) {
    sum += value * weight;
    weights += weight;
  }
  return weights !== 0 ? sum / weights : null;
}

/** Population standard deviation. */
export function standardDeviation(values: ReadonlyArray<number>): number | null {
  const m = mean(values);
  if (m === null) return null;
  return Math.sqrt(values.reduce((sum, x) => sum + (x - m) ** 2, 0) / values.length);
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Scala's `List.sliding(size)`: a list shorter than `size` gives one window. */
function sliding<T>(list: ReadonlyArray<T>, size: number): T[][] {
  if (list.length <= size) return list.length === 0 ? [] : [list.slice()];
  const windows: T[][] = [];
  for (let i = 0; i + size <= list.length; i++) windows.push(list.slice(i, i + size));
  return windows;
}

export interface GameAccuracy {
  white: number | null;
  black: number | null;
}

/**
 * Whole-game accuracy per player: the mean of a volatility-weighted mean and a
 * harmonic mean of move accuracies (Lichess's `gameAccuracy`).
 * `evals` starts with the position before the first move.
 */
export function gameAccuracy(evals: ReadonlyArray<WhiteScore | null>, startColor: Color = 'white'): GameAccuracy {
  const winPercents = evals.map((e) => (e ? winPercentFromCp(forceAsCp(e)) : null));
  const windowSize = clamp(Math.trunc((evals.length - 1) / 10), 2, 8);

  const leading = Math.min(windowSize, winPercents.length) - 2;
  const windows: Array<Array<number | null>> = [];
  for (let i = 0; i < leading; i++) windows.push(winPercents.slice(0, windowSize));
  windows.push(...sliding(winPercents, windowSize));

  const weights = windows.map((w) => {
    if (w.some((v) => v === null)) return null;
    const sd = standardDeviation(w as number[]);
    return sd === null ? null : clamp(sd, 0.5, 12);
  });

  const pairs = sliding(winPercents, 2);
  const byColor: Record<Color, { weighted: Array<[number, number]>; plain: number[] }> = {
    white: { weighted: [], plain: [] },
    black: { weighted: [], plain: [] },
  };
  const count = Math.min(pairs.length, weights.length);
  for (let i = 0; i < count; i++) {
    const pair = pairs[i];
    const weight = weights[i];
    if (pair.length !== 2) continue;
    const [prev, next] = pair;
    const color: Color = (i % 2 === 0) === (startColor === 'white') ? 'white' : 'black';
    if (prev === null || next === null || weight === null) continue;
    const accuracy = color === 'white' ? moveAccuracy(prev, next) : moveAccuracy(next, prev);
    byColor[color].weighted.push([accuracy, weight]);
    byColor[color].plain.push(accuracy);
  }

  const forColor = (color: Color): number | null => {
    const weighted = weightedMean(byColor[color].weighted);
    const harmonic = harmonicMean(byColor[color].plain);
    return weighted === null || harmonic === null ? null : (weighted + harmonic) / 2;
  };
  return { white: forColor('white'), black: forColor('black') };
}

/**
 * Accuracy per game phase (Lichess's `phaseAccuracies`): the game-accuracy
 * calculation run on the positions of each phase. Returns nothing when the game
 * never reached a middlegame, as Lichess does.
 */
export function phaseAccuracies(
  evals: ReadonlyArray<WhiteScore | null>,
  division: { middle: number | null; end: number | null },
): Record<Color, Partial<Record<'opening' | 'middlegame' | 'endgame', number>>> {
  const result: Record<Color, Partial<Record<'opening' | 'middlegame' | 'endgame', number>>> = {
    white: {},
    black: {},
  };
  const middle = division.middle;
  if (middle === null) return result;
  const phaseOf = (ply: number) =>
    ply < middle ? 'opening' : division.end !== null && division.end <= ply ? 'endgame' : 'middlegame';
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const plies: number[] = [];
    evals.forEach((_, ply) => {
      if (phaseOf(ply) === phase || phaseOf(ply + 1) === phase) plies.push(ply);
    });
    if (plies.length === 0) continue;
    const startColor: Color = plies[0] % 2 === 0 ? 'white' : 'black';
    const accuracy = gameAccuracy(plies.map((p) => evals[p]), startColor);
    if (accuracy.white !== null) result.white[phase] = accuracy.white;
    if (accuracy.black !== null) result.black[phase] = accuracy.black;
  }
  return result;
}
