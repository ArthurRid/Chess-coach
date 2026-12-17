/**
 * Locks the grid onto the board at the start of a game. At the start the four
 * middle ranks are empty, so 32 squares show a clean light/dark pattern, and
 * the board's border just past the a- and h-files does not continue it. The
 * grid is moved, stretched and bent in the board's own units (squares), not
 * in pixels, so a thin, far-away square in a low side view moves as much as a
 * near one. Pure maths on the grey image from snap.ts.
 */
import { boardToImage, project, type Homography, type Point } from './geometry';
import { edgeScore, type Gray } from './snap';

const PATCH: Point[] = [];
// Nearly the whole square, so a grid that is even partly off (shifted or stretched) loses contrast.
for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) PATCH.push({ x: 0.12 + (0.76 * i) / 5, y: 0.12 + (0.76 * j) / 5 });

function at(g: Gray, p: Point): number {
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return NaN;
  return g.v[y * g.w + x];
}

/** Typical brightness of the square (or border cell) at file f, rank r. */
function cell(g: Gray, h: Homography, f: number, r: number): number {
  // Trimmed mean: drops the brightest and darkest sixth (a stray piece edge or glare spot).
  const v = PATCH.map((p) => at(g, project(h, { x: f + p.x, y: r + p.y }))).filter((x) => !Number.isNaN(x));
  if (v.length < PATCH.length / 2) return NaN;
  v.sort((a, b) => a - b);
  const k = Math.floor(v.length / 6);
  const kept = v.slice(k, v.length - k);
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}

export interface StartFit {
  /** How strongly the 32 empty middle squares alternate light/dark (brightness units). */
  inside: number;
  /** How much the border past the a- and h-files continues that pattern (0 = not at all). */
  outside: number;
  score: number;
}

/**
 * How well a grid fits an empty-middle starting position. Ranks run along the
 * board's y axis here: rows 2..5 must be empty.
 */
export function startFit(g: Gray, corners: Point[]): StartFit {
  const h = boardToImage(corners);
  let inside = 0;
  let n = 0;
  for (let r = 2; r <= 5; r++) {
    for (let f = 0; f < 8; f++) {
      const v = cell(g, h, f, r);
      if (Number.isNaN(v)) return { inside: 0, outside: 0, score: -Infinity };
      inside += ((f + r) % 2 === 0 ? -1 : 1) * v;
      n++;
    }
  }
  inside /= n;
  const sign = inside >= 0 ? 1 : -1;
  // The strips just past each edge, read as if the pattern went on. A board edge is plain,
  // so a grid that is a square short or a square too far shows up as a strip that alternates.
  const strip = (cells: Array<[number, number]>) => {
    let t = 0;
    let k = 0;
    for (const [f, r] of cells) {
      const v = cell(g, h, f, r);
      if (Number.isNaN(v)) continue;
      t += sign * ((f + r) % 2 === 0 ? -1 : 1) * v;
      k++;
    }
    return k >= cells.length / 2 ? Math.max(0, t / k) : 0;
  };
  const files = [2, 3, 4, 5];
  const ranks = [0, 1, 2, 3, 4, 5, 6, 7];
  const outside = Math.max(
    strip(files.map((r) => [-1, r])),
    strip(files.map((r) => [8, r])),
    strip(ranks.map((f) => [f, -1])),
    strip(ranks.map((f) => [f, 8])),
  );
  const a = Math.abs(inside);
  return { inside: a, outside, score: a - 1.5 * outside };
}

/** Corners moved in board units: each board corner (0,0),(8,0),(8,8),(0,8) shifted by `d`. */
function moved(h0: Homography, d: Point[]): Point[] {
  return [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 8 },
    { x: 0, y: 8 },
  ].map((p, i) => project(h0, { x: p.x + d[i].x, y: p.y + d[i].y }));
}

function refine(h0: Homography, score: (c: Point[]) => number, start: Point[], steps: number[], ok: (d: Point[]) => boolean = () => true): Point[] {
  let d = start.map((p) => ({ ...p }));
  let best = score(moved(h0, d));
  for (const st of steps) {
    let improved = true;
    let rounds = 0;
    while (improved && rounds++ < 40) {
      improved = false;
      for (let i = 0; i < 5; i++) {
        for (const axis of ['x', 'y'] as const) {
          for (const sgn of [-1, 1]) {
            const d2 = d.map((p) => ({ ...p }));
            for (let j = 0; j < 4; j++) if (i === 4 || j === i) d2[j][axis] += sgn * st;
            if (!ok(d2)) continue;
            const v = score(moved(h0, d2));
            if (v > best) {
              best = v;
              d = d2;
              improved = true;
            }
          }
        }
      }
    }
  }
  return d;
}

