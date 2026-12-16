/**
 * Works out which moves were played from what the camera sees.
 *
 * Two inputs per look at the board:
 *  - which squares visibly changed since the last recorded position (from
 *    comparing pictures, which is fast and reliable), and
 *  - for those squares, what the recogniser believes is there (empty / white /
 *    black, with probabilities).
 * Squares that did not change are taken to be as they were. Then every legal
 * move, or short sequence of moves (a blitz scramble), that touches the changed
 * squares is scored by how well it explains them. A few misread squares cannot
 * create a wrong move, and castling, en passant and captures need no special
 * rules. Takebacks (the board returning to an earlier position) are recognised.
 *
 * Pure logic with no camera or clock, so it can be tested on recorded games.
 */
import { Chess, type Move } from 'chess.js';

/** Per square a1..h8: probabilities of [empty, white, black]. */
export type Belief = ReadonlyArray<readonly [number, number, number]>;
/** Optional per square a1..h8: probabilities of the 13 classes P R N B Q K p r n b q k empty (see squares.ts). */
export type PieceBelief = ReadonlyArray<ArrayLike<number>>;

export type TrackerEvent =
  | { type: 'moves'; sans: string[] }
  | { type: 'takeback'; count: number }
  /** A full-board check found an earlier decision wrong: `removed` moves were replaced by `added`. */
  | { type: 'corrected'; removed: string[]; added: string[] }
  /** The changed squares fit no legal continuation (a knocked-over piece, an illegal move, or a moved camera). */
  | { type: 'stuck' };

export interface TrackerOptions {
  /** Longest run of moves it will reconstruct at once (blitz scrambles, or catching up). */
  maxPlies?: number;
  /** Hypotheses kept per depth. */
  beam?: number;
  /** How much better (log-likelihood) a change must explain the board than "nothing happened". */
  margin?: number;
  /** How far the winner must be ahead of the runner-up. */
  lead?: number;
  /** A lead this big is accepted at once; smaller ones need a second look that agrees. */
  sure?: number;
  /** Changed squares allowed to disagree with the winner before the board counts as unexplained. */
  tolerance?: number;
  /** Unexplained looks in a row before reporting "stuck". */
  stuckAfter?: number;
  /**
   * For a camera looking from the side: for each square a1..h8, the square in front of it (nearer the
   * camera), or -1. A piece standing there can hide the square behind it.
   */
  inFront?: number[];
}

const EPS = 0.02;
/** Each extra move costs a little, so the simplest explanation wins ties. */
const PLY_COST = 0.5;
/** Changing a square where the pictures show no change is almost impossible. */
const UNSEEN_CHANGE = -6;
/** Moves in an order that contradicts when their squares changed. */
const ORDER_COST = 2;
/** A square that changed in the pictures but that the explanation never touches (false alarms do happen). */
const UNTOUCHED_CHANGE = 1;
/** A move starting or ending on a square where the pictures showed nothing happen. */
const UNSEEN_TOUCH = 3;
/**
 * A piece leaving a square where the pictures showed no change. From the side, a square can be hidden
 * behind a taller piece in front of it (d1 behind the king, seen from the h-file), so the queen leaving
 * it is never seen. That is allowed at a small cost, as long as its arrival is seen.
 */
const HIDDEN_LEAVE = -1.5;

/**
 * Piece types are read far less reliably than colours, so they only break ties, such as which of two
 * white pieces went where in a scramble.
 */
const TYPE_WEIGHT = 0.3;
/** How much better a corrected record must explain the whole board (seen twice) before it replaces the old one. */
const RECHECK_GAIN = 4;
const TYPE_ORDER = 'PRNBQKprnbqk';

/** Class 0..12 (P R N B Q K p r n b q k empty) for every square a1..h8. */
export function classes(chess: Chess): number[] {
  const out = new Array<number>(64).fill(12);
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[7 - r][f];
      if (p) out[r * 8 + f] = TYPE_ORDER.indexOf(p.color === 'w' ? p.type.toUpperCase() : p.type);
    }
  }
  return out;
}

/** 0 empty, 1 white, 2 black for every square a1..h8. */
export function colours(chess: Chess): number[] {
  const out = new Array<number>(64).fill(0);
  const board = chess.board(); // rank 8 first
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[7 - r][f];
      if (p) out[r * 8 + f] = p.color === 'w' ? 1 : 2;
    }
  }
  return out;
}

const index = (sq: string) => (Number(sq[1]) - 1) * 8 + (sq.charCodeAt(0) - 97);

interface Hypothesis {
  sans: string[];
  score: number;
  bad: number;
  /** The resulting position: in a scramble, two move orders can lead to the same board. */
  board: string;
  moves: Move[];
  orderCost: number;
}

