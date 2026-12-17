import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { classes, colours, MoveTracker, type Belief, type PieceBelief } from '../../src/input/camera/moveTracker';

const fixture = JSON.parse(readFileSync('tests/fixtures/lichess-analysed-games.json', 'utf8')) as { games: Array<{ moves: string }> };
const games = fixture.games.slice(0, 12).map((g) => g.moves.split(' ').slice(0, 80));

/** Small seeded random numbers, so the test is the same every run. */
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** What a camera might believe: mostly right, but `misread` of the squares confidently wrong. */
function look(cols: number[], rand: () => number, misread: number): Belief {
  return cols.map((c) => {
    const p: [number, number, number] = [0.06, 0.06, 0.06];
    if (rand() < misread) {
      const wrong = (c + 1 + Math.floor(rand() * 2)) % 3;
      p[wrong] = 0.75;
      p[c] = 0.19;
    } else p[c] = 0.88;
    return p;
  });
}

/** The camera averages a few frames per still moment: three noisy frames averaged. */
function settled(cols: number[], rand: () => number, misread: number): Belief {
  const a = look(cols, rand, misread), b = look(cols, rand, misread), c = look(cols, rand, misread);
  return cols.map((_, s) => [0, 1, 2].map((k) => (a[s][k] + b[s][k] + c[s][k]) / 3) as unknown as [number, number, number]);
}

/** Piece types: right only about half the time, as on the owner's photos. */
function types(cls: number[], rand: () => number): PieceBelief {
  return cls.map((c) => {
    const p = new Array<number>(13).fill(0.02);
    const top = rand() < 0.5 ? c : Math.floor(rand() * 13);
    p[top] += 0.45;
    p[c] += 0.15;
    return p;
  });
}

/** One look: the camera's belief plus which squares changed in the pictures (a few false alarms, rare misses). */
function see(t: MoveTracker, cols: number[], rand: () => number, misread: number) {
  const recorded = colours(t.chess);
  const changed = cols.map((c, s) => (c !== recorded[s] ? rand() > 0.01 : rand() < 0.02));
  return t.observe(look(cols, rand, misread), changed);
}

/**
 * Simulates the fast eye: it compares pictures with the picture taken when moves were last recorded,
 * so it knows nothing about the record itself. A wrongly recorded move is invisible to it; only the
 * occasional whole-board check (recheck) can catch that.
 */
class SimCamera {
  private ref: number[];
  private touched = new Array<number>(64).fill(-1);
  private ply = 0;
  constructor(private readonly pos: number[][], private readonly rand: () => number, private readonly cls?: number[][]) {
    this.ref = [...pos[0]];
  }

  /** The players make moves up to `ply`. */
  play(ply: number) {
    for (let j = this.ply + 1; j <= ply; j++) for (let s = 0; s < 64; s++) if (this.pos[j][s] !== this.pos[j - 1][s] && this.touched[s] < 0) this.touched[s] = j;
    this.ply = ply;
  }

  private changedNow() {
    return this.pos[this.ply].map((c, s) => this.touched[s] >= 0 || c !== this.ref[s]);
  }

  look(t: MoveTracker) {
    const changed = this.changedNow().map((c) => (c ? this.rand() > 0.01 : this.rand() < 0.02));
    const at = this.touched.map((x) => Math.max(0, x));
    const before = colours(t.chess);
    const belief = settled(this.pos[this.ply], this.rand, 0.06);
    const e = t.observe(belief, changed, at, this.cls ? types(this.cls[this.ply], this.rand) : undefined);
    if (e && e.type !== 'stuck') {
      const after = colours(t.chess);
      for (let s = 0; s < 64; s++) {
        const p = belief[s];
        const top = p[0] >= p[1] && p[0] >= p[2] ? 0 : p[1] >= p[2] ? 1 : 2;
        if (after[s] !== before[s] || (changed[s] && top === after[s] && p[top] > 0.7)) {
          this.ref[s] = this.pos[this.ply][s];
          this.touched[s] = -1;
        }
      }
    }
    return e;
  }

  /** The whole-board check, which the recorder makes only while nothing has changed. */
  recheck(t: MoveTracker) {
    if (this.changedNow().some(Boolean)) return null;
    const e = t.recheck(settled(this.pos[this.ply], this.rand, 0.06));
    if (e) {
      this.ref = [...this.pos[this.ply]];
      this.touched.fill(-1);
    }
    return e;
  }
}

