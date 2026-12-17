/**
 * Each bot's favourite openings (src/bots/books.json, built from the Lichess chess-openings data, CC0,
 * by scripts/build-bot-books.mjs). While the game still follows one of its lines, the bot plays the
 * next move of that line; branches that more lines go through are picked more often.
 */
import booksJson from './books.json';

type Side = 'white' | 'black';
const BOOKS = booksJson as Record<string, Partial<Record<Side, string[]>>>;

/** The book move for the bot, or null when the game has left its openings. `played` are UCI moves. */
export function bookMove(botId: string, played: string[], random: () => number): string | null {
  const side: Side = played.length % 2 === 0 ? 'white' : 'black';
  const lines = BOOKS[botId]?.[side];
  if (!lines) return null;
  const counts = new Map<string, number>();
  for (const line of lines) {
    const moves = line.split(' ');
    if (moves.length <= played.length) continue;
    if (played.every((m, i) => moves[i] === m)) {
      const next = moves[played.length];
      counts.set(next, (counts.get(next) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return null;
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  let r = random() * total;
  for (const [move, n] of counts) {
    r -= n;
    if (r < 0) return move;
  }
  return [...counts.keys()][counts.size - 1];
}
