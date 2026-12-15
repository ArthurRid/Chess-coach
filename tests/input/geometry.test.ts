import { describe, expect, it } from 'vitest';
import { boardCorners, boardToImage, homography, project, squareCentre } from '../../src/input/camera/geometry';

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('board geometry', () => {
  it('maps the four corners exactly', () => {
    const from = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const to = [{ x: 100, y: 400 }, { x: 300, y: 380 }, { x: 260, y: 200 }, { x: 130, y: 210 }];
    const h = homography(from, to);
    from.forEach((p, i) => close(project(h, p), to[i]));
  });

  it('orders tapped corners as a1, h1, h8, a8 whatever the tap order', () => {
    const bl = { x: 50, y: 900 }, br = { x: 950, y: 880 }, tr = { x: 800, y: 300 }, tl = { x: 200, y: 310 };
    expect(boardCorners([tr, bl, tl, br])).toEqual([bl, br, tr, tl]);
    expect(boardCorners([tr, bl, tl, br], 1)).toEqual([br, tr, tl, bl]);
  });

  it('puts square centres inside the board in perspective', () => {
    const h = boardToImage([{ x: 0, y: 800 }, { x: 800, y: 800 }, { x: 600, y: 200 }, { x: 200, y: 200 }]);
    const a1 = squareCentre(h, 'a1');
    const h8 = squareCentre(h, 'h8');
    expect(a1.y).toBeGreaterThan(700);
    expect(h8.y).toBeLessThan(260);
    // Far rows look shorter: rank 8 squares are thinner than rank 1 squares.
    const r1 = project(h, { x: 0, y: 1 }).y - project(h, { x: 0, y: 0 }).y;
    const r8 = project(h, { x: 0, y: 8 }).y - project(h, { x: 0, y: 7 }).y;
    expect(Math.abs(r8)).toBeLessThan(Math.abs(r1));
  });
});