function classesOf(moves: string[]): number[][] {
  const c = new Chess();
  const out = [classes(c)];
  for (const m of moves) {
    c.move(m);
    out.push(classes(c));
  }
  return out;
}

function positionsOf(moves: string[]): number[][] {
  const c = new Chess();
  const out = [colours(c)];
  for (const m of moves) {
    c.move(m);
    out.push(colours(c));
  }
  return out;
}

describe('move tracker', { timeout: 300_000 }, () => {
  it('records whole games correctly from noisy looks, one still moment per move', () => {
    const rand = rng(1);
    let wrong = 0;
    let sameEnd = 0;
    for (const moves of games) {
      const pos = positionsOf(moves);
      const cls = classesOf(moves);
      const t = new MoveTracker();
      const cam = new SimCamera(pos, rand, cls);
      for (let ply = 1; ply < pos.length; ply++) {
        cam.play(ply);
        // Two reads per still moment, as the camera gives.
        for (let k = 0; k < 2; k++) cam.look(t);
        cam.recheck(t);
      }
      for (let k = 0; k < 2; k++) cam.look(t);
      for (let k = 0; k < 2; k++) cam.recheck(t);
      if (t.chess.fen() === finalFen(moves)) sameEnd++;
      if (t.moves.join(' ') !== moves.join(' ')) {
        wrong++;
        let i = 0;
        while (t.moves[i] === moves[i]) i++;
        console.log(`normal: agree ${i}/${moves.length}, got ${t.moves.slice(i, i + 3).join(' ')} want ${moves.slice(i, i + 3).join(' ')}`);
      }
    }
    expect(wrong).toBe(0);
    expect(sameEnd).toBe(games.length);
  });

  it('catches up after a blitz scramble of up to 3 moves between looks', () => {
    // Between two looks the in-between positions are never seen, so some orders
    // (e.g. Be6 h3 Bg4 vs Bg4 h3 Be6) cannot be told apart at all. Those are fixed
    // after the game. What matters live: most games exact, and it stays in step.
    const rand = rng(2);
    let wrong = 0;
    let sameEnd = 0;
    for (const moves of games) {
      const pos = positionsOf(moves);
      const cls = classesOf(moves);
      const t = new MoveTracker();
      const cam = new SimCamera(pos, rand, cls);
      let ply = 0;
      while (ply < moves.length) {
        ply = Math.min(moves.length, ply + 1 + Math.floor(rand() * 3));
        cam.play(ply);
        for (let k = 0; k < 2; k++) cam.look(t);
        // Now and then, while nothing changes, a look at the whole board.
        cam.recheck(t);
      }
      for (let k = 0; k < 3; k++) cam.look(t);
      for (let k = 0; k < 2; k++) cam.recheck(t);
      if (t.chess.fen() === finalFen(moves)) sameEnd++;
      if (t.moves.join(' ') !== moves.join(' ')) {
        wrong++;
        let i = 0;
        while (t.moves[i] === moves[i]) i++;
        console.log(`scramble: agree ${i}/${moves.length}, got ${t.moves.slice(i, i + 3).join(' ')} want ${moves.slice(i, i + 3).join(' ')}`);
      }
    }
    console.log(`scramble: ${games.length - wrong}/${games.length} exact, ${sameEnd}/${games.length} same final position`);
    expect(wrong).toBeLessThanOrEqual(4);
    expect(sameEnd).toBeGreaterThanOrEqual(games.length - 2);
  });

  it('a whole-board check never changes a correct record', () => {
    const rand = rng(7);
    const moves = games[0].slice(0, 30);
    const pos = positionsOf(moves);
    const t = new MoveTracker(moves);
    for (let i = 0; i < 40; i++) expect(t.recheck(settled(pos[30], rand, 0.06))).toBeNull();
    expect(t.moves).toEqual(moves);
  });

  it('a whole-board check fixes a wrongly recorded move', () => {
    const rand = rng(8);
    const t = new MoveTracker(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']); // really Bb5
    const real = positionsOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])[5];
    const events = [0, 1, 2].map(() => t.recheck(settled(real, rand, 0.04)));
    expect(events).toContainEqual({ type: 'corrected', removed: ['Bc4'], added: ['Bb5'] });
    expect(t.moves.at(-1)).toBe('Bb5');
  });

  it('never adds a move while the board has not changed', () => {
    const rand = rng(3);
    const t = new MoveTracker(['e4', 'e5', 'Nf3']);
    const now = colours(t.chess);
    for (let i = 0; i < 50; i++) expect(see(t, now, rand, 0.04)).toBeNull();
    expect(t.moves).toHaveLength(3);
  });

  it('recognises a takeback', () => {
    const rand = rng(4);
    const t = new MoveTracker(['e4', 'e5', 'Nf3', 'Nc6']);
    const before = positionsOf(['e4', 'e5', 'Nf3'])[3];
    see(t, before, rand, 0.02);
    const e = see(t, before, rand, 0.02);
    expect(e).toEqual({ type: 'takeback', count: 1 });
    expect(t.moves).toEqual(['e4', 'e5', 'Nf3']);
    expect(t.takenBack).toEqual(['Nc6']);
  });

  it('reports being stuck when the board fits no legal continuation', () => {
    const rand = rng(5);
    const t = new MoveTracker(['e4']);
    const cols = colours(t.chess);
    cols[0] = 0; // a1 rook vanished
    cols[7] = 0; // h1 rook vanished
    cols[36] = 2; // and a black piece appeared on e5 next to... nothing legal does all this
    cols[35] = 1;
    const events = [0, 1, 2, 3].map(() => see(t, cols, rand, 0));
    expect(events).toContainEqual({ type: 'stuck' });
    expect(t.moves).toEqual(['e4']);
  });

  it('handles castling, en passant and promotion', () => {
    const rand = rng(6);
    const line = ['e4', 'd5', 'e5', 'f5', 'exf6', 'Nh6', 'fxg7', 'e6', 'gxh8=Q', 'Qe7', 'Nf3', 'Bd7', 'Bc4', 'Nc6', 'O-O', 'O-O-O'];
    const pos = positionsOf(line);
    const t = new MoveTracker();
    for (let ply = 1; ply < pos.length; ply++) {
      for (let k = 0; k < 3; k++) see(t, pos[ply], rand, 0.02);
    }
    expect(t.moves).toEqual(line);
  });
});