/** What the tracker made of its last look, for the diagnostics screen. */
export interface LookReport {
  changed: string[];
  /** Best explanations, best first. */
  candidates: Array<{ moves: string; score: number; bad: number }>;
  /** How well "nothing was played" explains the look. */
  nothing: { score: number; bad: number };
  verdict: string;
}

const squareName = (s: number) => String.fromCharCode(97 + (s % 8)) + (Math.floor(s / 8) + 1);

export class MoveTracker {
  /** The last look, explained (for diagnostics). */
  lastLook: LookReport | null = null;
  readonly chess: Chess;
  private readonly opts: Required<TrackerOptions>;
  private pending: string | null = null;
  private unexplained = 0;
  private disagreeing = 0;
  /** Moves removed by takebacks, newest last, so a mistaken takeback can be restored. */
  readonly takenBack: string[] = [];

  constructor(moves: string[] = [], opts: TrackerOptions = {}) {
    this.opts = { maxPlies: 6, beam: 48, margin: 2.5, lead: 2, sure: 7, tolerance: 1, stuckAfter: 4, inFront: [], ...opts };
    this.chess = new Chess();
    for (const m of moves) this.chess.move(m);
  }

  /** The camera moved: which squares can hide which (see TrackerOptions.inFront). */
  setInFront(inFront: number[]): void {
    this.opts.inFront = inFront;
  }

  get moves(): string[] {
    return this.chess.history();
  }

