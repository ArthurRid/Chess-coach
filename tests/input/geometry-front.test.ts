import { describe, expect, it } from 'vitest';
import { squaresInFront } from '../../src/input/camera/geometry';

describe('squares in front (side views)', () => {
  it('from above, nothing hides anything', () => {
    const top = [{ x: 0, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 0 }, { x: 0, y: 0 }];
    expect(squaresInFront(top).every((s) => s === -1)).toBe(true);
  });

  it('from the h-file side, e1 stands in front of d1', () => {
    // Seen from the h-file, low down: the h-file is nearest (bottom of the picture), the board looks flat.
    // Corners a1, h1, h8, a8: a1 far left, h1 near left, h8 near right, a8 far right.
    const side = [{ x: 220, y: 180 }, { x: 60, y: 330 }, { x: 600, y: 330 }, { x: 430, y: 180 }];
    const front = squaresInFront(side);
    expect(front[3]).toBe(4); // d1 -> e1
    expect(front[7]).toBe(-1); // h1 is nearest: nothing in front
  });
});
