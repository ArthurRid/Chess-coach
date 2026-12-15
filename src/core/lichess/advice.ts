/**
 * Inaccuracy / mistake / blunder judgements, exactly as Lichess makes them.
 *
 * Ported from lila (AGPL-3.0): modules/tree/src/main/Advice.scala and the rule in
 * modules/fishnet/src/main/AnalysisBuilder.scala that only judges a move when the
 * engine preferred a different move. Rewritten in TypeScript; see THIRD_PARTY_NOTICES.md.
 */
import { pov, type Color, type Score, type WhiteScore } from './score';
import { winningChances } from './winPercent';

export type Judgement = 'Inaccuracy' | 'Mistake' | 'Blunder';

export type MateSequence = 'MateCreated' | 'MateLost';

export interface Advice {
  judgement: Judgement;
  /** Set when the judgement is about a forced mate rather than a centipawn drop. */
  mateSequence?: MateSequence;
}

/** One analysed position, after a move. `ply` counts half-moves from the start (1 = after White's first move). */
export interface PlyEval {
  ply: number;
  /** White-relative score of the position, or null if unknown. */
  eval: WhiteScore | null;
}

/** The side that made the move leading to `ply` (for a game starting with White). */
export function moverOf(ply: number, startColor: Color = 'white'): Color {
  const whiteMoved = (ply - 1) % 2 === 0;
  return whiteMoved === (startColor === 'white') ? 'white' : 'black';
}

const CP_JUDGEMENTS: ReadonlyArray<readonly [number, Judgement]> = [
  [0.3, 'Blunder'],
  [0.2, 'Mistake'],
  [0.1, 'Inaccuracy'],
];

function cpAdvice(prev: WhiteScore, current: WhiteScore, mover: Color): Advice | null {
  if (prev.kind !== 'cp' || current.kind !== 'cp') return null;
  const d = winningChances(current.cp) - winningChances(prev.cp);
  const delta = mover === 'white' ? -d : d;
  const found = CP_JUDGEMENTS.find(([threshold]) => threshold <= delta);
  return found ? { judgement: found[1] } : null;
}

function mateSequence(prev: Score, next: Score): MateSequence | null {
  const nextIsMated = next.kind === 'mate' && next.mate === 0;
  if (prev.kind === 'cp') {
    if (next.kind === 'mate' && next.mate < 0) return 'MateCreated';
    if (nextIsMated) return 'MateCreated';
    return null;
  }
  if (prev.kind === 'mate' && prev.mate > 0) {
    if (next.kind === 'cp') return 'MateLost';
    if (next.kind === 'mate' && next.mate < 0) return 'MateLost';
    if (nextIsMated) return 'MateLost';
  }
  return null;
}

function mateAdvice(prev: WhiteScore, current: WhiteScore, mover: Color): Advice | null {
  const prevPov = pov(prev, mover);
  const curPov = pov(current, mover);
  const prevCpOrZero = prevPov.kind === 'cp' ? prevPov.cp : 0;
  const curCpOrZero = curPov.kind === 'cp' ? curPov.cp : 0;
  const sequence = mateSequence(prevPov, curPov);
  if (!sequence) return null;
  let judgement: Judgement;
  if (sequence === 'MateCreated') {
    judgement = prevCpOrZero < -999 ? 'Inaccuracy' : prevCpOrZero < -700 ? 'Mistake' : 'Blunder';
  } else {
    judgement = curCpOrZero > 999 ? 'Inaccuracy' : curCpOrZero > 700 ? 'Mistake' : 'Blunder';
  }
  return { judgement, mateSequence: sequence };
}

/**
 * Judge the move that led from `prev` to `current`.
 * `playedWasBest` must be true when the move played is the engine's first choice:
 * Lichess never judges such a move.
 */
export function judgeMove(
  prev: PlyEval,
  current: PlyEval,
  playedWasBest: boolean,
  startColor: Color = 'white',
): Advice | null {
  if (playedWasBest || !prev.eval || !current.eval) return null;
  const mover = moverOf(current.ply, startColor);
  return cpAdvice(prev.eval, current.eval, mover) ?? mateAdvice(prev.eval, current.eval, mover);
}
