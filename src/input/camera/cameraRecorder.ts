/**
 * Records a game from a phone camera in a fixed spot, with no tapping.
 *
 *  - The fast eye (LiveWatcher) looks at a small picture ~12 times a second
 *    and waits until hands are gone and the board is still.
 *  - Then the careful eye (the recogniser) reads only the squares that changed:
 *    empty, white or black.
 *  - The move tracker turns that into legal moves. Which piece is which is
 *    known from the starting position and the moves, never read from the picture.
 *
 * Every recorded move is passed on at once, so the game can be saved after each move.
 */
import { Chess } from 'chess.js';
import { findBoard } from './findBoard';
import { boardCorners, boardToImage, project, squaresInFront, type Point } from './geometry';
import { LiveWatcher, type Settled } from './liveWatcher';
import { colours, MoveTracker, type Belief, type TrackerEvent } from './moveTracker';
import { readBoard, readSquares, setUpSet, setupSamples } from './recognizer';
import { makeGray, snapOnImage, type Gray } from './snap';
import { lockIsSure, lockStart, polishLock } from './gridLock';
import { gridPattern } from './gridCheck';
import { squareBoxes } from './squares';

/** Width of the small picture the fast eye uses. */
const SMALL = 480;
/** Frames per second for the fast eye. */
const FPS = 12;
/** Seconds without an answer before the phone beeps. */
const UNSURE_BEEP_S = 15;
/** While nothing changes, a whole-board check this often (ms). */
const RECHECK_MS = 5000;

export type RecorderStatus =
  | { kind: 'watching' }
  | { kind: 'moving' }
  | { kind: 'thinking' }
  /** Something changed but it is not clear yet what was played. */
  | { kind: 'unsure'; seconds: number }
  /** What is on the board fits no legal move. `squares`: the changed squares that could not be explained. */
  | { kind: 'stuck'; squares: number[] }
  /** The phone or the board seems to have moved. */
  | { kind: 'bumped' };

export interface RecorderEvents {
  /** The move list changed (moves added, taken back or corrected). Save the game now. */
  onMoves(moves: string[], event: TrackerEvent): void;
  onStatus(status: RecorderStatus): void;
  /** Play the warning sound. */
  onBeep(): void;
  /** A still picture right after moves were recorded, for training photos (if wanted). */
  onPhoto?(frame: HTMLCanvasElement, corners: Point[], fen: string): void;
}

export interface StartResult {
  /** a1, h1, h8, a8 in pixels; null when the starting position could not be seen clearly. */
  corners: Point[] | null;
  /** Squares out of 64 where empty / white / black matched the starting position. */
  matched: number;
  /** The board is so small or flat in the picture that the far squares cannot be read reliably. */
  tooSmall?: boolean;
  /** Squares (a1 = 0) that still don't look like the starting position after learning the set. */
  wrong?: number[];
}

/** Squares out of 64 that must look right (after learning the set) before a checked grid is accepted. */
export const START_NEEDED = 60;

/** Height of the flattest square, as a share of the picture height: below this, far squares are too small to read. */
const MIN_SQUARE = 0.018;
/** How long most of the board may look different (an arm held over it) before the app decides the board moved. */
const BUMP_MS = 4000;

function smallestSquare(corners: Point[]): number {
  const H = boardToImage(corners);
  let min = Infinity;
  for (let s = 0; s < 64; s++) {
    const f = s % 8, r = Math.floor(s / 8);
    const ys = [project(H, { x: f, y: r }), project(H, { x: f + 1, y: r }), project(H, { x: f + 1, y: r + 1 }), project(H, { x: f, y: r + 1 })].map((p) => p.y);
    min = Math.min(min, Math.max(...ys) - Math.min(...ys));
  }
  return min;
}

function grab(video: HTMLVideoElement, width: number, height: number, canvas = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(video, 0, 0, width, height);
  return canvas;
}

const START_COLOURS = colours(new Chess());


const topColour = (p: readonly number[]) => (p[0] >= p[1] && p[0] >= p[2] ? 0 : p[1] >= p[2] ? 1 : 2);

