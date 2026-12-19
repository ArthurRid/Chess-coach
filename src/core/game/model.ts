/** A saved game. Moves are stored in SAN so the PGN can always be rebuilt. */
import { startClock, type Control, type Clock } from './clock';
import { Chess } from 'chess.js';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type PlayerColor = 'white' | 'black';

export interface SavedGame {
  clock?: Clock;
  id: string;
  createdAt: number;
  updatedAt: number;
  white: string;
  black: string;
  /** Which side the owner played, if they played. */
  myColor: PlayerColor | null;
  /** PGN date, e.g. "2026.12.15". */
  date: string;
  event: string;
  result: GameResult;
  /** How the game ended, in words ("Checkmate", "Resignation", ...). */
  termination?: string;
  moves: string[];
  finished: boolean;
  /** Set when moved to the bin; the game is purged 30 days later. */
  deletedAt?: number;
  /** Increments on every save; used to merge backups safely. */
  revision: number;
  /** Set when the opponent is one of the app's bots. */
  bot?: { id: string; name: string; rating: number };
}

export function newGameId(): string {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function pgnDate(time: number): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

export function createGame(options: {
  white: string;
  black: string;
  myColor: PlayerColor | null;
  control?: Control;
  now?: number;
  bot?: SavedGame['bot'];
}): SavedGame {
  const now = options.now ?? Date.now();
  return {
    ...(options.control?.base ? { clock: startClock(options.control, now) } : {}),
    id: newGameId(),
    createdAt: now,
    updatedAt: now,
    white: options.white.trim() || 'White',
    black: options.black.trim() || 'Black',
    myColor: options.myColor,
    date: pgnDate(now),
    event: options.bot ? 'Game against a bot' : 'Casual game',
    result: '*',
    moves: [],
    finished: false,
    revision: 0,
    ...(options.bot ? { bot: options.bot } : {}),
  };
}

/** Replays the moves; throws if any move is illegal. */
export function replay(game: Pick<SavedGame, 'moves'>): Chess {
  const chess = new Chess();
  for (const san of game.moves) chess.move(san);
  return chess;
}

export function toPgn(game: SavedGame): string {
  const chess = replay(game);
  const headers: Record<string, string> = {
    Event: game.event,
    Site: game.bot || game.event === 'Private online game' ? 'Chess Coach' : 'Over the board',
    Date: game.date,
    White: game.white,
    Black: game.black,
    Result: game.result,
  };
  if (game.clock) headers.TimeControl = game.clock.base + '+' + game.clock.increment;
  if (game.termination) headers.Termination = game.termination;
  for (const [key, value] of Object.entries(headers)) chess.setHeader(key, value);
  return chess.pgn() + (game.moves.length === 0 ? ` ${game.result}` : '') + '\n';
}

/** Result and wording when the position on the board ends the game by the rules. */
export function automaticEnding(chess: Chess): { result: GameResult; termination: string } | null {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', termination: 'Checkmate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', termination: 'Stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', termination: 'Insufficient material' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', termination: 'Threefold repetition' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', termination: 'Fifty-move rule' };
  return null;
}

/** Parses a PGN file containing one or more games. Games with illegal moves are reported, not dropped silently. */
export function parsePgnFile(text: string, now = Date.now()): { games: SavedGame[]; errors: string[] } {
  const chunks = text
    .replace(/\r\n/g, '\n')
    .split(/\n(?=\[Event )/)
    .map((c) => c.trim())
    .filter(Boolean);
  const games: SavedGame[] = [];
  const errors: string[] = [];
  chunks.forEach((chunk, index) => {
    try {
      const chess = new Chess();
      chess.loadPgn(chunk);
      const h = chess.getHeaders();
      if ((h.FEN && h.FEN !== new Chess().fen()) || (h.SetUp === '1' && !h.FEN)) {
        throw new Error('Custom starting positions are not supported. Keep the original PGN.');
      }
      const game = createGame({ white: h.White ?? 'White', black: h.Black ?? 'Black', myColor: null, now: now + index });
      game.moves = chess.history();
      game.date = h.Date ?? game.date;
      game.event = h.Event ?? game.event;
      const result = h.Result as GameResult | undefined;
      game.result = result && ['1-0', '0-1', '1/2-1/2', '*'].includes(result) ? result : '*';
      game.finished = game.result !== '*';
      if (h.Termination) game.termination = h.Termination;
      games.push(game);
    } catch (e) {
      errors.push(`Game ${index + 1}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  return { games, errors };
}
