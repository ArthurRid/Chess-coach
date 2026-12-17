/**
 * Per-game facts the Home, Games and Progress screens show: result from the
 * owner's point of view, and (for analysed games) accuracy, mistake counts and
 * the move that cost the most. Built from the stored analyses with the same
 * coach report the review screen uses.
 */
import type { SavedGame } from '../core/game/model';
import type { Color } from '../core/lichess/score';
import { isComplete, isUsable, type StoredAnalysis } from '../core/review/analysis';
import { buildReport, type GameReport, type MoveReview } from '../core/review/report';
import type { GameStore } from '../storage/types';

import { ENGINE_IDS } from '../engine';

/** A stored review can be shown if it was made by any engine build we ship (full or lite). */
export function savedReview(stored: StoredAnalysis | undefined, moves: ReadonlyArray<string>): StoredAnalysis | undefined {
  return ENGINE_IDS.map((id) => (isUsable(stored, moves, id) ? stored : undefined)).find(Boolean);
}

export type Outcome = 'won' | 'lost' | 'draw' | 'playing' | 'other';

export interface GameSummary {
  game: SavedGame;
  outcome: Outcome;
  /** The colour whose numbers we show: the owner's, or White when the owner did not play. */
  side: Color;
  report: GameReport | null;
  accuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  missed: number;
  /** The judged move by `side` that lost the most winning chance. */
  keyMove: MoveReview | null;
  /** How many judged moves or missed chances `side` has in total. */
  moments: number;
}

export function outcomeOf(game: SavedGame): Outcome {
  if (!game.finished) return 'playing';
  if (game.result === '1/2-1/2') return 'draw';
  if (game.result === '*' || !game.myColor) return 'other';
  const whiteWon = game.result === '1-0';
  return (game.myColor === 'white') === whiteWon ? 'won' : 'lost';
}

export const OUTCOME_WORD: Record<Outcome, string> = { won: 'Won', lost: 'Lost', draw: 'Draw', playing: 'Live', other: '–' };

export function opponentOf(game: SavedGame): string {
  if (game.myColor === 'white') return game.black;
  if (game.myColor === 'black') return game.white;
  return `${game.white} vs ${game.black}`;
}

export function versus(game: SavedGame): string {
  return game.myColor ? `vs ${opponentOf(game)}` : opponentOf(game);
}

export function summarise(game: SavedGame, analysis: StoredAnalysis | undefined): GameSummary {
  const side: Color = game.myColor ?? 'white';
  const base: GameSummary = { game, outcome: outcomeOf(game), side, report: null, accuracy: null, blunders: 0, mistakes: 0, inaccuracies: 0, missed: 0, keyMove: null, moments: 0 };
  if (!analysis || !isComplete(analysis)) return base;
  const report = buildReport(analysis);
  const mine = report.moves.filter((m) => m.color === side);
  let keyMove: MoveReview | null = null;
  for (const m of mine) if (m.judgement && (!keyMove || m.chanceBefore - m.chanceAfter > keyMove.chanceBefore - keyMove.chanceAfter)) keyMove = m;
  return {
    ...base,
    report,
    accuracy: report.accuracy[side],
    blunders: report.counts[side].Blunder,
    mistakes: report.counts[side].Mistake,
    inaccuracies: report.counts[side].Inaccuracy,
    missed: mine.filter((m) => m.missedChance).length,
    keyMove,
    moments: mine.filter((m) => m.judgement || m.missedChance).length,
  };
}

export async function loadSummaries(store: GameStore): Promise<GameSummary[]> {
  const games = await store.list();
  return Promise.all(
    games.map(async (g) => {
      const stored = (await store.getAnalysis(g.id)) as StoredAnalysis | undefined;
      return summarise(g, savedReview(stored, g.moves));
    }),
  );
}

/** "Today", "Yesterday" or "Sat 13 Dec". */
export function dayLabel(time: number, now = Date.now()): string {
  const d = new Date(time);
  const start = (t: number) => new Date(new Date(t).toDateString()).getTime();
  const days = Math.round((start(now) - start(time)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function moveCount(game: SavedGame): string {
  const n = Math.ceil(game.moves.length / 2);
  return `${n} move${n === 1 ? '' : 's'}`;
}

export interface Form {
  games: GameSummary[];
  accuracy: number | null;
  /** Change against the games before them (same number of games), or null if there are none. */
  change: number | null;
  blunders: number | null;
  mistakes: number | null;
  inaccuracies: number | null;
  missed: number | null;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Averages over analysed, finished games, oldest first in `games`. */
export function formOf(analysed: GameSummary[], previous: GameSummary[] = []): Form {
  const acc = analysed.map((s) => s.accuracy).filter((a): a is number => a !== null);
  const prevAcc = previous.map((s) => s.accuracy).filter((a): a is number => a !== null);
  const a = avg(acc);
  const p = avg(prevAcc);
  const per = (f: (s: GameSummary) => number) => (analysed.length ? analysed.reduce((t, s) => t + f(s), 0) / analysed.length : null);
  return {
    games: analysed,
    accuracy: a,
    change: a !== null && p !== null ? a - p : null,
    blunders: per((s) => s.blunders),
    mistakes: per((s) => s.mistakes),
    inaccuracies: per((s) => s.inaccuracies),
    missed: per((s) => s.missed),
  };
}

/** Analysed games, oldest first. */
export function analysedOldestFirst(all: GameSummary[]): GameSummary[] {
  return all.filter((s) => s.report && s.accuracy !== null).sort((a, b) => a.game.createdAt - b.game.createdAt);
}

export const fmt1 = (x: number | null) => (x === null ? '–' : x.toFixed(1));