function finalFen(moves: string[]): string {
  const c = new Chess();
  for (const m of moves) c.move(m);
  return c.fen();
}

describe('regressions from real tests', () => {
  // Owner's first camera game (side view, low stand): 1.e4 e5 2.Qh5 kept beeping "move not found".
  // Rebuilt as a rendered video: seen from the h-file side, d1 is hidden behind the king, so the
  // pictures never show the queen leaving d1. These are the exact readings from that test.
  it('records Qh5 when the queen leaves a square the camera cannot see', () => {
    const inFront = new Array<number>(64).fill(-1);
    inFront[3] = 4; // seen from the h-file side, e1 stands in front of d1
    const t = new MoveTracker(['e4', 'e5'], { inFront });
    const now = colours(t.chess);
    const belief: Array<[number, number, number]> = now.map((c) => [c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0]);
    const readings: Array<[number, [number, number, number]]> = [
      [2, [0, 0.97, 0.03]], // c1
      [37, [0.34, 0.39, 0.27]], // f5
      [38, [0.89, 0.07, 0.05]], // g5
      [39, [0, 0.98, 0.02]], // h5
    ];
    const changed = new Array<boolean>(64).fill(false);
    for (const [s, p] of readings) {
      belief[s] = p;
      changed[s] = true;
    }
    const events = [0, 1, 2].map(() => t.observe(belief, changed));
    expect(events.filter(Boolean)[0]).toEqual({ type: 'moves', sans: ['Qh5'] });
    expect(t.moves).toEqual(['e4', 'e5', 'Qh5']);
  });

  it('does not let a piece leave unseen from a square nothing can hide', () => {
    const t = new MoveTracker(['e4', 'e5']); // top view: nothing is hidden
    const now = colours(t.chess);
    const belief: Array<[number, number, number]> = now.map((c) => [c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0]);
    const changed = new Array<boolean>(64).fill(false);
    belief[39] = [0, 0.98, 0.02]; // a white piece seems to appear on h5, nothing else changed
    changed[39] = true;
    for (let i = 0; i < 3; i++) t.observe(belief, changed);
    expect(t.moves).toEqual(['e4', 'e5']);
  });
});