/** Reads the board once and finds which corner is a1, by how well each turn matches the starting position. */
export async function bestTurn(frame: HTMLCanvasElement, snapped: Point[]): Promise<{ corners: Point[]; matched: number }> {
  const { width: w, height: h } = frame;
  // One reading is enough for all four turns: a square's picture does not depend on what it is called.
  const reading = await readBoard(frame, w, h, snapped, true);
  const centre = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const base = squareBoxes(snapped).map(centre);
  let best: { corners: Point[]; matched: number; turn: number } | null = null;
  for (let turn = 0; turn < 4; turn++) {
    const corners = boardCorners(snapped, turn);
    const boxes = squareBoxes(corners).map(centre);
    let matched = 0;
    boxes.forEach((c, s) => {
      // The same physical square in the turn-0 reading.
      let k = 0;
      let d = Infinity;
      base.forEach((b, i) => {
        const e = (b.x - c.x) ** 2 + (b.y - c.y) ** 2;
        if (e < d) {
          d = e;
          k = i;
        }
      });
      if (topColour(reading.squares[k].colour) === START_COLOURS[s]) matched++;
    });
    if (!best || matched > best.matched) best = { corners, matched, turn };
  }
  // A board read with white and black swapped fits the starting position just as well turned
  // round (that is how a1 ended up on Black's side). Plain brightness settles it: the light
  // pieces stand on White's side.
  const chosen = best!;
  const lift = whiteSideLift(frame, chosen.corners);
  if (lift < -LIFT_SURE) return { corners: boardCorners(snapped, (chosen.turn + 2) % 4), matched: chosen.matched };
  return { corners: chosen.corners, matched: chosen.matched };
}

/** How sure the brightness must be (0-255 scale) before it overrules the recogniser. */
const LIFT_SURE = 6;

/**
 * How much brighter White's two home ranks look than Black's, compared with the
 * empty middle ranks next to each, so uneven light across the board cancels out.
 * Positive: the light pieces are where these corners put White.
 */
export function whiteSideLift(frame: HTMLCanvasElement, corners: Point[]): number {
  const ctx = frame.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  const { width: w, height: h } = frame;
  const data = ctx.getImageData(0, 0, w, h).data;
  const H = boardToImage(corners);
  const ys = [[3, 3], [4, 3], [4, 4], [3, 4]].map(([x, y]) => project(H, { x, y }).y);
  const squareHeight = Math.max(...ys) - Math.min(...ys);
  const rankLight = (r: number) => {
    let sum = 0;
    let n = 0;
    for (let f = 0; f < 8; f++) {
      // A few points in the middle of the square and a little above it, where a piece stands.
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const p = project(H, { x: f + 0.3 + dx * 0.2, y: r + 0.3 + dy * 0.2 });
          for (const up of [0, 0.25]) {
            const x = Math.round(p.x);
            const y = Math.round(p.y - up * squareHeight);
            if (x < 0 || y < 0 || x >= w || y >= h) continue;
            const i = (y * w + x) * 4;
            sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            n++;
          }
        }
      }
    }
    return n ? sum / n : 0;
  };
  const white = (rankLight(0) + rankLight(1)) / 2 - (rankLight(2) + rankLight(3)) / 2;
  const black = (rankLight(7) + rankLight(6)) / 2 - (rankLight(5) + rankLight(4)) / 2;
  return white - black;
}

export interface BoardGuess {
  /** Where the grid seems to be (a1, h1, h8, a8 up to a turn), in frame pixels. Null: no board found. */
  corners: Point[] | null;
  /** True when the grid clearly fits better than any grid one square off. */
  sure: boolean;
  /** The board is so small or flat in the picture that the far squares cannot be read reliably. */
  tooSmall?: boolean;
}

