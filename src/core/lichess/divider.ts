/**
 * Splits a game into opening, middlegame and endgame exactly like Lichess.
 *
 * Ported from scalachess (MIT): core/src/main/scala/Divider.scala
 */
import { Chess } from 'chess.js';

export interface Division {
  /** Ply at which the middlegame starts, if it does. */
  middle: number | null;
  /** Ply at which the endgame starts, if it does. */
  end: number | null;
  plies: number;
}

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

/** 64 entries, index = file + 8 * rank (a1 = 0): 'w', 'b' or null, plus piece type. */
export interface BoardLike {
  color: Array<'w' | 'b' | null>;
  type: Array<string | null>;
}

export function boardFromFen(fen: string): BoardLike {
  const chess = new Chess(fen);
  const color: BoardLike['color'] = new Array(64).fill(null);
  const type: BoardLike['type'] = new Array(64).fill(null);
  const rows = chess.board(); // rows[0] is rank 8
  rows.forEach((row, r) =>
    row.forEach((piece, file) => {
      if (!piece) return;
      const index = file + 8 * (7 - r);
      color[index] = piece.color;
      type[index] = piece.type;
    }),
  );
  return { color, type };
}

function majorsAndMinors(board: BoardLike): number {
  let count = 0;
  for (let i = 0; i < 64; i++) {
    const t = board.type[i];
    if (t && t !== 'k' && t !== 'p') count++;
  }
  return count;
}

/** A sparse back rank means pieces have been developed. */
function backrankSparse(board: BoardLike): boolean {
  let white = 0;
  let black = 0;
  for (let file = 0; file < 8; file++) {
    if (board.color[file] === 'w') white++;
    if (board.color[56 + file] === 'b') black++;
  }
  return white < 4 || black < 4;
}

function score(y: number, white: number, black: number): number {
  switch (white) {
    case 0:
      switch (black) {
        case 1: return 1 + y;
        case 2: return y < 6 ? 2 + (6 - y) : 0;
        case 3: return y < 7 ? 3 + (7 - y) : 0;
        case 4: return y < 7 ? 3 + (7 - y) : 0;
        default: return 0;
      }
    case 1:
      switch (black) {
        case 0: return 1 + (8 - y);
        case 1: return 5 + Math.abs(4 - y);
        case 2: return 4 + (7 - y);
        case 3: return 5 + (7 - y);
        default: return 0;
      }
    case 2:
      switch (black) {
        case 0: return y > 2 ? 2 + (y - 2) : 0;
        case 1: return 4 + (y - 1);
        case 2: return 7;
        default: return 0;
      }
    case 3:
      switch (black) {
        case 0: return y > 1 ? 3 + (y - 1) : 0;
        case 1: return 5 + (y - 1);
        default: return 0;
      }
    case 4:
      switch (black) {
        case 0: return y > 1 ? 3 + (y - 1) : 0; // group of 4 on the home row = 0
        default: return 0;
      }
    default:
      return 0;
  }
}

/** How intertwined the two armies are, over every 2x2 block of squares. */
function mixedness(board: BoardLike): number {
  let acc = 0;
  for (let ry = 0; ry <= 6; ry++) {
    for (let rx = 0; rx <= 6; rx++) {
      let white = 0;
      let black = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const c = board.color[rx + dx + 8 * (ry + dy)];
        if (c === 'w') white++;
        else if (c === 'b') black++;
      }
      acc += score(ry + 1, white, black);
    }
  }
  return acc;
}

/** `boards` holds every position of the game, starting with the initial one. */
export function divide(boards: ReadonlyArray<BoardLike>): Division {
  let midGame: number | null = null;
  for (let i = 0; i < boards.length; i++) {
    const b = boards[i];
    if (majorsAndMinors(b) <= 10 || backrankSparse(b) || mixedness(b) > 150) {
      midGame = i;
      break;
    }
  }
  let endGame: number | null = null;
  if (midGame !== null) {
    for (let i = 0; i < boards.length; i++) {
      if (majorsAndMinors(boards[i]) <= 6) {
        endGame = i;
        break;
      }
    }
  }
  const middle = midGame !== null && (endGame === null || midGame < endGame) ? midGame : null;
  return { middle, end: endGame, plies: boards.length };
}

export function phaseOf(ply: number, division: Division): GamePhase {
  if (division.middle === null || ply < division.middle) return 'opening';
  if (division.end !== null && division.end <= ply) return 'endgame';
  return 'middlegame';
}
