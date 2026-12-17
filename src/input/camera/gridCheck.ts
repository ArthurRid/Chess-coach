/**
 * Checks, before a game, whether the camera picture is good enough to record
 * from: the grid really sits on the board, the phone is high enough, and the
 * board is big enough in the picture. The app tells the player what to change
 * until every check passes; it never starts on a guess.
 * Pure maths on the grid corners (and the grey image for the grid's pattern).
 */
import { boardToImage, project, type Point } from './geometry';
import { startFit } from './gridLock';
import type { Gray } from './snap';

/** Lowest camera angle (degrees above the table) the recorder accepts. */
export const MIN_ANGLE = 35;
/** The board must be at least this share of the picture's width (or height, whichever is smaller). */
export const MIN_BOARD_SHARE = 0.4;
/** The flattest square must be at least this share of the picture height. */
export const MIN_SQUARE_SHARE = 0.025;

export type SetupProblem =
  /** A corner lies outside the picture, or the grid has an impossible shape. */
  | 'grid-off'
  /** The grid's squares do not line up with the board's light and dark squares. */
  | 'grid-pattern'
  | 'too-low'
  | 'too-small';

export interface SetupCheck {
  problems: SetupProblem[];
  /** Camera height as an angle above the table, in degrees (estimated). */
  angle: number;
  /** Board size as a share of the picture (0..1). */
  boardShare: number;
  /** Height of the flattest square as a share of the picture height. */
  smallestSquare: number;
  /** Light/dark contrast of the empty middle squares (brightness units, 0 = none). */
  pattern: number;
}

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/**
 * The camera's angle above the board, from the grid alone. Assumes a normal
 * phone lens (focal length about 0.78 of the picture's long side); the 0.5x
 * lens makes the estimate a few degrees off, which is fine for advice.
 */
export function viewAngle(corners: Point[], width: number, height: number): number {
  const H = boardToImage(corners);
  const f = 0.78 * Math.max(width, height);
  const cx = width / 2;
  const cy = height / 2;
  // K^-1 H: columns are r1, r2 (board axes) and t (board origin), up to scale.
  const col = (i: number): V3 => [(H[i] - cx * H[6 + i]) / f, (H[3 + i] - cy * H[6 + i]) / f, H[6 + i]];
  const r1 = col(0);
  const r2 = col(1);
  const n = cross(r1, r2);
  // Direction from the camera to the board's centre.
  const c = project(H, { x: 4, y: 4 });
  const d: V3 = [(c.x - cx) / f, (c.y - cy) / f, 1];
  const s = Math.abs(dot(n, d)) / (norm(n) * norm(d));
  return (Math.asin(Math.min(1, s)) * 180) / Math.PI;
}

function convex(p: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return false;
    const s = Math.sign(z);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Geometry-only checks: shape, angle, size. */
export function checkGeometry(corners: Point[], width: number, height: number): SetupCheck {
  const problems: SetupProblem[] = [];
  const m = 0.01 * Math.max(width, height);
  const inside = corners.every((p) => p.x >= -m && p.y >= -m && p.x <= width + m && p.y <= height + m);
  if (!inside || !convex(corners)) problems.push('grid-off');
  const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
  const boardShare = Math.max((Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / height);
  let smallest = Infinity;
  if (!problems.length) {
    const H = boardToImage(corners);
    for (let s = 0; s < 64; s++) {
      const f = s % 8, r = Math.floor(s / 8);
      const q = [project(H, { x: f, y: r }), project(H, { x: f + 1, y: r }), project(H, { x: f + 1, y: r + 1 }), project(H, { x: f, y: r + 1 })];
      smallest = Math.min(smallest, Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y)));
    }
  }
  const angle = problems.length ? 0 : viewAngle(corners, width, height);
  const smallestSquare = Number.isFinite(smallest) ? smallest / height : 0;
  if (!problems.length) {
    if (angle < MIN_ANGLE) problems.push('too-low');
    if (boardShare < MIN_BOARD_SHARE || smallestSquare < MIN_SQUARE_SHARE) problems.push('too-small');
  }
  return { problems, angle, boardShare, smallestSquare, pattern: 0 };
}

/**
 * Whether the grid's empty middle (starting position) shows a clear light/dark
 * pattern, in either direction the ranks could run. `g` and `corners` in the
 * same pixels.
 */
export function gridPattern(g: Gray, corners: Point[]): number {
  let best = 0;
  for (const turn of [0, 1]) {
    const c = [0, 1, 2, 3].map((i) => corners[(i + turn) % 4]);
    best = Math.max(best, startFit(g, c).inside);
  }
  return best;
}

/** Below this contrast the grid does not sit on the squares (or the light is far too poor). */
export const MIN_PATTERN = 10;

/** Plain-language advice for each problem, in the order the player should fix them. */
export function advice(check: SetupCheck): string[] {
  const out: string[] = [];
  const p = new Set(check.problems);
  if (p.has('grid-off')) out.push("The grid doesn't fit the board. Tap the 4 corners of the playing squares.");
  if (p.has('grid-pattern')) out.push("The grid lines don't sit on the squares. Drag the corners onto the corners of the playing squares, or tap them again.");
  if (p.has('too-low'))
    out.push(
      `The phone is too low (about ${Math.round(check.angle)}°). Raise it so it looks down at the board at ${MIN_ANGLE}° or more, for example on a stack of books or a higher spot.`,
    );
  if (p.has('too-small')) out.push('The board is too small in the picture. Move the phone closer, or use the 0.5× lens if it then fits, so the board fills about half the picture or more.');
  return out;
}