  /**
   * One settled look. `changed[s]` says whether square s looks different from
   * the last recorded position; `belief` matters only on those squares.
   * `changedAt[s]`, if given, is when square s last changed: in a scramble it
   * tells the order of the moves, which the final board alone cannot.
   */
  observe(belief: Belief, changed: readonly boolean[], changedAt?: readonly number[], pieces?: PieceBelief): TrackerEvent | null {
    const o = this.opts;
    const S: number[] = [];
    for (let s = 0; s < 64; s++) if (changed[s]) S.push(s);
    if (S.length === 0) {
      this.pending = null;
      this.unexplained = 0;
      return null;
    }
    const current = colours(this.chess);
    /** How well a position explains the changed squares; also counts squares it gets wrong. */
    /** `types`: also use piece types, read from this.chess, which must then be at the position being scored. */
    const fit = (cols: number[], types = true) => {
      let score = 0;
      let bad = 0;
      const cls = pieces && types ? classes(this.chess) : null;
      for (const s of S) {
        const p = belief[s];
        score += Math.log(p[cols[s]] + EPS);
        if (cls && pieces) score += TYPE_WEIGHT * Math.log(pieces[s][cls[s]] + 0.05);
        const top = p[0] >= p[1] && p[0] >= p[2] ? 0 : p[1] >= p[2] ? 1 : 2;
        if (top !== cols[s]) bad++;
      }
      for (let s = 0; s < 64; s++) {
        if (!changed[s] && cols[s] !== current[s]) {
          const front = o.inFront[s] ?? -1;
          // Only a square that a piece in front of it can hide (in the recorded position).
          if (cols[s] === 0 && front >= 0 && current[front] !== 0) score += HIDDEN_LEAVE;
          else {
            score += UNSEEN_CHANGE;
            bad++;
          }
        }
      }
      return { score, bad };
    };
    const top = (p: readonly number[]) => (p[0] >= p[1] && p[0] >= p[2] ? 0 : p[1] >= p[2] ? 1 : 2);
    const looksDifferent = belief.map((p, s) => changed[s] && top(p) !== current[s]);
    const now = fit(current);
    for (const s of S) now.score -= looksDifferent[s] ? UNTOUCHED_CHANGE : UNTOUCHED_CHANGE / 2;
    /** Penalty for changed squares no move explains, and for moves through squares that never changed. */
    const untouched = (moves: Move[]) => {
      const hit = new Set<number>();
      for (const m of moves) {
        hit.add(index(m.from));
        hit.add(index(m.to));
        if (m.flags.includes('e')) hit.add(index(m.to[0] + m.from[1]));
        if (m.flags.includes('k')) for (const sq of m.color === 'w' ? ['h1', 'f1'] : ['h8', 'f8']) hit.add(index(sq));
        if (m.flags.includes('q')) for (const sq of m.color === 'w' ? ['a1', 'd1'] : ['a8', 'd8']) hit.add(index(sq));
      }
      // Only squares that now look different need explaining; a false alarm that still looks the same does not.
      // (A changed square that still looks the same counts half: it may be a recapture, or a false alarm.)
      let penalty = 0;
      for (const s of S) if (!hit.has(s)) penalty += looksDifferent[s] ? UNTOUCHED_CHANGE : UNTOUCHED_CHANGE / 2;
      // Arrivals must be seen; a departure may be hidden behind a piece in front (see HIDDEN_LEAVE).
      const arrivals = new Set(moves.map((m) => index(m.to)));
      const hideable = (sq: number) => (o.inFront[sq] ?? -1) >= 0 && current[o.inFront[sq]] !== 0;
      for (const sq of hit) if (!changed[sq] && (arrivals.has(sq) || !hideable(sq))) penalty += UNSEEN_TOUCH;
      return penalty;
    };

    // Only moves that start or end on a changed square can be what happened.
    const touches = (m: Move) => changed[index(m.from)] || changed[index(m.to)];
    const candidates = () => this.chess.moves({ verbose: true }).filter((m) => (!m.promotion || m.promotion === 'q') && touches(m));

    const all: Hypothesis[] = [];
    let frontier: Hypothesis[] = [{ sans: [], score: 0, bad: 0, board: '', moves: [], orderCost: 0 }];
    for (let depth = 1; depth <= o.maxPlies && frontier.length; depth++) {
      const next: Hypothesis[] = [];
      for (const h of frontier) {
        for (const san of h.sans) this.chess.move(san);
        for (const m of candidates()) {
          this.chess.move(m);
          const f = fit(colours(this.chess));
          let order = 0;
          if (changedAt && h.moves.length) {
            // Small penalty when this move's squares changed before the previous move's did.
            const when = (mv: Move) => Math.max(changedAt[index(mv.from)], changedAt[index(mv.to)]);
            if (when(m) < when(h.moves[h.moves.length - 1])) order = ORDER_COST;
          }
          const moves = [...h.moves, m];
          next.push({
            sans: [...h.sans, m.san],
            moves,
            score: f.score - PLY_COST * depth - order - h.orderCost - untouched(moves),
            orderCost: h.orderCost + order,
            bad: f.bad,
            board: this.chess.fen().split(' ')[0],
          });
          this.chess.undo();
        }
        for (let i = 0; i < h.sans.length; i++) this.chess.undo();
      }
      next.sort((a, b) => b.score - a.score);
      // Keep one move order per resulting board.
      const seen = new Set<string>();
      frontier = next.filter((h) => !seen.has(h.board) && !!seen.add(h.board)).slice(0, o.beam);
      all.push(...frontier);
      // Look deeper only while the changed squares are still unexplained.
      if (frontier[0] && frontier[0].bad === 0) break;
    }

    // Takebacks: the board looks like the position one or two moves ago.
    const history = this.chess.history();
    const probe = new Chess();
    const earlier: number[][] = [colours(probe)];
    for (const san of history) {
      probe.move(san);
      earlier.push(colours(probe));
    }
    for (let count = 1; count <= Math.min(2, history.length); count++) {
      const f = fit(earlier[history.length - count], false);
      all.push({ sans: [`back:${count}`], score: f.score - PLY_COST * (count + 1), bad: f.bad, board: `back:${count}`, moves: [], orderCost: 0 });
    }
    all.sort((a, b) => b.score - a.score);
    const best = all[0];
    const report: LookReport = {
      changed: S.map(squareName),
      candidates: all.slice(0, 5).map((h) => ({ moves: h.sans.join(' '), score: +h.score.toFixed(1), bad: h.bad })),
      nothing: { score: +now.score.toFixed(1), bad: now.bad },
      verdict: '',
    };
    this.lastLook = report;

    if (!best || best.score - now.score < o.margin || best.bad > o.tolerance) {
      // Inconclusive (a blurry look, a half-visible hand): keep any pending decision waiting.
      report.verdict = !best
        ? 'no legal move touches the changed squares'
        : best.bad > o.tolerance
          ? `best explanation still gets ${best.bad} squares wrong`
          : 'not clearly better than "nothing happened"';
      if (now.bad > o.tolerance && (!best || best.bad > o.tolerance)) {
        this.unexplained++;
        if (this.unexplained === o.stuckAfter) return { type: 'stuck' };
      }
      return null;
    }
    // Takeback: only when it clearly beats every forward explanation, confirmed by a second look.
    if (best.sans[0].startsWith('back:')) {
      const rival = all.find((h) => h.board !== best.board);
      const lead = best.score - Math.max(now.score, rival?.score ?? -Infinity);
      report.verdict = 'take-back not clear enough yet';
      if (lead < o.lead) return null;
      if (lead < o.sure && this.pending !== best.board) {
        this.pending = best.board;
        report.verdict = 'take-back: waiting for a second look';
        return null;
      }
      report.verdict = 'take-back';
      this.pending = null;
      this.unexplained = 0;
      const count = Number(best.sans[0].slice(5));
      for (let i = 0; i < count; i++) {
        const m = this.chess.undo();
        if (m) this.takenBack.push(m.san);
      }
      return { type: 'takeback', count };
    }

    // Commit only the moves that every plausible explanation agrees on. During a scramble the first
    // moves become certain while the later ones are still settling, so the record keeps up.
    const plausible = all.filter((h) => h.score >= best.score - o.lead);
    report.verdict = '"nothing happened" is still plausible';
    if (now.score >= best.score - o.lead) return null;
    let agreed = best.sans.length;
    for (const h of plausible) {
      if (h.sans[0].startsWith('back:')) {
        agreed = 0;
        break;
      }
      let i = 0;
      while (i < agreed && i < h.sans.length && h.sans[i] === best.sans[i]) i++;
      // A plausible shorter explanation means the later moves are not certain yet.
      agreed = Math.min(agreed, i);
    }
    report.verdict = 'several different explanations are plausible';
    if (agreed === 0) return null;
    const commit = best.sans.slice(0, agreed);
    const key = commit.join(' ');
    const lead = best.score - Math.max(now.score, plausible.find((h) => h.sans.slice(0, agreed).join(' ') !== key)?.score ?? -Infinity);
    if (lead < o.sure && this.pending !== key) {
      this.pending = key;
      report.verdict = `${key}: waiting for a second look`;
      return null;
    }
    report.verdict = `recorded ${key}`;
    this.pending = null;
    this.unexplained = 0;
    for (const san of commit) this.chess.move(san);
    return { type: 'moves', sans: commit };
  }

