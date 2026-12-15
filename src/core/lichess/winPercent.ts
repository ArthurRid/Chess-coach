/**
 * Winning chances, exactly as Lichess computes them.
 *
 * Ported from scalachess (MIT): core/src/main/scala/eval.scala, object WinPercent.
 * The multiplier comes from https://github.com/lichess-org/lila/pull/11148
 */
import { CP_CEILING, ceiled, type Score } from './score';

const MULTIPLIER = -0.00368208;

/** Winning chances on a -1..+1 scale for a centipawn score (not ceiled). */
export function winningChances(centipawns: number): number {
  const value = 2 / (1 + Math.exp(MULTIPLIER * centipawns)) - 1;
  return Math.max(-1, Math.min(1, value));
}

/** Win percentage (0..100) for a centipawn score; the score is ceiled to +/-1000 first. */
export function winPercentFromCp(centipawns: number): number {
  return 50 + 50 * winningChances(ceiled(centipawns));
}

/** Win percentage for any score: a mate counts as +/-1000 centipawns. */
export function winPercentFromScore(score: Score): number {
  switch (score.kind) {
    case 'cp':
      return winPercentFromCp(score.cp);
    case 'mate':
      return winPercentFromCp(score.mate > 0 ? CP_CEILING : -CP_CEILING);
    case 'mateGiven':
      return winPercentFromCp(CP_CEILING);
  }
}
