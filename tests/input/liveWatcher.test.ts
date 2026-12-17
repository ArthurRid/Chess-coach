import { describe, expect, it } from 'vitest';
import { LiveWatcher } from '../../src/input/camera/liveWatcher';

const W = 320, H = 320, B = 40; // board 8 x 32 px squares from (32, 32)
const corners = [
  { x: B, y: H - B },
  { x: W - B, y: H - B },
  { x: W - B, y: B },
  { x: B, y: B },
];

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A picture of the board: `pieces` maps square index to 1 (white) or 2 (black); `hand` covers a rectangle. */
function draw(pieces: Map<number, number>, rand: () => number, opts: { light?: number; hand?: [number, number, number, number] } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  const q = (W - 2 * B) / 8;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = 90;
      const f = Math.floor((x - B) / q), r = 7 - Math.floor((y - B) / q);
      if (f >= 0 && f < 8 && r >= 0 && r < 8) {
        v = (f + r) % 2 ? 200 : 120;
        const p = pieces.get(r * 8 + f);
        if (p) {
          const cx = B + (f + 0.5) * q, cy = B + (7 - r + 0.5) * q;
          if ((x - cx) ** 2 + (y - cy) ** 2 < (0.38 * q) ** 2) v = p === 1 ? 235 : 40;
        }
      }
      if (opts.hand) {
        const [x0, y0, x1, y1] = opts.hand;
        if (x >= x0 && x < x1 && y >= y0 && y < y1) v = 170;
      }
      v = v * (opts.light ?? 1) + (rand() - 0.5) * 12;
      const i = (y * W + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  return px;
}

const sq = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;
const changedNames = (c: boolean[]) => c.flatMap((x, i) => (x ? [String.fromCharCode(97 + (i % 8)) + (Math.floor(i / 8) + 1)] : []));

function start() {
  const m = new Map<number, number>();
  for (let i = 0; i < 16; i++) m.set(i, 1);
  for (let i = 48; i < 64; i++) m.set(i, 2);
  return m;
}

describe('live watcher (fast eye)', () => {
  it('waits while a hand moves, then reports only the squares of the move', () => {
    const rand = rng(1);
    const w = new LiveWatcher(W, H, corners);
    let t = 0;
    let pieces = start();
    for (let i = 0; i < 8; i++) w.frame(draw(pieces, rand), (t += 70));
    // A hand comes over e2..e4 and moves the pawn.
    const results = [];
    for (let i = 0; i < 4; i++) results.push(w.frame(draw(pieces, rand, { hand: [150 + i * 3, 150, 230, 320] }), (t += 70)));
    pieces = new Map(pieces);
    pieces.delete(sq('e2'));
    pieces.set(sq('e4'), 1);
    for (let i = 0; i < 2; i++) results.push(w.frame(draw(pieces, rand, { hand: [150, 100, 230, 320 - i * 40] }), (t += 70)));
    expect(results.every((r) => r === null)).toBe(true);
    expect(w.state).toBe('moving');
    let settled = null;
    for (let i = 0; i < 8 && !settled; i++) settled = w.frame(draw(pieces, rand), (t += 70));
    expect(settled).not.toBeNull();
    expect(changedNames(settled!.changed)).toEqual(['e2', 'e4']);
    expect(settled!.bumped).toBe(false);
    // Reported once per still moment.
    expect(w.frame(draw(pieces, rand), (t += 70))).toBeNull();
  });

  it('ignores the room getting a bit lighter or darker', () => {
    const rand = rng(2);
    const w = new LiveWatcher(W, H, corners);
    let t = 0;
    const pieces = start();
    for (let i = 0; i < 6; i++) w.frame(draw(pieces, rand), (t += 70));
    let settled = null;
    for (let i = 0; i < 10; i++) settled = w.frame(draw(pieces, rand, { light: 1 + 0.01 * i }), (t += 70)) ?? settled;
    if (settled) expect(changedNames(settled.changed)).toEqual([]);
  });

  it('keeps an unrecorded move visible after accepting the recorded one', () => {
    const rand = rng(3);
    const w = new LiveWatcher(W, H, corners);
    let t = 0;
    let pieces = start();
    for (let i = 0; i < 6; i++) w.frame(draw(pieces, rand), (t += 70));
    pieces = new Map(pieces);
    pieces.delete(sq('e2'));
    pieces.set(sq('e4'), 1);
    w.frame(draw(pieces, rand, { hand: [150, 150, 230, 320] }), (t += 70));
    pieces.delete(sq('e7'));
    pieces.set(sq('e5'), 2);
    w.frame(draw(pieces, rand, { hand: [150, 0, 230, 160] }), (t += 70));
    let settled = null;
    for (let i = 0; i < 8 && !settled; i++) settled = w.frame(draw(pieces, rand), (t += 70));
    expect(changedNames(settled!.changed)).toEqual(['e2', 'e4', 'e5', 'e7']);
    // Order: white's squares changed first.
    expect(settled!.changedAt[sq('e2')]).toBeLessThan(settled!.changedAt[sq('e7')]);
    // Only 1.e4 was recorded so far.
    w.accept([sq('e2'), sq('e4')]);
    w.lookAgain();
    settled = null;
    for (let i = 0; i < 8 && !settled; i++) settled = w.frame(draw(pieces, rand), (t += 70));
    expect(changedNames(settled!.changed)).toEqual(['e5', 'e7']);
  });
});
