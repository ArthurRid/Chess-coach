import { describe, expect, test } from 'vitest';
import { checkGeometry, viewAngle } from '../../src/input/camera/gridCheck';

// Corners (a1, h1, h8, a8) of rendered boards, 640x480, camera 30 mm on a 36 mm sensor.
const renders: Array<[number, number[][]]> = [
  [50, [[211, 156], [172, 353], [468, 353], [429, 156]]],
  [28, [[320, 176], [143, 240], [320, 358], [497, 240]]],
];
const pts = (c: number[][]) => c.map(([x, y]) => ({ x, y }));

describe('setup check', () => {
  test('camera angle is estimated within a few degrees', () => {
    for (const [deg, c] of renders) expect(Math.abs(viewAngle(pts(c), 640, 480) - deg)).toBeLessThan(4);
  });
  test('a low camera is refused, a high one accepted', () => {
    expect(checkGeometry(pts(renders[0][1]), 640, 480).problems).toEqual([]);
    expect(checkGeometry(pts(renders[1][1]), 640, 480).problems).toContain('too-low');
  });
  test('a grid running out of the picture is refused', () => {
    expect(checkGeometry(pts([[547, 1165], [1688, 929], [1993, -97], [723, 808]]), 1920, 1440).problems).toEqual(['grid-off']);
  });
  test('a tiny board is refused', () => {
    expect(checkGeometry(pts([[300, 300], [360, 300], [350, 260], [310, 260]]), 640, 480).problems).toContain('too-small');
  });
});