function grayOf(frame: HTMLCanvasElement): { g: Gray; scale: number } {
  const scale = Math.min(1, 960 / Math.max(frame.width, frame.height));
  const w = Math.round(frame.width * scale), h = Math.round(frame.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(frame, 0, 0, w, h);
  return { g: makeGray(w, h, ctx.getImageData(0, 0, w, h).data), scale };
}

const scaled = (cs: Point[], k: number) => cs.map((p) => ({ x: p.x * k, y: p.y * k }));

/**
 * Step 1 of the start: finds the board and locks the grid onto the empty
 * middle of the starting position. The person then checks the grid (and drags
 * a corner if needed) before the game starts.
 */
export async function locateBoard(frame: HTMLCanvasElement): Promise<BoardGuess> {
  const { width: w, height: h } = frame;
  const found = await findBoard(frame, w, h);
  if (!found) return { corners: null, sure: false };
  const rough = boardCorners(found, 0);
  const snapped = snapOnImage(frame, w, h, rough);
  const { g, scale } = grayOf(frame);
  let lock = lockStart(g, scaled(snapped, scale));
  if (!lockIsSure(lock)) {
    // The snap can pull a grid a square the wrong way; start again from the finder's own corners.
    const other = lockStart(g, scaled(rough, scale));
    if (other.fit.score > lock.fit.score) lock = other;
  }
  const corners = scaled(lock.corners, 1 / scale);
  if (smallestSquare(corners) < MIN_SQUARE * h) return { corners, sure: false, tooSmall: true };
  return { corners, sure: lockIsSure(lock) };
}

/** How clearly the grid's empty middle shows light and dark squares (see gridCheck.gridPattern). */
export function patternOn(frame: HTMLCanvasElement, corners: Point[]): number {
  const { g, scale } = grayOf(frame);
  return gridPattern(g, scaled(corners, scale));
}

/** Polishes corners the person placed by hand: small moves only, never a whole square. */
export function polishCorners(frame: HTMLCanvasElement, corners: Point[]): Point[] {
  const { g, scale } = grayOf(frame);
  return scaled(polishLock(g, scaled(corners, scale)), 1 / scale);
}

/**
 * Step 2 of the start: works out which side is White from the starting
 * position, then adapts the recogniser to this set and light. `checked` means
 * the person confirmed the grid, so it is never moved a square.
 */
export async function startFrom(frame: HTMLCanvasElement, corners: Point[], checked: boolean, onStep: (text: string) => void): Promise<StartResult> {
  const { width: w, height: h } = frame;
  if (smallestSquare(corners) < MIN_SQUARE * h) return { corners: null, matched: 0, tooSmall: true };
  onStep('Reading the starting position…');
  let best = await bestTurn(frame, corners);
  // An unchecked grid can still land one square off (a checkerboard looks the same shifted by a
  // square). The starting position is known, so try the neighbouring grids too.
  if (!checked && best.matched < 60) {
    const H = boardToImage(corners);
    for (const [df, dr] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const shifted = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([x, y]) => project(H, { x: x + df, y: y + dr }));
      const t = await bestTurn(frame, shifted);
      if (t.matched > best.matched) best = t;
      if (best.matched >= 62) break;
    }
  }
  if (best.matched < (checked ? 48 : 52)) return { corners: null, matched: best.matched, wrong: wrongSquares((await readBoard(frame, w, h, best.corners, true)).squares) };
  onStep('Getting to know your chess set…');
  await setUpSet(await setupSamples(frame, w, h, best.corners));
  if (!checked) return best;
  // A checked grid must really show the starting position, square by square, with the set learnt.
  onStep('Checking every square…');
  const wrong = wrongSquares((await readBoard(frame, w, h, best.corners)).squares);
  if (64 - wrong.length < START_NEEDED) return { corners: null, matched: 64 - wrong.length, wrong };
  return { ...best, matched: 64 - wrong.length, wrong };
}

function wrongSquares(squares: ReadonlyArray<{ colour: readonly number[] }>): number[] {
  const out: number[] = [];
  squares.forEach((sq, s) => {
    if (topColour(sq.colour) !== START_COLOURS[s]) out.push(s);
  });
  return out;
}

/** Both steps without a person checking the grid (used by tests and the camera test page). */
export async function findStartingPosition(frame: HTMLCanvasElement, onStep: (text: string) => void): Promise<StartResult | null> {
  onStep('Looking for the board…');
  const guess = await locateBoard(frame);
  if (!guess.corners) return null;
  if (guess.tooSmall) return { corners: null, matched: 0, tooSmall: true };
  return startFrom(frame, guess.corners, false, onStep);
}

