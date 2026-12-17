/**
 * Coach accuracy (version 2), shown in the app.
 *
 * Unlike the Lichess accuracy in `src/core/lichess/`, which stays exactly as Lichess
 * computes it, this measures each move with rating-aware expected points, plus an
 * objective part so that bad moves keep counting in games that are already decided.
 * The maths is described in docs/ACCURACY_V2.md.
 */
import { Chess } from 'chess.js';
import type { Color, Score, WhiteScore } from '../lichess/score';

/** Scores are capped at this many pawns; a forced mate is worth more, and more the shorter it is. */
export const PAWN_CAP = 20;
/** Each move closer to mate adds this many pawns (mate in 25 or more = PAWN_CAP + MATE_STEP). */
export const MATE_STEP = 0.5;
/** The objective part is judged on the curve of a strong club player, whatever the mover's rating. */
export const OBJECTIVE_RATING = 2100;
/** The objective part counts fully up to +2 pawns for the mover and falls to OBJECTIVE_WINNING_WEIGHT from +6. */
export const OBJECTIVE_FULL_UNTIL = 2;
export const OBJECTIVE_ZERO_FROM = 6;
/** In clearly won positions, giving back part of the lead (or a forced mate) still counts at this weight. */
export const OBJECTIVE_WINNING_WEIGHT = 0.5;
/** A move that leaves the mover at least this many pawns ahead is at worst a mistake, never a blunder. */
export const STILL_WINNING = 5;
export const STILL_WINNING_MAX_LOSS = 0.2;
/** Losses beyond a queen's worth add nothing more to the objective part. */
export const OBJECTIVE_PAWN_CAP = 9;

/**
 * Expected-points curves by the mover's rating, fitted on 4.3 million positions from
 * Lichess rated blitz and rapid games (June 2025, CC0 database), with the engine score
 * Lichess stored for each position: EP = 1 / (1 + e^-(slope * saturation * tanh(s / saturation))).
 */
export const EP_BANDS: ReadonlyArray<{ from: number; to: number; slope: number; saturation: number }> = [
  { from: 0, to: 1000, slope: 0.1922, saturation: 19.799 },
  { from: 1000, to: 1200, slope: 0.2406, saturation: 15.417 },
  { from: 1200, to: 1400, slope: 0.2629, saturation: 12.774 },
  { from: 1400, to: 1600, slope: 0.2781, saturation: 13.788 },
  { from: 1600, to: 1800, slope: 0.3058, saturation: 12.151 },
  { from: 1800, to: 2000, slope: 0.3315, saturation: 10.806 },
  { from: 2000, to: 2200, slope: 0.3424, saturation: 9.773 },
  { from: 2200, to: 2500, slope: 0.3647, saturation: 7.827 },
  { from: 2500, to: 3500, slope: 0.4022, saturation: 6.076 },
];

export interface V2Settings {
  /** Mover's rating on the Lichess scale. */
  rating: number;
  /** How fast accuracy falls with lost expected points: A = 100 * e^(-k * L). */
  k: number;
  /** Power of the mean that combines move accuracies into the game accuracy. 0 = geometric. */
  p: number;
  /** Use max(practical, objective) for move classes (true) or practical loss only (false). */
  classifyOnCombined: boolean;
}

/** k and p were fitted on half of 160 reviewed Chess.com games and checked on the other half (5 random splits all chose these). */
export const DEFAULT_V2: V2Settings = { rating: 1500, k: 8, p: 0.5, classifyOnCombined: true };

export type V2Class = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'forced';

/** The curve for one rating: interpolated between band centres. */
function curve(rating: number): { slope: number; saturation: number } {
  const centres = EP_BANDS.map((b) => ({ r: b.from === 0 ? 900 : b.to === 3500 ? 2600 : (b.from + b.to) / 2, b }));
  if (rating <= centres[0].r) return centres[0].b;
  for (let i = 1; i < centres.length; i++) {
    if (rating <= centres[i].r) {
      const t = (rating - centres[i - 1].r) / (centres[i].r - centres[i - 1].r);
      const a = centres[i - 1].b;
      const b = centres[i].b;
      return { slope: a.slope + t * (b.slope - a.slope), saturation: a.saturation + t * (b.saturation - a.saturation) };
    }
  }
  return centres[centres.length - 1].b;
}

/** Score in pawns from one side's point of view, capped. A shorter mate is always better. */
export function pawns(score: Score): number {
  switch (score.kind) {
    case 'cp':
      return Math.max(-PAWN_CAP, Math.min(PAWN_CAP, score.cp / 100));
    case 'mate': {
      if (score.mate === 0) return -(PAWN_CAP + 26 * MATE_STEP);
      const value = PAWN_CAP + MATE_STEP * (26 - Math.min(Math.abs(score.mate), 25));
      return score.mate > 0 ? value : -value;
    }
    case 'mateGiven':
      return PAWN_CAP + 26 * MATE_STEP;
  }
}

