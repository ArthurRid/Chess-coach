/**
 * Snaps roughly tapped corners onto the real board. Two steps, both pure maths
 * on a small grey copy of the photo:
 *  1. slide and scale the whole grid until the dark/light square pattern fits
 *     best (catches grids that are up to about 3/4 of a square off);
 *  2. nudge each corner until the grid lines sit on the edges between squares.
 * Medians are used everywhere, so pieces standing on squares do not pull the grid.
 * Mirrors ml/snap.py, which was tested on the owner's photos.
 */
import { boardToImage, project, type Homography, type Point } from './geometry';

export interface Gray {
  w: number;
  h: number;
  /** Brightness 0..255, row by row. */
  v: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
}

/** Builds the grey image (lightly blurred) and its gradients. */
export function makeGray(w: number, h: number, rgba: Uint8ClampedArray): Gray {
  const raw = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) raw[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          s += raw[yy * w + xx];
          n++;
        }
      }
      v[y * w + x] = s / n;
    }
  }
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      gx[i] = x === 0 ? v[i + 1] - v[i] : x === w - 1 ? v[i] - v[i - 1] : (v[i + 1] - v[i - 1]) / 2;
      gy[i] = y === 0 ? v[i + w] - v[i] : y === h - 1 ? v[i] - v[i - w] : (v[i + w] - v[i - w]) / 2;
    }
  }
  return { w, h, v, gx, gy };
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function at(g: Gray, arr: Float32Array, p: Point): number {
  const x = Math.min(g.w - 1, Math.max(0, Math.round(p.x)));
  const y = Math.min(g.h - 1, Math.max(0, Math.round(p.y)));
  return arr[y * g.w + x];
}

const PATCH: Point[] = [];
for (const a of [0.25, 0.375, 0.5, 0.625, 0.75]) for (const b of [0.25, 0.375, 0.5, 0.625, 0.75]) PATCH.push({ x: a, y: b });
/** Nearly the whole square, averaged: drops as soon as the grid is even slightly off. */
const WIDE: Point[] = [];
for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) WIDE.push({ x: 0.1 + (0.8 * i) / 6, y: 0.1 + (0.8 * j) / 6 });

/**
 * How well the squares follow dark/light/dark… Higher is better. Either colour may come first, so a grid that is
 * turned the wrong way (fixed with "Turn grid") is never shifted a square to make a1 dark.
 */
export function checkerScore(g: Gray, corners: Point[], patch: Point[] = PATCH, useMean = false): number {
  const h = boardToImage(corners);
  let s = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const vals = patch.map((p) => at(g, g.v, project(h, { x: f + p.x, y: r + p.y })));
      const typical = useMean ? vals.reduce((a, b) => a + b, 0) / vals.length : median(vals);
      s += ((f + r) % 2 === 0 ? 1 : -1) * -typical;
    }
  }
  return Math.abs(s) / 64;
}

const T = Array.from({ length: 12 }, (_, i) => 0.05 + (0.9 * i) / 11);

/** How strongly the 14 inner grid lines sit on edges in the photo. Higher is better. */
export function edgeScore(g: Gray, corners: Point[]): number {
  const h: Homography = boardToImage(corners);
  let s = 0;
  for (let k = 1; k < 8; k++) {
    for (let seg = 0; seg < 8; seg++) {
      for (const vertical of [true, false]) {
        const pts = T.map((t) => project(h, vertical ? { x: k, y: seg + t } : { x: seg + t, y: k }));
        const dx = pts[pts.length - 1].x - pts[0].x, dy = pts[pts.length - 1].y - pts[0].y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        // Strongest edge within 2 pixels across the line, so a line that is nearly right still gets credit.
        s += median(
          pts.map((p) => {
            let m = 0;
            for (let o = -2; o <= 2; o++) {
              const q = { x: p.x + o * nx, y: p.y + o * ny };
              m = Math.max(m, Math.abs(at(g, g.gx, q) * nx + at(g, g.gy, q) * ny) * (1 - 0.15 * Math.abs(o)));
            }
            return m;
          }),
        );
      }
    }
  }
  return s;
}

function refine(score: (c: Point[]) => number, start: Point[], steps: number[]): Point[] {
  let c = start.map((p) => ({ ...p }));
  let best = score(c);
  for (const st of steps) {
    let improved = true;
    let rounds = 0;
    while (improved && rounds++ < 60) {
      improved = false;
      // Moves: one corner at a time (0..3), or the whole grid together (4).
      for (let i = 0; i < 5; i++) {
        for (const axis of ['x', 'y'] as const) {
          for (const sgn of [-1, 1]) {
            const c2 = c.map((p) => ({ ...p }));
            for (let j = 0; j < 4; j++) if (i === 4 || j === i) c2[j][axis] += sgn * st;
            const v = score(c2);
            if (v > best) {
              best = v;
              c = c2;
              improved = true;
            }
          }
        }
      }
    }
  }
  return c;
}

/** Corners a1, h1, h8, a8 in the grey image's pixels, roughly placed. Returns snapped corners in the same pixels. */
export function snapCorners(g: Gray, corners: Point[]): Point[] {
  const sq = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y) / 8;
  const mx = corners.reduce((s, p) => s + p.x, 0) / 4, my = corners.reduce((s, p) => s + p.y, 0) / 4;
  let best = -Infinity;
  let c = corners;
  // Closest to the taps first, so a tie keeps the grid where the owner put it.
  const shifts = [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75];
  for (const k of [1, 0.9, 1.1]) {
    for (const dx of shifts) {
      for (const dy of shifts) {
        const c2 = corners.map((p) => ({ x: (p.x - mx) * k + mx + dx * sq, y: (p.y - my) * k + my + dy * sq }));
        const v = checkerScore(g, c2);
        if (v > best) {
          best = v;
          c = c2;
        }
      }
    }
  }
  c = refine((z) => checkerScore(g, z), c, [sq * 0.25, sq * 0.1]);
  c = refine((z) => checkerScore(g, z, WIDE, true), c, [sq * 0.06, sq * 0.03]);
  return refine((z) => edgeScore(g, z), c, [sq * 0.08, sq * 0.03, sq * 0.01]);
}

/** Snaps corners given in photo pixels, working on a copy at most 960 pixels on its long side. */
export function snapOnImage(image: CanvasImageSource, width: number, height: number, corners: Point[]): Point[] {
  const scale = Math.min(1, 960 / Math.max(width, height));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  const g = makeGray(w, h, ctx.getImageData(0, 0, w, h).data);
  return snapCorners(g, corners.map((p) => ({ x: p.x * scale, y: p.y * scale }))).map((p) => ({ x: p.x / scale, y: p.y / scale }));
}