export class CameraRecorder {
  readonly tracker: MoveTracker;
  private watcher: LiveWatcher;
  private readonly small = document.createElement('canvas');
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private pending: Promise<void> = Promise.resolve();
  private stopped = false;
  private unsureSince = -1;
  private beeped = false;
  private lastRecheck = 0;
  private status: RecorderStatus['kind'] = 'watching';
  private lastRefind = -Infinity;
  private lostBeeped = false;
  /** When most of the board started to look different without settling back (-1: it does not). */
  private bigSince = -1;
  /** Looks in a row that changed something but gave no answer. */
  private fruitless = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private corners: Point[],
    moves: string[],
    private readonly events: RecorderEvents,
  ) {
    this.tracker = new MoveTracker(moves, { inFront: squaresInFront(corners) });
    this.watcher = this.newWatcher();
  }

  /** The board corners (a1, h1, h8, a8) in video pixels, for drawing the grid. */
  get boardCorners(): Point[] {
    return this.corners;
  }

  private get scale() {
    return Math.min(1, SMALL / (this.video.videoWidth || SMALL));
  }

  private get smallSize() {
    return { w: Math.round(this.video.videoWidth * this.scale), h: Math.round(this.video.videoHeight * this.scale) };
  }

  private newWatcher() {
    const { w, h } = this.smallSize;
    return new LiveWatcher(w, h, this.corners.map((p) => ({ x: p.x * this.scale, y: p.y * this.scale })));
  }

  start(): void {
    this.stopped = false;
    const tick = () => {
      if (this.stopped) return;
      this.timer = setTimeout(tick, 1000 / FPS);
      if (!this.busy) this.pending = this.step().catch(() => {
        if (!this.stopped) this.setStatus({ kind: 'stuck', squares: [] });
      });
    };
    tick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** Finish a frame already being read before the UI flushes the last move. */
  async drain(): Promise<void> {
    this.stop();
    await this.pending;
  }

  private setStatus(s: RecorderStatus) {
    if (s.kind === this.status && s.kind !== 'unsure') return;
    this.status = s.kind;
    this.events.onStatus(s);
  }

  private async step() {
    const { w, h } = this.smallSize;
    if (!w || !h) return;
    grab(this.video, w, h, this.small);
    const px = this.small.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    const now = performance.now();
    const settled = this.watcher.frame(px, now);
    if (this.watcher.state === 'moving') this.setStatus({ kind: 'moving' });
    if (this.unsureSince >= 0) {
      const seconds = (now - this.unsureSince) / 1000;
      if (seconds > 3) this.setStatus({ kind: 'unsure', seconds });
      if (seconds > UNSURE_BEEP_S && !this.beeped) {
        this.beeped = true;
        this.events.onBeep();
      }
    }
    if (settled) {
      this.busy = true;
      try {
        await this.look(settled, now);
      } finally {
        this.busy = false;
      }
    } else if (this.watcher.state === 'still' && this.unsureSince < 0 && now - this.lastRecheck > RECHECK_MS) {
      this.busy = true;
      try {
        await this.recheck(now);
      } finally {
        this.busy = false;
      }
    }
  }

  private async look(settled: Settled, now: number) {
    if (settled.bumped) {
      // Most of the board looks different. Usually that is an arm held still over the board
      // (from a low side view an arm covers half the picture of the board), so wait for it to
      // go. Only when it stays that way for a while has the phone or board really moved.
      if (this.bigSince < 0) this.bigSince = now;
      if (now - this.bigSince < BUMP_MS) {
        this.setStatus({ kind: 'moving' });
        this.watcher.lookAgain();
        return;
      }
      this.setStatus({ kind: 'bumped' });
      if (now - this.lastRefind > 3000) {
        this.lastRefind = now;
        await this.refind();
      } else this.watcher.lookAgain();
      return;
    }
    this.bigSince = -1;
    const S = settled.changed.flatMap((c, s) => (c ? [s] : []));
    if (S.length === 0) {
      if (this.status !== 'stuck') this.setStatus({ kind: 'watching' });
      this.unsureSince = -1;
      return;
    }
    this.setStatus({ kind: 'thinking' });
    const frame = grab(this.video, this.video.videoWidth, this.video.videoHeight);
    const readings = await readSquares(frame, frame.width, frame.height, this.corners, S);
    const before = colours(this.tracker.chess);
    const belief: Array<[number, number, number]> = before.map((c) => [c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0]);
    S.forEach((s, i) => (belief[s] = readings[i].colour));
    const event = this.tracker.observe(belief as Belief, settled.changed, settled.changedAt);
    if (!event) {
      if (this.unsureSince < 0) this.unsureSince = now;
      // After a few looks with no answer, squares that still look as recorded, or that the recogniser
      // cannot read clearly either way, were false alarms (a shadow, a nudged piece, a tall piece
      // reaching into the square behind it): stop looking at them.
      if (++this.fruitless >= 3) {
        const calm = S.filter((s, i) => {
          const p = readings[i].colour;
          return (topColour(p) === before[s] && p[before[s]] > 0.7) || Math.max(...p) < 0.8;
        });
        if (calm.length) this.watcher.accept(calm);
        if (calm.length === S.length) {
          this.unsureSince = -1;
          this.fruitless = 0;
          this.setStatus({ kind: 'watching' });
          return true;
        }
      }
      this.watcher.lookAgain();
      return;
    }
    this.fruitless = 0;
    if (event.type === 'stuck') {
      this.setStatus({ kind: 'stuck', squares: S });
      this.events.onBeep();
      this.watcher.lookAgain();
      return;
    }
    this.recorded(event, before, belief, S, frame);
  }

  /** After moves were recorded: tell the fast eye which squares are now as recorded. */
  private recorded(event: TrackerEvent, before: number[], belief: ReadonlyArray<readonly number[]>, S: number[], frame: HTMLCanvasElement) {
    const after = colours(this.tracker.chess);
    const accept: number[] = [];
    let open = false;
    for (let s = 0; s < 64; s++) {
      if (after[s] !== before[s]) accept.push(s);
      else if (S.includes(s)) {
        // Changed in the picture but not by the recorded moves: a false alarm if it still looks as recorded.
        const p = belief[s];
        if (topColour(p) === after[s] && p[after[s]] > 0.7) accept.push(s);
        else open = true;
      }
    }
    this.watcher.accept(accept);
    if (open) this.watcher.lookAgain();
    this.unsureSince = open ? performance.now() : -1;
    this.beeped = false;
    this.setStatus({ kind: 'watching' });
    this.events.onMoves(this.tracker.moves, event);
    this.events.onPhoto?.(frame, this.corners, this.tracker.chess.fen());
  }

  /** The player removed the last move by hand: its squares must be looked at again. */
  undo(): void {
    const before = colours(this.tracker.chess);
    if (!this.tracker.chess.undo()) return;
    const after = colours(this.tracker.chess);
    this.watcher.markChanged(
      before.flatMap((c, s) => (c !== after[s] ? [s] : [])),
      performance.now(),
    );
  }

  /** While nothing changes: read the whole board now and then, to catch a wrongly recorded move. */
  private async recheck(now: number) {
    this.lastRecheck = now;
    const frame = grab(this.video, this.video.videoWidth, this.video.videoHeight);
    const before = colours(this.tracker.chess);
    const reading = await readBoard(frame, frame.width, frame.height, this.corners);
    const belief = reading.squares.map((s) => s.colour);
    const event = this.tracker.recheck(belief);
    if (event) {
      this.recorded(event, before, belief, [], frame);
      this.watcher.reset();
    }
  }

  /** The camera was switched (front / back) or moved on purpose: find the board again from the recorded position. */
  async findAgain(): Promise<boolean> {
    this.busy = true;
    try {
      return await this.refind();
    } finally {
      this.busy = false;
    }
  }

  /** The phone or board moved: find the board again and check it still shows the recorded position. */
  private async refind(): Promise<boolean> {
    const frame = grab(this.video, this.video.videoWidth, this.video.videoHeight);
    const found = await findBoard(frame, frame.width, frame.height);
    if (found) {
      const expected = colours(this.tracker.chess);
      for (let turn = 0; turn < 4; turn++) {
        const corners = snapOnImage(frame, frame.width, frame.height, boardCorners(found, turn));
        const reading = await readBoard(frame, frame.width, frame.height, corners);
        const matched = reading.squares.filter((s, i) => topColour(s.colour) === expected[i]).length;
        if (matched >= 56) {
          this.corners = corners;
          this.tracker.setInFront(squaresInFront(corners));
          this.watcher = this.newWatcher();
          this.lostBeeped = false;
          this.setStatus({ kind: 'watching' });
          return true;
        }
      }
    }
    // Not found: keep the old grid and keep trying; tell the player once.
    if (!this.lostBeeped) this.events.onBeep();
    this.lostBeeped = true;
    this.watcher.lookAgain();
    return false;
  }
}
