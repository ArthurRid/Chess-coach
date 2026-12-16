/**
 * Board geometry for the camera: the board is a flat square seen at an angle,
 * so a perspective transform (homography) maps the board's own coordinates
 * (0..8 along files and ranks) to pixels in the photo. Pure maths, no browser APIs.
 */
export interface Point {
  x: number;
  y: number;
}

/** 3x3 matrix in row order. */
export type Homography = [number, number, number, number, number, number, number, number, number];

/** Solves A x = b by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error('These four points do not form a board shape.');
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** The homography that sends each `from[i]` to `to[i]` (exactly four points each). */
export function homography(from: Point[], to: Point[]): Homography {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function project(h: Homography, p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/**
 * Corners in the order a1, h1, h8, a8. `corners` are the four tapped points in
 * any order; `turn` (0-3) rotates which corner is a1, for when the phone looks
 * at the board from another side.
 */
export function boardCorners(corners: Point[], turn = 0): Point[] {
  const cx = corners.reduce((s, p) => s + p.x, 0) / 4;
  const cy = corners.reduce((s, p) => s + p.y, 0) / 4;
  // Sort around the centre, clockwise on screen, starting with the bottom-left one.
  const angle = (p: Point) => Math.atan2(p.y - cy, p.x - cx);
  const sorted = [...corners].sort((a, b) => angle(a) - angle(b));
  // atan2 with y pointing down: increasing angle = clockwise on screen. Bottom-left has angle near 3/4 pi.
  let start = 0;
  let best = -Infinity;
  sorted.forEach((p, i) => {
    const score = p.y - cy - (p.x - cx); // low and left
    if (score > best) {
      best = score;
      start = i;
    }
  });
  // From bottom-left, going clockwise on screen gives bottom-left, top-left, top-right, bottom-right.
  // a1 bottom-left, then h1 must be bottom-right: go the other way round.
  const ordered = [0, 3, 2, 1].map((k) => sorted[(start + k) % 4]);
  return [0, 1, 2, 3].map((k) => ordered[(k + turn) % 4]);
}

/** Maps board coordinates (file 0..8 from a, rank 0..8 from 1) to photo pixels. */
export function boardToImage(cornersA1H1H8A8: Point[]): Homography {
  return homography(
    [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 8 },
      { x: 0, y: 8 },
    ],
    cornersA1H1H8A8,
  );
}

/** The 9 lines along files and 9 along ranks, as pairs of photo points. */
export function gridLines(h: Homography): Array<[Point, Point]> {
  const lines: Array<[Point, Point]> = [];
  for (let i = 0; i <= 8; i++) {
    lines.push([project(h, { x: i, y: 0 }), project(h, { x: i, y: 8 })]);
    lines.push([project(h, { x: 0, y: i }), project(h, { x: 8, y: i })]);
  }
  return lines;
}

/** Centre of a square such as "e4", in photo pixels. */
export function squareCentre(h: Homography, square: string): Point {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return project(h, { x: file + 0.5, y: rank + 0.5 });
}

/**
 * For a camera looking from the side: for each square, the square just in front of it in the picture
 * (nearer the camera), whose piece can hide it. From above nothing is hidden, so all -1.
 */
export function squaresInFront(corners: Point[]): number[] {
  const H = boardToImage(corners);
  const centres = Array.from({ length: 64 }, (_, s) => project(H, { x: (s % 8) + 0.5, y: Math.floor(s / 8) + 0.5 }));
  return centres.map((c, s) => {
    const f = s % 8, r = Math.floor(s / 8);
    const q = [project(H, { x: f, y: r }), project(H, { x: f + 1, y: r }), project(H, { x: f + 1, y: r + 1 }), project(H, { x: f, y: r + 1 })];
    const tall = Math.max(...q.map((p) => p.y)) - Math.min(...q.map((p) => p.y));
    const wide = Math.max(...q.map((p) => p.x)) - Math.min(...q.map((p) => p.x));
    // Squares look flattened when seen from low down; seen from above (about 50 degrees or more) nothing hides.
    if (tall > 0.75 * wide) return -1;
    // The neighbouring square that is lowest in the picture is the one nearest the camera.
    let best = -1;
    let lowest = c.y + 0.3 * tall;
    for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nf = f + df, nr = r + dr;
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const o = centres[nr * 8 + nf];
      if (o.y > lowest) {
        lowest = o.y;
        best = nr * 8 + nf;
      }
    }
    return best;
  });
}
