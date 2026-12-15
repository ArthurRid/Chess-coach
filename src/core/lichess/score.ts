/**
 * Engine scores, modelled exactly like Lichess's `chess.eval.Score`.
 *
 * Ported from scalachess (MIT): core/src/main/scala/eval.scala
 * https://github.com/lichess-org/scalachess
 *
 * A score is always relative to one side ("point of view"). A `mate` of 0 means
 * that side is checkmated; `mateGiven` means that side has delivered mate.
 */
export type Color = 'white' | 'black';

export type Score =
  | { readonly kind: 'cp'; readonly cp: number }
  | { readonly kind: 'mate'; readonly mate: number }
  | { readonly kind: 'mateGiven' };

export const cp = (value: number): Score => ({ kind: 'cp', cp: value });
export const mate = (moves: number): Score => ({ kind: 'mate', mate: moves });
export const mated: Score = mate(0);
export const mateGiven: Score = { kind: 'mateGiven' };

/** Lichess caps centipawn scores at +/-1000 before turning them into winning chances. */
export const CP_CEILING = 1000;

export function invert(score: Score): Score {
  switch (score.kind) {
    case 'cp':
      return cp(-score.cp);
    case 'mate':
      return score.mate === 0 ? mateGiven : mate(-score.mate);
    case 'mateGiven':
      return mated;
  }
}

/**
 * A score from White's point of view (Lichess's `WhiteScore`).
 * Engines report scores for the side to move; use `whiteScoreFromEngine` to convert.
 */
export type WhiteScore = Score & { readonly __white?: never };

export function whiteScoreFromEngine(score: Score, sideToMove: Color): WhiteScore {
  return sideToMove === 'black' ? invert(score) : score;
}

/** View a White-relative score from `color`'s point of view. */
export function pov(score: WhiteScore, color: Color): Score {
  return color === 'black' ? invert(score) : score;
}

export function ceiled(centipawns: number): number {
  return Math.max(-CP_CEILING, Math.min(CP_CEILING, centipawns));
}

const INT_MAX = 2147483647;
const INT_MIN = -2147483648;

/**
 * Lichess's `forceAsCp` (lila modules/tree/src/main/eval.scala): turns mates into
 * huge centipawn values. Only used where the value is ceiled afterwards.
 */
export function forceAsCp(score: Score): number {
  switch (score.kind) {
    case 'cp':
      return score.cp;
    case 'mate':
      return score.mate > 0 ? INT_MAX - score.mate : INT_MIN - score.mate;
    case 'mateGiven':
      return INT_MAX;
  }
}

/** Short human-readable form, e.g. "+0.35", "-2.10", "#3", "#-2". */
export function formatScore(score: Score): string {
  switch (score.kind) {
    case 'cp': {
      const pawns = score.cp / 100;
      return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
    }
    case 'mate':
      return score.mate === 0 ? '#0' : `#${score.mate}`;
    case 'mateGiven':
      return '#';
  }
}
