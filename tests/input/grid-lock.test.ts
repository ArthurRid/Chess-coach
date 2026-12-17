import { describe, expect, it } from 'vitest';
import { boardToImage, homography, project, type Point } from '../../src/input/camera/geometry';
import { lockIsSure, lockStart } from '../../src/input/camera/gridLock';
import { makeGray, type Gray } from '../../src/input/camera/snap';

/** A board seen at an angle: light/dark squares, a plain border, pieces as blobs on ranks 1, 2, 7, 8. */
function boardImage(corners: Point[]): Gray {
  const w = 480, h = 360;
  const toBoard = homography(corners, [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 8 },
    { x: 0, y: 8 },
  ]);
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const b = project(toBoard, { x, y });
      let val = 70; // table
      if (b.x > -0.6 && b.x < 8.6 && b.y > -0.6 && b.y < 8.6) val = 150; // plain border
      if (b.x >= 0 && b.x < 8 && b.y >= 0 && b.y < 8) {
        const f = Math.floor(b.x), r = Math.floor(b.y);
        val = (f + r) % 2 === 0 ? 90 : 200;
        const dx = b.x - f - 0.5, dy = b.y - r - 0.5;
        if ((r <= 1 || r >= 6) && dx * dx + dy * dy < 0.1) val = r <= 1 ? 235 : 30;
      }
      v[y * w + x] = val;
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v[i];
  return makeGray(w, h, rgba);
}

const truth: Point[] = [
  { x: 400, y: 300 },
  { x: 350, y: 120 },
  { x: 150, y: 120 },
  { x: 80, y: 300 },
];

function cornerError(a: Point[], b: Point[]): number {
  // Same grid up to a turn of the corner list.
  let best = Infinity;
  for (let t = 0; t < 4; t++) best = Math.min(best, Math.max(...a.map((p, i) => Math.hypot(p.x - b[(i + t) % 4].x, p.y - b[(i + t) % 4].y))));
  return best;
}

describe('grid lock at the start', () => {
  const g = boardImage(truth);
  const H = boardToImage(truth);

  it('pulls a grid that is one square short on one side back onto the board', () => {
    const rough = [project(H, { x: 0, y: 0 }), project(H, { x: 7, y: 0 }), project(H, { x: 7, y: 8 }), project(H, { x: 0, y: 8 })];
    const r = lockStart(g, rough);
    expect(cornerError(r.corners, truth)).toBeLessThan(8);
    expect(lockIsSure(r)).toBe(true);
  });

  it('fixes a grid shifted by most of a square', () => {
    const rough = [{ x: 0.7, y: 0.4 }, { x: 8.7, y: 0.4 }, { x: 8.7, y: 8.4 }, { x: 0.7, y: 8.4 }].map((p) => project(H, p));
    const r = lockStart(g, rough);
    expect(cornerError(r.corners, truth)).toBeLessThan(8);
  });
});
