import { describe, expect, it } from 'vitest';
import { makeGray, snapCorners } from '../../src/input/camera/snap';

/** A flat 8x8 board seen straight on: 60 px squares starting at (100, 80), a1 bottom-left and dark, on a mid-grey table. */
function boardImage() {
  const w = 700, h = 640, s = 60, x0 = 100, y0 = 80;
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 128;
      const f = Math.floor((x - x0) / s), rTop = Math.floor((y - y0) / s);
      if (f >= 0 && f < 8 && rTop >= 0 && rTop < 8) {
        const r = 7 - rTop; // rank index from the bottom
        v = (f + r) % 2 === 0 ? 70 : 220;
      }
      const i = (y * w + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  const truth = [
    { x: x0, y: y0 + 8 * s },
    { x: x0 + 8 * s, y: y0 + 8 * s },
    { x: x0 + 8 * s, y: y0 },
    { x: x0, y: y0 },
  ];
  return { g: makeGray(w, h, px), truth, s };
}

describe('grid snapping', () => {
  it('moves a grid that is almost half a square off back onto the squares', () => {
    const { g, truth, s } = boardImage();
    const tapped = truth.map((p, i) => ({ x: p.x + 0.4 * s + (i === 2 ? 0.1 * s : 0), y: p.y - 0.3 * s }));
    const snapped = snapCorners(g, tapped);
    if (process.env.DBG) throw new Error(JSON.stringify(snapped));
    snapped.forEach((p, i) => {
      expect(Math.abs(p.x - truth[i].x)).toBeLessThan(0.1 * s);
      expect(Math.abs(p.y - truth[i].y)).toBeLessThan(0.1 * s);
    });
  });

  it('leaves a correct grid where it is', () => {
    const { g, truth, s } = boardImage();
    const snapped = snapCorners(g, truth);
    snapped.forEach((p, i) => expect(Math.hypot(p.x - truth[i].x, p.y - truth[i].y)).toBeLessThan(0.1 * s));
  });
});
