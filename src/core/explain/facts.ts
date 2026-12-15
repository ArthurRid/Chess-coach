/**
 * Concrete, checkable facts about chess positions and engine lines. Every
 * sentence the explanation cards show is built from one of these facts.
 */
import { Chess, type Square } from 'chess.js';

export type Side = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const NAME: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export const other = (side: Side): Side => (side === 'w' ? 'b' : 'w');

const SQUARES: Square[] = [];
for (const rank of '12345678') for (const file of 'abcdefgh') SQUARES.push(`${file}${rank}` as Square);

export interface HangingPiece {
  square: Square;
  type: PieceType;
  /** The cheapest enemy piece attacking it. */
  attacker: { square: Square; type: PieceType };
  defended: boolean;
}

/**
 * Pieces of `side` that the opponent can win: attacked and undefended, or
 * attacked by a cheaper piece. (A simple static check; the engine line confirms it.)
 */
export function hangingPieces(fen: string, side: Side): HangingPiece[] {
  const chess = new Chess(fen);
  const result: HangingPiece[] = [];
  for (const square of SQUARES) {
    const piece = chess.get(square);
    if (!piece || piece.color !== side || piece.type === 'k') continue;
    const attackers = chess.attackers(square, other(side));
    if (attackers.length === 0) continue;
    const cheapest = attackers
      .map((s) => ({ square: s, type: chess.get(s)!.type as PieceType }))
      .sort((a, b) => VALUE[a.type] - VALUE[b.type])[0];
    const defended = chess.attackers(square, side).length > 0;
    const type = piece.type as PieceType;
    if (!defended || VALUE[cheapest.type] < VALUE[type]) {
      result.push({ square, type, attacker: cheapest, defended });
    }
  }
  return result.sort((a, b) => VALUE[b.type] - VALUE[a.type]);
}

/** The position with the other side to move, as if the side to move passed. Null when that is impossible (in check). */
export function passTurn(fen: string): string | null {
  const chess = new Chess(fen);
  if (chess.inCheck()) return null;
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    const test = new Chess(flipped);
    return test.inCheck() ? null : flipped;
  } catch {
    return null;
  }
}

export interface Threat {
  kind: 'mate' | 'capture';
  /** The threatening move, in SAN. */
  san: string;
  target?: { square: Square; type: PieceType };
}

/** What the side NOT to move would do if it could move again right now. */
export function threatsAgainstSideToMove(fen: string): Threat[] {
  const flipped = passTurn(fen);
  if (!flipped) return [];
  const chess = new Chess(flipped);
  const threats: Threat[] = [];
  for (const move of chess.moves({ verbose: true })) {
    chess.move(move);
    if (chess.isCheckmate()) threats.push({ kind: 'mate', san: move.san });
    chess.undo();
  }
  if (threats.length > 0) return threats;
  const victim = new Chess(fen).turn() as Side;
  for (const h of hangingPieces(fen, victim)) {
    const capture = chess.moves({ verbose: true }).find((m) => m.from === h.attacker.square && m.to === h.square);
    if (capture) threats.push({ kind: 'capture', san: capture.san, target: { square: h.square, type: h.type } });
  }
  return threats;
}

export interface LineOutcome {
  /** Pieces captured by each side along the line. */
  captured: Record<Side, PieceType[]>;
  /** Material balance change for `side` (positive = gained), in pawns. */
  net: (side: Side) => number;
  /** The line ends in checkmate, delivered by this side. */
  mateBy: Side | null;
  /** Number of plies actually played. */
  plies: number;
  /** Index (0-based) of the last capture in the line, or -1. */
  lastCapture: number;
  sans: string[];
}

/** Plays a SAN or UCI line from `fen` and records what each side captures. */
export function playLine(fen: string, line: ReadonlyArray<string>, maxPlies = 10): LineOutcome {
  const chess = new Chess(fen);
  const captured: Record<Side, PieceType[]> = { w: [], b: [] };
  const sans: string[] = [];
  let lastCapture = -1;
  for (const step of line.slice(0, maxPlies)) {
    let move;
    try {
      move = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(step)
        ? chess.move({ from: step.slice(0, 2), to: step.slice(2, 4), promotion: step[4] })
        : chess.move(step);
    } catch {
      break;
    }
    sans.push(move.san);
    if (move.captured || move.promotion) lastCapture = sans.length - 1;
    if (move.captured) captured[move.color as Side].push(move.captured as PieceType);
    if (move.promotion) captured[move.color as Side].push(move.promotion as PieceType); // a promotion gains a piece...
    if (move.promotion) captured[other(move.color as Side)].push('p'); // ...for the pawn that promoted
  }
  const value = (types: PieceType[]) => types.reduce((sum, t) => sum + VALUE[t], 0);
  return {
    captured,
    net: (side) => value(captured[side]) - value(captured[other(side)]),
    mateBy: chess.isCheckmate() ? (other(chess.turn() as Side) as Side) : null,
    plies: sans.length,
    lastCapture,
    sans,
  };
}

