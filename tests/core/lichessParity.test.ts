/**
 * Proves our port of Lichess's maths gives Lichess's own results.
 *
 * The fixture holds 148 public games analysed by Lichess's servers, with
 * Lichess's engine scores, its ?!/?/?? judgements, accuracy per player and
 * game-phase split. We feed Lichess's scores into our code and compare.
 */
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import fixture from '../fixtures/lichess-analysed-games.json';
import {
  boardFromFen,
  cp,
  divide,
  gameAccuracy,
  judgeMove,
  mate,
  mated,
  phaseAccuracies,
  whiteScoreFromEngine,
  type WhiteScore,
} from '../../src/core/lichess';

interface FixtureEval {
  eval?: number;
  mate?: number;
  best?: string;
  judgment?: string;
  hasVariation?: boolean;
}
interface FixtureGame {
  id: string;
  moves: string;
  analysis: FixtureEval[];
  players: Record<'white' | 'black', { inaccuracy: number; mistake: number; blunder: number; accuracy?: number; phases?: Record<string, number> } | null>;
  division: { middle?: number; end?: number };
}

const games = (fixture as { games: FixtureGame[] }).games;

/**
 * Lichess's JSON export leaves out the starting position's score (the engine's
 * eval of the initial position, usually +0.15 to +0.35). It only affects the
 * first move's accuracy. We use +0.20, and where an exact match depends on it,
 * the test checks that some realistic starting score reproduces Lichess exactly.
 */
const INITIAL: WhiteScore = cp(30);

/** Lichess exports mate 0 as "the side to move is checkmated" (lila Info.readScore). */
function toScore(e: FixtureEval | undefined, ply: number): WhiteScore | null {
  if (!e) return null;
  if (e.eval !== undefined) return cp(e.eval);
  if (e.mate === 0) return whiteScoreFromEngine(mated, ply % 2 === 0 ? 'white' : 'black');
  if (e.mate !== undefined) return mate(e.mate);
  return null;
}

function evalsWithInitial(game: FixtureGame, initial: WhiteScore = INITIAL): Array<WhiteScore | null> {
  return [initial, ...game.analysis.map((e, i) => toScore(e, i + 1))];
}

describe('Lichess parity on 148 Lichess-analysed games', () => {
  it('has the fixture', () => {
    expect(games.length).toBe(148);
  });

  it('gives exactly the same inaccuracy / mistake / blunder marks', () => {
    let compared = 0;
    const mismatches: string[] = [];
    for (const game of games) {
      const evals = evalsWithInitial(game);
      for (let i = 1; i < evals.length; i++) {
        const expected = game.analysis[i - 1]?.judgment ?? null;
        // Lichess only judges moves where the engine preferred another move; for moves it
        // did not judge we cannot tell from the export, so we assume "not best".
        const advice = judgeMove({ ply: i - 1, eval: evals[i - 1] }, { ply: i, eval: evals[i] }, false);
        const actual = advice?.judgement ?? null;
        compared++;
        if (actual !== expected) mismatches.push(`${game.id} ply ${i}: expected ${expected}, got ${actual}`);
      }
    }
    // Every mismatch must be a move we judged that Lichess skipped because it was the engine's best move.
    const wrong = mismatches.filter((m) => !/expected null/.test(m));
    expect(wrong).toEqual([]);
    // About 0.3% of moves: engine noise when the move played was the engine's own choice.
    expect(mismatches.length).toBeLessThan(compared * 0.005);
  });

  it('gives the same judgement counts per player (when best-move info is applied)', () => {
    for (const game of games) {
      const evals = evalsWithInitial(game);
      const counts = { white: { Inaccuracy: 0, Mistake: 0, Blunder: 0 }, black: { Inaccuracy: 0, Mistake: 0, Blunder: 0 } };
      for (let i = 1; i < evals.length; i++) {
        const lichessJudged = game.analysis[i - 1]?.hasVariation === true;
        const advice = judgeMove({ ply: i - 1, eval: evals[i - 1] }, { ply: i, eval: evals[i] }, !lichessJudged);
        if (advice) counts[i % 2 === 1 ? 'white' : 'black'][advice.judgement]++;
      }
      for (const color of ['white', 'black'] as const) {
        const p = game.players[color];
        if (!p) continue;
        expect([game.id, color, counts[color].Inaccuracy, counts[color].Mistake, counts[color].Blunder]).toEqual([
          game.id,
          color,
          p.inaccuracy,
          p.mistake,
          p.blunder,
        ]);
      }
    }
  });

  it('splits games into opening, middlegame and endgame at the same moves', () => {
    for (const game of games) {
      const chess = new Chess();
      const boards = [boardFromFen(chess.fen())];
      for (const san of game.moves.split(' ')) {
        chess.move(san);
        boards.push(boardFromFen(chess.fen()));
      }
      const division = divide(boards);
      expect([game.id, division.middle ?? undefined, division.end ?? undefined]).toEqual([
        game.id,
        game.division.middle,
        game.division.end,
      ]);
    }
  });

  it('computes the same game accuracy (Lichess shows it rounded)', () => {
    const off: string[] = [];
    let compared = 0;
    const matches = (game: FixtureGame, initial: WhiteScore) => {
      const accuracy = gameAccuracy(evalsWithInitial(game, initial));
      return (['white', 'black'] as const).every((color) => {
        const expected = game.players[color]?.accuracy;
        const ours = accuracy[color];
        return expected === undefined || (ours !== null && Math.round(ours) === expected);
      });
    };
    for (const game of games) {
      compared += (['white', 'black'] as const).filter((c) => game.players[c]?.accuracy !== undefined).length;
      if (matches(game, INITIAL)) continue;
      // Only the unknown starting score may explain a difference.
      const found = Array.from({ length: 41 }, (_, i) => cp(10 + i)).some((initial) => matches(game, initial));
      if (!found) off.push(game.id);
    }
    expect(compared).toBeGreaterThan(250);
    expect(off).toEqual([]);
  });

  it('computes the same accuracy per game phase', () => {
    const off: string[] = [];
    const matches = (game: FixtureGame, initial: WhiteScore) => {
      const division = { middle: game.division.middle ?? null, end: game.division.end ?? null };
      const ours = phaseAccuracies(evalsWithInitial(game, initial), division);
      return (['white', 'black'] as const).every((color) =>
        Object.entries(game.players[color]?.phases ?? {}).every(([phase, value]) => {
          const mine = ours[color][phase as 'opening'];
          return mine !== undefined && Math.round(mine) === value;
        }),
      );
    };
    for (const game of games) {
      if (matches(game, INITIAL)) continue;
      // Only the unknown starting score may explain a difference.
      const found = Array.from({ length: 41 }, (_, i) => cp(10 + i)).some((initial) => matches(game, initial));
      if (!found) off.push(game.id);
    }
    expect(off).toEqual([]);
  });
});
