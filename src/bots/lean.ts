/**
 * A bot's taste: nudges Maia's probabilities towards the moves it likes. Each move's probability is
 * multiplied by at most 2 and at least 0.5, so the taste changes how a bot plays, not how strong it is
 * (step 2 of the plan measures that).
 */
import type { Chess, Move } from 'chess.js';
import type { MovePrediction } from './maia/encode';
import type { StyleLean } from './types';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const MAX_FACTOR = 2;
export const MIN_FACTOR = 0.5;

export function moveFeatures(m: Move, plies: number): Record<keyof StyleLean, number> {
  const rankFrom = Number(m.from[1]);
  const rankTo = Number(m.to[1]);
  const ahead = m.color === 'w' ? rankTo - rankFrom : rankFrom - rankTo;
  return {
    trade: m.captured && VALUE[m.captured] === VALUE[m.piece] && m.piece !== 'p' ? 1 : 0,
    check: m.san.includes('+') || m.san.includes('#') ? 1 : 0,
    queenEarly: m.piece === 'q' && plies < 24 ? 1 : 0,
    forward: Math.max(0, Math.min(2, ahead)) / 2,
  };
}

/** Maia's moves re-weighted by the bot's taste, adding up to 1 again, most likely first. */
export function applyLean(chess: Chess, moves: MovePrediction[], lean: StyleLean, plies: number): MovePrediction[] {
  const keys = Object.keys(lean) as (keyof StyleLean)[];
  if (keys.length === 0) return moves;
  const verbose = new Map(chess.moves({ verbose: true }).map((m) => [m.from + m.to + (m.promotion ?? ''), m]));
  const weighted = moves.map((p) => {
    const m = verbose.get(p.uci);
    if (!m) return p;
    const f = moveFeatures(m, plies);
    const boost = keys.reduce((sum, k) => sum + (lean[k] ?? 0) * f[k], 0);
    const factor = Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, Math.exp(boost)));
    return { uci: p.uci, probability: p.probability * factor };
  });
  const total = weighted.reduce((a, b) => a + b.probability, 0);
  return weighted.map((p) => ({ uci: p.uci, probability: p.probability / total })).sort((a, b) => b.probability - a.probability);
}