/** Describes what `side` wins along a line, e.g. "a knight", "a rook for a bishop", or null if nothing. */
export function describeGain(outcome: LineOutcome, side: Side): string | null {
  const mine = [...outcome.captured[side]];
  const theirs = [...outcome.captured[other(side)]];
  // Cancel out equal trades.
  for (let i = mine.length - 1; i >= 0; i--) {
    const j = theirs.indexOf(mine[i]);
    if (j >= 0) {
      theirs.splice(j, 1);
      mine.splice(i, 1);
    }
  }
  if (outcome.net(side) < 1) return null;
  const article = (t: PieceType) => (t === 'p' ? 'a pawn' : `a ${NAME[t]}`);
  const list = (types: PieceType[]) => {
    const counts = new Map<PieceType, number>();
    for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => VALUE[b[0]] - VALUE[a[0]])
      .map(([t, n]) => (n === 1 ? article(t) : `${n} ${NAME[t]}s`))
      .join(' and ');
  };
  const gained = list(mine);
  return theirs.length ? `${gained} for ${list(theirs)}` : gained;
}

export interface Fork {
  square: Square;
  piece: PieceType;
  targets: Array<{ square: Square; type: PieceType }>;
}

/** After `uci` is played from `fen`, does the moved piece attack two or more valuable targets at once? */
export function forkAfter(fen: string, uci: string): Fork | null {
  const chess = new Chess(fen);
  let move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const side = move.color as Side;
  const piece = (move.promotion ?? move.piece) as PieceType;
  const targets: Array<{ square: Square; type: PieceType }> = [];
  for (const square of SQUARES) {
    const target = chess.get(square);
    if (!target || target.color === side) continue;
    if (!chess.attackers(square, side).includes(move.to)) continue;
    const type = target.type as PieceType;
    const undefended = chess.attackers(square, other(side)).length === 0;
    if (type === 'k' || VALUE[type] > VALUE[piece] || (undefended && type !== 'p')) targets.push({ square, type });
  }
  return targets.length >= 2 ? { square: move.to, piece, targets } : null;
}

export interface MoveFeatures {
  san: string;
  capture: PieceType | null;
  check: boolean;
  castles: boolean;
  /** Pieces of the mover that were hanging before this move and are safe after it. */
  saves: PieceType[];
  /** Mover's pieces left hanging after this move. */
  leavesHanging: HangingPiece[];
  /** Opponent pieces the mover now attacks that are hanging. */
  attacks: HangingPiece[];
  fork: Fork | null;
  /** The moving piece is a knight or bishop leaving its starting square. */
  develops: boolean;
  /** An early queen move (first 10 moves) while minor pieces are undeveloped. */
  earlyQueen: boolean;
}

const HOME_MINORS: Record<Side, string[]> = { w: ['b1', 'g1', 'c1', 'f1'], b: ['b8', 'g8', 'c8', 'f8'] };

export function moveFeatures(fen: string, uci: string): MoveFeatures | null {
  const chess = new Chess(fen);
  const side = chess.turn() as Side;
  const before = hangingPieces(fen, side);
  let move;
  try {
    move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const fenAfter = chess.fen();
  const after = hangingPieces(fenAfter, side);
  const moveNumber = Number(fen.split(' ')[5] ?? 1);
  const undevelopedMinors = HOME_MINORS[side].filter((sq) => {
    const p = new Chess(fen).get(sq as Square);
    return p && p.color === side && (p.type === 'n' || p.type === 'b');
  }).length;
  return {
    san: move.san,
    capture: (move.captured as PieceType | undefined) ?? null,
    check: chess.inCheck(),
    castles: move.isKingsideCastle() || move.isQueensideCastle(),
    saves: before.filter((b) => !after.some((a) => a.square === b.square) && b.square !== move.from).map((b) => b.type)
      .concat(before.some((b) => b.square === move.from) && !after.some((a) => a.square === move.to) ? [move.piece as PieceType] : []),
    leavesHanging: after,
    attacks: hangingPieces(fenAfter, other(side)).filter((h) => h.attacker.square === move.to),
    fork: forkAfter(fen, uci),
    develops: (move.piece === 'n' || move.piece === 'b') && HOME_MINORS[side].includes(move.from),
    earlyQueen: move.piece === 'q' && moveNumber <= 10 && undevelopedMinors >= 2,
  };
}
