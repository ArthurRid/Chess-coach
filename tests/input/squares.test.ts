import { describe, expect, it } from 'vitest';
import { CLASSES, colourOf, EMPTY, squareBoxes, squareName, START_CLASSES } from '../../src/input/camera/squares';

describe('square crops', () => {
  it('cuts a straight-on board into tall boxes in a1..h8 order', () => {
    // Board 800 px wide, a1 at bottom-left, viewed straight from above.
    const boxes = squareBoxes([
      { x: 0, y: 800 },
      { x: 800, y: 800 },
      { x: 800, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(boxes).toHaveLength(64);
    // a1: square is x 0..100, y 700..800. 10% side padding, 1.3 squares above, 0.1 below.
    expect(boxes[0]).toEqual({ x: -10, y: 570, w: 120, h: 240 });
    // h8 is top-right.
    expect(boxes[63]).toEqual({ x: 690, y: -130, w: 120, h: 240 });
    expect(squareName(0)).toBe('a1');
    expect(squareName(63)).toBe('h8');
  });

  it('knows the starting position', () => {
    expect(START_CLASSES.map((c) => CLASSES[c]).slice(0, 8).join('')).toBe('RNBQKBNR');
    expect(CLASSES[START_CLASSES[60]]).toBe('k');
    expect(START_CLASSES.filter((c) => c === EMPTY)).toHaveLength(32);
    expect(colourOf(0)).toBe(1);
    expect(colourOf(11)).toBe(2);
    expect(colourOf(EMPTY)).toBe(0);
  });
});