  /**
   * An occasional look at the whole board (all 64 squares), to catch a wrong decision: in a fast
   * scramble the in-between positions are never seen, so a move can be recorded wrongly, and the
   * picture comparison alone would never notice. If the board keeps disagreeing with the record,
   * the last few moves are worked out again from what is on the board now.
   */
  recheck(belief: Belief, pieces?: PieceBelief): TrackerEvent | null {
    const top = (p: readonly number[]) => (p[0] >= p[1] && p[0] >= p[2] ? 0 : p[1] >= p[2] ? 1 : 2);
    const current = colours(this.chess);
    // Only confident disagreements count; the recogniser misreads a square now and then.
    const wrong = belief.filter((p, s) => top(p) !== current[s] && p[top(p)] > 0.8).length;
    if (wrong < 2) {
      this.disagreeing = 0;
      return null;
    }
    if (++this.disagreeing < 2) return null;
    const fitAll = (types: boolean) => {
      const cols = colours(this.chess);
      const cls = pieces && types ? classes(this.chess) : null;
      let score = 0;
      for (let s = 0; s < 64; s++) {
        score += Math.log(belief[s][cols[s]] + EPS);
        if (cls && pieces) score += TYPE_WEIGHT * Math.log(pieces[s][cls[s]] + 0.05);
      }
      return score;
    };
    const keep = fitAll(true);
    const history = this.chess.history();
    let best: { back: number; sans: string[]; score: number } | null = null;
    // Replace the last 1-3 recorded moves by the same number of other moves. (Never more moves: moves
    // not recorded yet are the job of observe(), which knows the order in which squares changed.)
    for (let back = 1; back <= Math.min(3, history.length); back++) {
      for (let i = 0; i < back; i++) this.chess.undo();
      let frontier: { sans: string[]; score: number }[] = [{ sans: [], score: 0 }];
      for (let depth = 1; depth <= back; depth++) {
        const next: { sans: string[]; score: number; board: string }[] = [];
        for (const h of frontier) {
          for (const san of h.sans) this.chess.move(san);
          for (const m of this.chess.moves({ verbose: true })) {
            if (m.promotion && m.promotion !== 'q') continue;
            this.chess.move(m);
            next.push({ sans: [...h.sans, m.san], score: fitAll(depth === back), board: this.chess.fen().split(' ')[0] });
            this.chess.undo();
          }
          for (let i = 0; i < h.sans.length; i++) this.chess.undo();
        }
        next.sort((a, b) => b.score - a.score);
        const seen = new Set<string>();
        frontier = next.filter((h) => !seen.has(h.board) && !!seen.add(h.board)).slice(0, 16);
      }
      const h = frontier[0];
      // Going further back is less likely to be needed.
      const score = h ? h.score - (back - 1) : -Infinity;
      if (h && h.sans.join(' ') !== history.slice(history.length - back).join(' ') && (!best || score > best.score)) {
        best = { back, sans: h.sans, score };
      }
      for (const san of history.slice(history.length - back)) this.chess.move(san);
    }
    // Replace the record only when the new version explains the board far better.
    if (!best || best.score - keep < RECHECK_GAIN) return null;
    const removed: string[] = [];
    for (let i = 0; i < best.back; i++) removed.unshift(this.chess.undo()!.san);
    for (const san of best.sans) this.chess.move(san);
    this.disagreeing = 0;
    this.pending = null;
    this.unexplained = 0;
    return { type: 'corrected', removed, added: best.sans };
  }
}
