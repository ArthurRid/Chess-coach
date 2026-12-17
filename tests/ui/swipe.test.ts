import { describe, expect, it } from 'vitest';
import { nearestToCentre, swipeDirection } from '../../src/ui/components/swipe';

describe('swipe through moves', () => {
  it('a quick sideways swipe goes to the next or previous move', () => {
    expect(swipeDirection(-80, 10, 200)).toBe('next');
    expect(swipeDirection(90, -5, 300)).toBe('previous');
  });
  it('taps, slow drags and vertical scrolling are not swipes', () => {
    expect(swipeDirection(5, 3, 100)).toBeNull();
    expect(swipeDirection(-80, 0, 1500)).toBeNull();
    expect(swipeDirection(-60, 70, 200)).toBeNull();
  });
  it('picks the move closest to the middle of the strip', () => {
    expect(nearestToCentre([10, 60, 110, 160], 100)).toBe(2);
    expect(nearestToCentre([], 100)).toBe(-1);
  });
});
