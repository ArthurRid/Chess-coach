/**
 * Labelling a filmed game: finds the moments in a video where the board has
 * changed and is still again, and ranks the legal moves by how well they fit
 * what the recogniser sees there. The person then confirms or corrects each
 * move, so the video becomes a test (and training) game with known moves.
 * Runs on the device; the video never leaves it.
 */
import type { Chess } from 'chess.js';
import { boardToImage, project, type Point } from './geometry';
import { colours } from './moveTracker';

/** Points sampled inside each square for the cheap "did it change" test. */
const SAMPLE: Point[] = [];
for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) SAMPLE.push({ x: 0.25 + 0.25 * i, y: 0.25 + 0.25 * j });

/**
 * Brightness of each square (a1 = 0), and of a ring of points just above it
 * where a standing piece shows in a side view. `data` is RGBA of a picture
 * `w` x `h`; corners in the same pixels.
 */
export function squareLooks(data: Uint8ClampedArray, w: number, h: number, corners: Point[]): Float32Array {
  const H = boardToImage(corners);
  const out = new Float32Array(64);
  for (let s = 0; s < 64; s++) {
    const f = s % 8, r = Math.floor(s / 8);
    let sum = 0, n = 0;
    for (const p of SAMPLE) {
      const q = project(H, { x: f + p.x, y: r + p.y });
      const x = Math.round(q.x), y = Math.round(q.y);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = (y * w + x) * 4;
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      n++;
    }
    out[s] = n ? sum / n : 0;
  }
  return out;
}

/** Largest change of any square between two looks (brightness units). */
export function biggestChange(a: Float32Array, b: Float32Array): number {
  let m = 0;
  for (let s = 0; s < 64; s++) m = Math.max(m, Math.abs(a[s] - b[s]));
  return m;
}

/** How many squares changed by more than `limit` between two looks. */
export function changedCount(a: Float32Array, b: Float32Array, limit: number): number {
  let n = 0;
  for (let s = 0; s < 64; s++) if (Math.abs(a[s] - b[s]) > limit) n++;
  return n;
}

export interface Candidate {
  /** The move in SAN, or null for "nothing new was played". */
  san: string | null;
  /** Log-likelihood of the whole board after this move under the recogniser's reading (higher = better). */
  score: number;
}

/** A move touching a square where the pictures showed no change. */
const UNSEEN_TOUCH = -3;
/** The same, for a piece leaving a square that a piece in front of it can hide (side views). */
const HIDDEN_LEAVE = -1.5;
/** A square that changed in the pictures but that no move explains (shadows, a neighbour's piece). */
const UNEXPLAINED = -1;

/** Squares (a1 = 0) a move changes: from, to, the rook in castling, the pawn taken en passant. */
export function touchedBy(m: { from: string; to: string; flags: string; color: string }): number[] {
  const sq = (n: string) => (n.charCodeAt(0) - 97) + 8 * (Number(n[1]) - 1);
  const out = [sq(m.from), sq(m.to)];
  const r = m.color === 'w' ? 0 : 56;
  if (m.flags.includes('k')) out.push(r + 7, r + 5);
  if (m.flags.includes('q')) out.push(r + 0, r + 3);
  if (m.flags.includes('e')) out.push(sq(m.to[0] + m.from[1]));
  return out;
}

/**
 * Ranks every legal move (and "no move") by how well it explains the picture.
 * Two kinds of evidence, as in the recorder:
 *  - `changed[s]`: did square s visibly change since the last confirmed still moment;
 *  - `belief[s]`: the recogniser's probabilities of empty / white / black, used only on squares that
 *    changed or that the move touches (the rest are taken to be as they were).
 * `explained` holds squares already accounted for by moves confirmed at this same moment (fast play:
 * several moves between two still pictures). `inFront` comes from squaresInFront.
 */
export function rankMoves(
  chess: Chess,
  belief: ReadonlyArray<readonly number[]>,
  changed: readonly boolean[] = [],
  explained: ReadonlySet<number> = new Set(),
  inFront: readonly number[] = [],
): Candidate[] {
  const before = colours(chess);
  const lp = (s: number, c: number) => Math.log(Math.max(1e-4, belief[s][c]));
  const score = (touched: number[], after: number[]) => {
    const t = new Set(touched);
    let total = 0;
    for (let s = 0; s < 64; s++) {
      const ch = !!changed[s];
      if (ch || t.has(s) || explained.has(s)) total += lp(s, after[s]);
      if (ch && !t.has(s) && !explained.has(s)) total += UNEXPLAINED;
    }
    for (const s of t) {
      if (changed[s] || explained.has(s)) continue;
      const front = inFront[s] ?? -1;
      const leaving = before[s] !== 0 && after[s] === 0;
      total += leaving && front >= 0 && before[front] !== 0 ? HIDDEN_LEAVE : UNSEEN_TOUCH;
    }
    return total;
  };
  const out: Candidate[] = [{ san: null, score: score([], before) }];
  for (const m of chess.moves({ verbose: true })) {
    if (m.promotion && m.promotion !== 'q') continue;
    chess.move(m.san);
    out.push({ san: m.san, score: score(touchedBy(m), colours(chess)) });
    chess.undo();
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The labels a person made for one video, as exported. */
export interface VideoLabels {
  version: 1;
  video: string;
  width: number;
  height: number;
  duration: number;
  /** When (s) the starting position was clear, and the grid's corners a1, h1, h8, a8 as shares of width/height. */
  setupAt: number;
  corners: Point[];
  /** Each move and the time (s) of the still picture where it was confirmed. */
  moves: Array<{ san: string; t: number; guessed: boolean }>;
  /** Still moments the person said had no new move (hands, a bump...). */
  noMove: number[];
}
