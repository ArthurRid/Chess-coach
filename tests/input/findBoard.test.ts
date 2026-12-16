import { describe, expect, it } from 'vitest';
import { heatmapPeaks } from '../../src/input/camera/findBoard';

describe('board finder peaks', () => {
  it('finds the four corner marks with sub-cell precision, strongest first', () => {
    const hm = new Float32Array(64 * 64).fill(-8);
    const marks = [
      [10.5, 12.5, 4],
      [50, 11, 3],
      [52, 49, 2],
      [9, 51, 1],
    ];
    for (const [x, y, v] of marks) {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const cx = Math.floor(x) + dx, cy = Math.floor(y) + dy;
          const d2 = (cx + 0.5 - x) ** 2 + (cy + 0.5 - y) ** 2;
          hm[cy * 64 + cx] = Math.max(hm[cy * 64 + cx], v - d2 * 2);
        }
    }
    const p = heatmapPeaks(hm);
    expect(p).toHaveLength(4);
    p.forEach((q, i) => {
      expect(Math.abs(q.x - marks[i][0])).toBeLessThan(0.5);
      expect(Math.abs(q.y - marks[i][1])).toBeLessThan(0.5);
    });
    expect(p[0].score).toBeGreaterThan(p[3].score);
  });
});
