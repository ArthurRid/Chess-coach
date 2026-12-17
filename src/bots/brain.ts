/**
 * How a bot chooses a move:
 * 1. opening book: while the game follows one of its favourite lines, play the next move;
 * 2. human guess: Maia-3 lists the moves players of the bot's rating would play, with probabilities;
 * 3. taste: the probabilities are nudged towards the bot's style (capped, see lean.ts);
 * 4. safety check: a quick Stockfish look throws out moves far worse than a player of that level plays;
 * 5. pick: one of the remaining moves by chance, weighted by probability, with a natural thinking time.
 * "The Machine" skips all that and plays Stockfish's best move.
 */
import { Chess } from 'chess.js';
import type { Engine } from '../engine/types';
import { winPercentFromScore } from '../core/lichess/winPercent';
import { bookMove } from './book';
import { applyLean } from './lean';
import type { HumanModel } from './maia/model';
import type { BotMove, BotMoveRequest, BotPlayer, BotProfile, ConsideredMove } from './types';

/** Positions Stockfish looks at per candidate move in the safety check (about 0.04 s on an iPhone 13). */
export const SAFETY_NODES = 20_000;
/** The Machine searches as much as Lichess's analysis does per move. */
export const MACHINE_NODES = 1_000_000;
/** The safety check looks at the likeliest moves until they cover this much probability… */
export const CANDIDATE_MASS = 0.95;
/** …but never at more than this many moves. */
export const MAX_CANDIDATES = 8;
/** Moves Maia gives less than this are never played. */
export const MIN_PROBABILITY = 0.01;

/**
 * The largest drop in winning chances (percentage points, Lichess's scale) a bot of this rating may play.
 * Real beginners blunder a lot, so the check is loose at the bottom and strict at the top.
 * First guess; step 2 of the plan tunes it with test games.
 */
export function allowedDrop(rating: number): number {
  const points: [number, number][] = [
    [400, 70],
    [1000, 45],
    [1500, 30],
    [2000, 20],
    [2600, 12],
  ];
  if (rating <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [r1, d1] = points[i - 1];
    const [r2, d2] = points[i];
    if (rating <= r2) return d1 + ((d2 - d1) * (rating - r1)) / (r2 - r1);
  }
  return points[points.length - 1][1];
}

/** How long a bot seems to think: quick in the book, longer when several moves look reasonable. */
export function thinkingTime(source: BotMove['source'], options: number, random: () => number): number {
  if (source === 'book') return 500 + random() * 900;
  const base = 800 + Math.min(options, 5) * 350;
  return base + random() * base;
}

export interface BotDeps {
  model: HumanModel;
  engine: Engine;
  random?: () => number;
}

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion ?? '');

/** The bot's winning chances (0 to 100) after it plays `uci`. */
async function winAfter(engine: Engine, chess: Chess, uci: string): Promise<number> {
  const next = new Chess(chess.fen());
  next.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (next.isCheckmate()) return 100;
  if (next.isDraw()) return 50;
  const result = await engine.analyse(next.fen(), { nodes: SAFETY_NODES, multiPv: 1 });
  const score = result.lines[0]?.score;
  // The engine scores from the opponent's side (they move next).
  return score ? 100 - winPercentFromScore(score) : 50;
}

/** Picks one move, weighted by probability. */
function pick(moves: ConsideredMove[], random: () => number): ConsideredMove {
  const total = moves.reduce((a, b) => a + b.probability, 0);
  let r = random() * total;
  for (const m of moves) {
    r -= m.probability;
    if (r < 0) return m;
  }
  return moves[moves.length - 1];
}

export function createBot(profile: BotProfile, deps: BotDeps): BotPlayer {
  const random = deps.random ?? Math.random;

  async function chooseMove(request: BotMoveRequest): Promise<BotMove> {
    const started = performance.now();
    const chess = request.startFen ? new Chess(request.startFen) : new Chess();
    const played: string[] = [];
    for (const san of request.moves) played.push(uciOf(chess.move(san)));
    if (chess.isGameOver()) throw new Error('The game is already over.');

    const finish = (uci: string, source: BotMove['source'], considered: ConsideredMove[], options: number): BotMove => {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const computeMs = Math.round(performance.now() - started);
      const thinkMs = Math.max(computeMs, Math.round(thinkingTime(source, options, random)));
      return { uci, san: move.san, source, thinkMs, computeMs, considered };
    };

    if (profile.kind === 'engine') {
      const result = await deps.engine.analyse(chess.fen(), { nodes: MACHINE_NODES, multiPv: 1 });
      const uci = result.bestMove ?? uciOf(chess.moves({ verbose: true })[0]);
      return finish(uci, 'engine', [], 3);
    }

    if (!request.startFen) {
      const book = bookMove(profile.id, played, random);
      if (book) return finish(book, 'book', [], 1);
    }

    const elo = profile.maiaElo ?? profile.rating;
    const prediction = await deps.model.predict(request.moves, elo, request.opponentRating ?? elo, request.startFen);
    const leaned = applyLean(chess, prediction.moves, profile.lean, played.length);

    const candidates: ConsideredMove[] = [];
    let mass = 0;
    for (const m of leaned) {
      if (candidates.length >= MAX_CANDIDATES || mass >= CANDIDATE_MASS) break;
      if (candidates.length > 0 && m.probability < MIN_PROBABILITY) break;
      candidates.push({ uci: m.uci, probability: m.probability });
      mass += m.probability;
    }

    // Safety check: compare every candidate with Stockfish's own best move.
    const best = await deps.engine.analyse(chess.fen(), { nodes: SAFETY_NODES, multiPv: 1 });
    const bestWin = best.lines[0] ? winPercentFromScore(best.lines[0].score) : 50;
    for (const c of candidates) c.winPercent = await winAfter(deps.engine, chess, c.uci);
    const limit = profile.maxDrop ?? allowedDrop(profile.rating);
    const top = Math.max(bestWin, ...candidates.map((c) => c.winPercent ?? 0));
    for (const c of candidates) c.dropped = top - (c.winPercent ?? 0) > limit;
    let keep = candidates.filter((c) => !c.dropped);
    if (keep.length === 0) {
      // Every likely move is bad: play the least bad of them, as a human in trouble would.
      const least = candidates.reduce((a, b) => ((b.winPercent ?? 0) > (a.winPercent ?? 0) ? b : a));
      least.dropped = false;
      keep = [least];
    }
    return finish(pick(keep, random).uci, 'human', candidates, keep.length);
  }

  return { profile, chooseMove };
}
