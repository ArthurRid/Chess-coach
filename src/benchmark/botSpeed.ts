/**
 * Bot speed test: loads Maia-3 next to Stockfish and lets two bots play each other, to check that the
 * phone can hold both in memory and that a bot move takes well under a second to choose.
 */
import { Chess } from 'chess.js';
import { createBot } from '../bots/brain';
import type { HumanModel } from '../bots/maia/model';
import { botById } from '../bots/profiles';
import type { Engine } from '../engine/types';

const RUNNING_KEY = 'chess-coach:bot-test-running';
/** Plies in the test game. */
export const BOT_TEST_PLIES = 30;
/** The bots in the test game: one plain, one with a book and a taste. */
export const BOT_TEST_PLAYERS = ['ladder-1200', 'marguerite'] as const;

export interface BotSpeed {
  modelLoadMs: number;
  moves: number;
  /** Time Maia-3 took per move (average and slowest). */
  maiaAverageMs: number;
  maiaSlowestMs: number;
  /** Whole choice per move, including the Stockfish safety check (average and slowest). */
  moveAverageMs: number;
  moveSlowestMs: number;
  bookMoves: number;
  /** The test game, so a person can see the bots played sensibly. */
  pgnMoves: string;
}

const storage = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** True if Safari closed the page during the last bot test (usually: out of memory). Clears the note. */
export function botTestCrashedLastTime(): boolean {
  const s = storage();
  const crashed = !!s?.getItem(RUNNING_KEY);
  s?.removeItem(RUNNING_KEY);
  return crashed;
}

export async function measureBotSpeed(
  loadModel: () => Promise<HumanModel>,
  engine: Engine,
  onProgress: (text: string) => void,
): Promise<BotSpeed> {
  storage()?.setItem(RUNNING_KEY, String(Date.now()));
  try {
    onProgress('Loading Maia-3 (about 21 MB the first time)…');
    const loadStarted = performance.now();
    const model = await loadModel();
    const modelLoadMs = Math.round(performance.now() - loadStarted);

    // Times Maia separately from the safety check.
    const maiaTimes: number[] = [];
    const timed: HumanModel = {
      id: model.id,
      predict: async (...args) => {
        const r = await model.predict(...args);
        maiaTimes.push(r.timeMs);
        return r;
      },
    };
    const bots = BOT_TEST_PLAYERS.map((id) => createBot(botById(id)!, { model: timed, engine }));
    await engine.newGame();
    const chess = new Chess();
    const moveTimes: number[] = [];
    let bookMoves = 0;
    for (let ply = 0; ply < BOT_TEST_PLIES && !chess.isGameOver(); ply++) {
      onProgress(`Bot game: move ${Math.floor(ply / 2) + 1}…`);
      const move = await bots[ply % 2].chooseMove({ moves: chess.history() });
      chess.move(move.san);
      if (move.source === 'book') bookMoves++;
      else moveTimes.push(move.computeMs);
    }
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
    return {
      modelLoadMs,
      moves: chess.history().length,
      maiaAverageMs: avg(maiaTimes),
      maiaSlowestMs: Math.max(0, ...maiaTimes),
      moveAverageMs: avg(moveTimes),
      moveSlowestMs: Math.max(0, ...moveTimes),
      bookMoves,
      pgnMoves: chess.pgn({ newline: ' ' }).replace(/\[.*?\]\s*/g, '').trim(),
    };
  } finally {
    storage()?.removeItem(RUNNING_KEY);
  }
}