export interface LockResult {
  corners: Point[];
  fit: StartFit;
  /** Best score of the grid moved or stretched by one whole square, for judging how sure the lock is. */
  runnerUp: number;
}

/**
 * Locks rough corners (in the grey image's pixels) onto a starting position.
 * Tries both ways the ranks could run. The returned corners keep the input's
 * order or are turned by one, so they are again a1,h1,h8,a8 up to a turn.
 */
export function lockStart(g: Gray, rough: Point[]): LockResult {
  let best: LockResult | null = null;
  for (const turn of [0, 1]) {
    const c0 = [0, 1, 2, 3].map((i) => rough[(i + turn) % 4]);
    const h0 = boardToImage(c0);
    // Coarse search: shift and stretch the whole grid, in squares.
    const found: Array<{ d: Point[]; s: number }> = [];
    for (const su of [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15]) {
      for (const sv of [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15]) {
        for (let du = -1; du <= 1; du += 0.25) {
          for (let dv = -1; dv <= 1; dv += 0.25) {
            const d = [
              { x: 0, y: 0 },
              { x: 8, y: 0 },
              { x: 8, y: 8 },
              { x: 0, y: 8 },
            ].map((p) => ({ x: (p.x - 4) * su + 4 + du - p.x, y: (p.y - 4) * sv + 4 + dv - p.y }));
            found.push({ d, s: startFit(g, moved(h0, d)).score });
          }
        }
      }
    }
    found.sort((a, b) => b.s - a.s);
    // Refine the few best starts, then polish on the edges between squares.
    const tops = found.slice(0, 4).map(({ d }) => {
      const d1 = refine(h0, (c) => startFit(g, c).score, d, [0.12, 0.05, 0.02]);
      return { d: d1, s: startFit(g, moved(h0, d1)).score };
    });
    tops.sort((a, b) => b.s - a.s);
    const fitScore = tops[0].s;
    const d2 = refine(
      h0,
      (c) => {
        const f = startFit(g, c).score;
        // Edges only polish: never trade away much of the pattern fit for them.
        return f < fitScore * 0.97 ? -Infinity : edgeScore(g, c);
      },
      tops[0].d,
      [0.03, 0.012],
    );
    const corners = moved(h0, d2);
    const fit = startFit(g, corners);
    // Runner-up: the same grid moved or stretched by one whole square, the classic mistake.
    let runnerUp = -Infinity;
    const base = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 8 },
      { x: 0, y: 8 },
    ];
    const h1 = boardToImage(corners);
    for (const [ax, ay, bx, by] of [
      [1, 0, 1, 0], [-1, 0, -1, 0], [0, 1, 0, 1], [0, -1, 0, -1], // shifted
      [0, 0, 1, 0], [-1, 0, 0, 0], [0, 0, 0, 1], [0, -1, 0, 0], // one square more on one side
      [1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, -1], // one square less on one side
    ]) {
      // (ax, ay) moves the low edges, (bx, by) the high edges, in squares.
      const c = base.map((p) => project(h1, { x: p.x + (p.x === 0 ? ax : bx), y: p.y + (p.y === 0 ? ay : by) }));
      runnerUp = Math.max(runnerUp, startFit(g, c).score);
    }
    const result = { corners, fit, runnerUp };
    if (!best || result.fit.score > best.fit.score) best = result;
  }
  return best!;
}

/**
 * Whether a lock is clearly better than every grid one square off. Needs a
 * real light/dark pattern (at least 10 brightness units) and a clear margin.
 */
export function lockIsSure(r: LockResult): boolean {
  return r.fit.inside >= 10 && r.fit.score - r.runnerUp >= Math.max(3, 0.12 * r.fit.score);
}

/** Small moves only (at most 0.4 square per corner), for corners a person placed by hand. */
export function polishLock(g: Gray, corners: Point[]): Point[] {
  const h0 = boardToImage(corners);
  const zero = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
  const near = (d: Point[]) => d.every((p) => Math.abs(p.x) <= 0.4 && Math.abs(p.y) <= 0.4);
  return moved(h0, refine(h0, (c) => edgeScore(g, c), zero, [0.05, 0.02], near));
}
