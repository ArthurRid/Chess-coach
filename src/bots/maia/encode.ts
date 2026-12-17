/**
 * Turns chess positions into the numbers the Maia-3 model reads, and its output back into moves.
 *
 * This follows Maia-3's own Python code (github.com/CSSLab/maia3, maia3/dataset.py and utils.py) exactly:
 * - every position is seen from the side to move: when Black is to move the board is flipped top to bottom
 *   and the colours swapped, so the model always "plays White";
 * - each square gets 12 numbers (white pawn, knight, bishop, rook, queen, king, then the same for black);
 * - the model sees the last 8 positions, oldest first; a shorter history repeats the oldest position;
 * - a move is one of 64 × 64 from/to squares, plus 256 promotions (7th to 8th rank, any file, q r b n).
 * Pure functions only, so they can be tested against the Python reference.
 * Reimplemented from Maia-3 (AGPL-3.0, CSSLab, University of Toronto); see THIRD_PARTY_NOTICES.md.
 */
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export const HISTORY = 8;
export const PLANES = 12;
export const VOCAB = 64 * 64 + 8 * 8 * 4;

const PIECE_INDEX: Record<PieceSymbol, number> = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };
const PROMO_INDEX: Record<string, number> = { q: 0, r: 1, b: 2, n: 3 };
const FILES = 'abcdefgh';

/** a1 = 0, b1 = 1, … h8 = 63 (the numbering python-chess uses). */
export function squareIndex(sq: string): number {
  return (Number(sq[1]) - 1) * 8 + FILES.indexOf(sq[0]);
}

export function squareName(i: number): Square {
  return `${FILES[i % 8]}${Math.floor(i / 8) + 1}` as Square;
}

/** The 64 × 12 numbers for one position, from the side to move's point of view. */
export function tokenizePosition(chess: Chess): Float32Array {
  const out = new Float32Array(64 * PLANES);
  const flip = chess.turn() === 'b';
  for (let i = 0; i < 64; i++) {
    const piece = chess.get(squareName(i));
    if (!piece) continue;
    const square = flip ? i ^ 56 : i;
    const colour: Color = flip ? (piece.color === 'w' ? 'b' : 'w') : piece.color;
    out[square * PLANES + PIECE_INDEX[piece.type] + (colour === 'b' ? 6 : 0)] = 1;
  }
  return out;
}

/**
 * The model input (64 × 96) from the positions so far, oldest first; the last one is the position to move in.
 * Only the last 8 are used; fewer are padded by repeating the oldest, as Maia-3 does.
 */
export function historyTokens(positions: Float32Array[]): Float32Array {
  const recent = positions.slice(-HISTORY);
  const padded = [...Array(HISTORY - recent.length).fill(recent[0]), ...recent] as Float32Array[];
  const out = new Float32Array(64 * PLANES * HISTORY);
  for (let sq = 0; sq < 64; sq++) {
    for (let h = 0; h < HISTORY; h++) {
      out.set(padded[h].subarray(sq * PLANES, sq * PLANES + PLANES), sq * PLANES * HISTORY + h * PLANES);
    }
  }
  return out;
}

const mirrorSquare = (sq: string) => `${sq[0]}${9 - Number(sq[1])}`;

/** Flips a UCI move top to bottom (Maia-3 thinks of Black's moves as White's). */
export function mirrorMove(uci: string): string {
  return mirrorSquare(uci.slice(0, 2)) + mirrorSquare(uci.slice(2, 4)) + uci.slice(4);
}

/** Position of a move (already seen from the side to move) in the model's output. */
export function moveIndex(uci: string): number {
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  if (uci.length > 4) {
    return 4096 + (FILES.indexOf(uci[0]) * 8 + FILES.indexOf(uci[2])) * 4 + PROMO_INDEX[uci[4]];
  }
  return from * 64 + to;
}

export interface MovePrediction {
  /** Real UCI move for the current position, e.g. "e7e5". */
  uci: string;
  /** How likely a human at this level plays it (0 to 1, all legal moves add up to 1). */
  probability: number;
}

/** Legal moves of the position with the model's probabilities, most likely first. */
export function decodeMoves(chess: Chess, logits: Float32Array): MovePrediction[] {
  const flip = chess.turn() === 'b';
  const legal = chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));
  const scores = legal.map((uci) => logits[moveIndex(flip ? mirrorMove(uci) : uci)]);
  const max = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return legal
    .map((uci, i) => ({ uci, probability: exps[i] / sum }))
    .sort((a, b) => b.probability - a.probability);
}
