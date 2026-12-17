/** Horizontal swipe detection for touch screens. Pure parts are exported for tests. */
import { useRef } from 'preact/hooks';

/** Smallest sideways finger movement (CSS pixels) that counts as a swipe. */
export const SWIPE_MIN_PX = 40;
/** Longest touch (ms) that still counts as a swipe rather than a slow drag. */
export const SWIPE_MAX_MS = 700;

/**
 * 'next' for a swipe to the left, 'previous' for a swipe to the right, null for a tap,
 * a slow drag or a mostly vertical movement (scrolling the page).
 */
export function swipeDirection(dx: number, dy: number, ms: number): 'next' | 'previous' | null {
  if (ms > SWIPE_MAX_MS || Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy)) return null;
  return dx < 0 ? 'next' : 'previous';
}

/** Touch handlers to spread on an element; calls back on a horizontal swipe. Disabled when `enabled` is false. */
export function useSwipe(onSwipe: (dir: 'next' | 'previous') => void, enabled = true) {
  // Kept in a ref so a re-render in the middle of a touch does not lose where it started.
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      start.current = enabled && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const s = start.current;
      start.current = null;
      if (!s || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const dir = swipeDirection(t.clientX - s.x, t.clientY - s.y, Date.now() - s.t);
      if (dir) onSwipe(dir);
    },
    onTouchCancel: () => {
      start.current = null;
    },
  };
}

/** Index of the item whose centre is closest to `centre` (all in the same coordinates); -1 if none. */
export function nearestToCentre(centres: ReadonlyArray<number>, centre: number): number {
  let best = -1;
  for (let i = 0; i < centres.length; i++) if (best < 0 || Math.abs(centres[i] - centre) < Math.abs(centres[best] - centre)) best = i;
  return best;
}
