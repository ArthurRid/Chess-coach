/**
 * The "fast eye" of camera recording. Many times a second it compares a small
 * picture of the board with the previous one and with the picture taken when
 * the last move was recorded. That is cheap (no recogniser), so it can run on
 * every frame. It answers three questions:
 *  - Is something moving (a hand over the board)? Then wait.
 *  - Has the board been still for a moment? Then it is time to look carefully.
 *  - Which squares look different from the last recorded position, and since when?
 *
 * Pure logic on RGBA pixels, so it can be tested without a camera.
 */
import { boardToImage, project, type Point } from './geometry';

export interface WatcherOptions {
  /** How long the board must be still before a careful look (ms). Short, for blitz. */
  settleMs?: number;
  /** Smallest brightness difference (0..255, averaged over a square) that counts as a change. */
  minDiff?: number;
  /** A change this many times the square's usual noise counts too. */
  noiseFactor?: number;
}

export interface Settled {
  /** Square a1..h8 looks different from the last recorded position. */
  changed: boolean[];
  /** When each square last started to look different (ms), for the order of moves in a scramble. */
  changedAt: number[];
  /** Most of the board changed at once: the phone or the board was probably moved. */
  bumped: boolean;
}

export type WatcherState = 'moving' | 'still';

/** Sample points per square, in the square's own coordinates (0..1), away from the edges. */
const GRID = [0.2, 0.35, 0.5, 0.65, 0.8];
const SAMPLES = GRID.length * GRID.length;

export class LiveWatcher {
  private readonly opts: Required<WatcherOptions>;
  /** Pixel offsets (into the RGBA frame) of every sample, per square. */
  private readonly points: Int32Array;
  private readonly width: number;
  private reference: Float32Array | null = null;
  private previous: Float32Array | null = null;
  private last: Float32Array | null = null;
  /** Typical frame-to-frame difference per square while nothing moves (camera noise). */
  private readonly noise = new Float32Array(64).fill(4);
  private readonly differentSince = new Array<number>(64).fill(-1);
  /** Squares that count as changed until accepted, whatever the picture says (after an undo). */
  private readonly forced = new Set<number>();
  private stillSince = -1;
  private reported = false;
  state: WatcherState = 'moving';

  /** `corners`: a1, h1, h8, a8 in pixels of the frames that will be given. */
  constructor(width: number, height: number, corners: Point[], opts: WatcherOptions = {}) {
    this.opts = { settleMs: 300, minDiff: 14, noiseFactor: 4, ...opts };
    this.width = width;
    const h = boardToImage(corners);
    this.points = new Int32Array(64 * SAMPLES);
    for (let s = 0; s < 64; s++) {
      const f = s % 8, r = Math.floor(s / 8);
      let k = 0;
      for (const v of GRID) {
        for (const u of GRID) {
          const p = project(h, { x: f + u, y: r + v });
          const x = Math.min(width - 2, Math.max(1, Math.round(p.x)));
          const y = Math.min(height - 2, Math.max(1, Math.round(p.y)));
          this.points[s * SAMPLES + k++] = y * width + x;
        }
      }
    }
  }

  /** Colour samples (3x3 averaged, R G B) for every square. */
  private sample(rgba: Uint8ClampedArray): Float32Array {
    const out = new Float32Array(64 * SAMPLES * 3);
    const w = this.width;
    for (let i = 0; i < this.points.length; i++) {
      const c = this.points[i];
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += rgba[(c + dy * w + dx) * 4 + ch];
        out[i * 3 + ch] = sum / 9;
      }
    }
    return out;
  }

  /** Mean difference per square between two sample sets, after removing an overall brightness change. */
  private static diff(a: Float32Array, b: Float32Array): Float32Array {
    // Light changes (a cloud, auto exposure) shift every square alike: take out the median shift.
    const shifts = new Float32Array(64);
    for (let s = 0; s < 64; s++) {
      let d = 0;
      for (let i = s * SAMPLES * 3; i < (s + 1) * SAMPLES * 3; i++) d += a[i] - b[i];
      shifts[s] = d / (SAMPLES * 3);
    }
    const shift = [...shifts].sort((x, y) => x - y)[32];
    const out = new Float32Array(64);
    for (let s = 0; s < 64; s++) {
      let d = 0;
      for (let i = s * SAMPLES * 3; i < (s + 1) * SAMPLES * 3; i++) d += Math.abs(a[i] - b[i] - shift);
      out[s] = d / (SAMPLES * 3);
    }
    return out;
  }

  private threshold(s: number) {
    return Math.max(this.opts.minDiff, this.opts.noiseFactor * this.noise[s]);
  }

  /**
   * One camera frame. Returns a result once, when the board has just become
   * still after something moved (or at the very start).
   */
  frame(rgba: Uint8ClampedArray, now: number): Settled | null {
    const cur = this.sample(rgba);
    this.last = cur;
    if (!this.reference) {
      this.reference = cur;
      this.previous = cur;
      return null;
    }
    const motion = LiveWatcher.diff(cur, this.previous!);
    const fromRef = LiveWatcher.diff(cur, this.reference);
    this.previous = cur;

    let moving = 0;
    for (let s = 0; s < 64; s++) if (motion[s] > this.threshold(s)) moving++;
    for (let s = 0; s < 64; s++) {
      const different = fromRef[s] > this.threshold(s) || this.forced.has(s);
      if (!different) this.differentSince[s] = -1;
      else if (this.differentSince[s] < 0) this.differentSince[s] = now;
    }

    if (moving > 0) {
      this.state = 'moving';
      this.stillSince = -1;
      this.reported = false;
      return null;
    }
    // Still: learn how noisy each square is.
    for (let s = 0; s < 64; s++) this.noise[s] = 0.95 * this.noise[s] + 0.05 * motion[s];
    if (this.stillSince < 0) this.stillSince = now;
    if (now - this.stillSince < this.opts.settleMs || this.reported) return null;
    this.state = 'still';
    this.reported = true;
    const changed = this.differentSince.map((t) => t >= 0);
    const count = changed.filter(Boolean).length;
    return { changed, changedAt: this.differentSince.map((t) => Math.max(0, t)), bumped: count > 24 };
  }

  /** Ask for another careful look at the next still moment (e.g. the tracker wants a second opinion). */
  lookAgain(): void {
    this.reported = false;
    this.stillSince = -1;
  }

  /**
   * After moves were recorded: these squares now match the record, so the
   * current picture becomes their new "before". Other squares keep the old
   * picture, so a move not yet recorded still shows as a change.
   */
  accept(squares: Iterable<number>): void {
    if (!this.reference || !this.last) return;
    const ref = this.reference.slice();
    for (const s of squares) {
      ref.set(this.last.subarray(s * SAMPLES * 3, (s + 1) * SAMPLES * 3), s * SAMPLES * 3);
      this.differentSince[s] = -1;
      this.forced.delete(s);
    }
    this.reference = ref;
  }

  /** Treat these squares as changed until they are accepted again (after a move was undone by hand). */
  markChanged(squares: Iterable<number>, now: number): void {
    for (const s of squares) {
      this.forced.add(s);
      if (this.differentSince[s] < 0) this.differentSince[s] = now;
    }
    this.lookAgain();
  }

  /** Start again from the current picture (after setting up, or after the phone was moved). */
  reset(): void {
    if (this.last) this.reference = this.last;
    this.differentSince.fill(-1);
    this.forced.clear();
  }
}