function forSide(score: WhiteScore, side: Color): number {
  const p = pawns(score);
  return side === 'white' ? p : -p;
}

/** Expected points (0..1) for a player of this rating in a position worth `s` pawns to them. */
export function expectedPoints(s: number, rating: number): number {
  const { slope, saturation } = curve(rating);
  return 1 / (1 + Math.exp(-slope * saturation * Math.tanh(s / saturation)));
}

export interface V2Move {
  ply: number;
  color: Color;
  /** Pawns given away compared with the best move (0 or more). */
  pawnsLost: number;
  /** Lost expected points at the player's level. */
  practical: number;
  /** What the same pawns would cost if the game were level. */
  objective: number;
  /** max(practical, objective). */
  loss: number;
  cls: V2Class;
  accuracy: number;
}

export interface V2Input {
  ply: number;
  color: Color;
  fenBefore: string;
  scoreBefore: WhiteScore;
  scoreAfter: WhiteScore;
  playedWasBest: boolean;
}

const THRESHOLDS: ReadonlyArray<[number, V2Class]> = [
  [0.02, 'excellent'],
  [0.05, 'good'],
  [0.1, 'inaccuracy'],
  [0.2, 'mistake'],
];

export function classify(loss: number, playedWasBest: boolean, pawnsLost = 0): V2Class {
  if (playedWasBest || (loss <= 0.001 && pawnsLost <= 0.1)) return 'best';
  for (const [limit, cls] of THRESHOLDS) if (loss <= limit) return cls;
  return 'blunder';
}

export function judgeMoveV2(m: V2Input, settings: V2Settings = DEFAULT_V2): V2Move {
  const forced = new Chess(m.fenBefore).moves().length === 1;
  // The engine's own move loses nothing: any change in score is search noise, not a mistake.
  if (m.playedWasBest) {
    return { ply: m.ply, color: m.color, pawnsLost: 0, practical: 0, objective: 0, loss: 0, cls: forced ? 'forced' : 'best', accuracy: 100 };
  }
  const s0 = forSide(m.scoreBefore, m.color);
  const s1 = forSide(m.scoreAfter, m.color);
  const pawnsLost = Math.max(0, s0 - s1);
  const practical = Math.max(0, expectedPoints(s0, settings.rating) - expectedPoints(s1, settings.rating));
  // The objective part weighs less when the mover is clearly winning (big scores are the
  // least precise), but never nothing: giving back half a winning lead still counts.
  const fade = Math.max(
    OBJECTIVE_WINNING_WEIGHT,
    s0 <= OBJECTIVE_FULL_UNTIL ? 1 : s0 >= OBJECTIVE_ZERO_FROM ? 0 : (OBJECTIVE_ZERO_FROM - s0) / (OBJECTIVE_ZERO_FROM - OBJECTIVE_FULL_UNTIL),
  );
  // For the losing side mates count as the cap, so being mated faster in a lost position is
  // not an extra loss. For the winning side they keep their value, so a missed mate counts.
  const capped = (x: number) => (s0 > 0 ? x : Math.max(-PAWN_CAP, Math.min(PAWN_CAP, x)));
  const d = Math.min(Math.max(0, capped(s0) - capped(s1)), OBJECTIVE_PAWN_CAP);
  const objective = fade * (expectedPoints(0, OBJECTIVE_RATING) - expectedPoints(-d, OBJECTIVE_RATING));
  let loss = Math.max(practical, objective);
  // Still far ahead after the move: a slower win is at worst a mistake.
  if (s0 > 0 && s1 >= STILL_WINNING) loss = Math.min(loss, STILL_WINNING_MAX_LOSS);
  const cls: V2Class = forced ? 'forced' : classify(settings.classifyOnCombined ? loss : practical, m.playedWasBest, pawnsLost);
  return { ply: m.ply, color: m.color, pawnsLost, practical, objective, loss, cls, accuracy: 100 * Math.exp(-settings.k * loss) };
}

/** Power mean of move accuracies; p = 0 is the geometric mean. Forced moves are left out. */
export function gameAccuracyV2(moves: ReadonlyArray<V2Move>, p: number): number | null {
  const values = moves.filter((m) => m.cls !== 'forced').map((m) => Math.max(0.5, m.accuracy));
  if (values.length === 0) return null;
  if (p === 0) return Math.exp(values.reduce((a, v) => a + Math.log(v), 0) / values.length);
  return (values.reduce((a, v) => a + v ** p, 0) / values.length) ** (1 / p);
}
