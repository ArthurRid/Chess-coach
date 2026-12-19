import { Chess, DEFAULT_POSITION } from 'chess.js';
import { automaticEnding, type GameResult, type PlayerColor as Side } from '../core/game/model';

export interface Match {
  names: Record<Side, string>;
  base: number;
  increment: number;
  clock: Record<Side, number>;
  since: number;
  started: number;
  round: number;
  moves: string[];
  fen: string;
  lastMove?: [string, string];
  // Repetition can only reach back as far as the last capture or pawn move.
  positions: string[];
  result: GameResult;
  termination?: string;
  offer?: Side;
  rematch?: Side;
}
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
export const other = (side: Side) => (side === 'white' ? 'black' : 'white');
export const turn = (s: Match): Side => (s.moves.length % 2 ? 'black' : 'white');
export const waiting = (s: Match) => !s.names.white || !s.names.black;
export function remaining(s: Match, side: Side, now: number) {
  const running = s.base && !waiting(s) && s.result === '*' && turn(s) === side;
  return Math.max(0, s.clock[side] - (running ? Math.max(0, now - s.since) : 0));
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 24 || /[\x00-\x1f"\\]/.test(value))
    throw Error('Use a name of 1–24 characters without quotes or backslashes.');
  return value.trim();
}
export function create(name: string, side: Side, base: number, increment: number, now: number): Match {
  if (
    !['white', 'black'].includes(side) ||
    !Number.isInteger(base) ||
    !Number.isInteger(increment) ||
    base < 0 ||
    base > 10800 ||
    increment < 0 ||
    increment > 60 ||
    (base === 0 && increment !== 0)
  )
    throw Error('Invalid settings');
  return {
    names: { white: '', black: '', [side]: label(name) },
    base,
    increment,
    clock: { white: base * 1000, black: base * 1000 },
    since: now,
    started: now,
    round: 1,
    moves: [],
    fen: DEFAULT_POSITION,
    positions: [positionKey(DEFAULT_POSITION)],
    result: '*',
  };
}
function finish(s: Match, result: GameResult, termination: string, now: number): Match {
  return { ...s, clock: { ...s.clock, [turn(s)]: remaining(s, turn(s), now) }, result, termination, offer: undefined };
}
export function expire(s: Match, now: number) {
  if (waiting(s) || !s.base || s.result !== '*' || remaining(s, turn(s), now) > 0) return s;
  const white = turn(s) === 'white';
  const pieces = new Chess(s.fen)
    .board()
    .flat()
    .filter((p) => p && p.color === (white ? 'b' : 'w') && p.type !== 'k');
  const draw = !pieces.length || (pieces.length === 1 && ['b', 'n'].includes(pieces[0]!.type));
  return finish(
    s,
    draw ? '1/2-1/2' : white ? '0-1' : '1-0',
    draw ? 'Timeout vs insufficient material' : 'Timeout',
    now,
  );
}
export function apply(s: Match, side: Side, action: Record<string, unknown>, now: number): Match {
  const opp = other(side);
  if (action.type === 'join' && !s.names[side] && waiting(s))
    return { ...s, names: { ...s.names, [side]: label(action.name) }, started: now, since: now };
  if (waiting(s) || expire(s, now) !== s) throw Error('Game is not active');
  if (s.result !== '*') {
    if (action.type !== 'rematch') throw Error('Game over');
    if (s.rematch !== opp) return { ...s, rematch: side };
    const fresh = create(s.names.white, 'black', s.base, s.increment, now);
    fresh.names.white = s.names.black;
    return { ...fresh, round: s.round + 1 };
  }
  switch (action.type) {
    case 'resign':
      return finish(s, side === 'white' ? '0-1' : '1-0', 'Resignation', now);
    case 'offer':
      if (!s.offer) return { ...s, offer: side };
      break;
    case 'accept':
      if (s.offer === opp) return finish(s, '1/2-1/2', 'Draw by agreement', now);
      break;
    case 'decline':
      if (s.offer === opp) return { ...s, offer: undefined };
      break;
    case 'move': {
      const u = action.move;
      if (turn(s) !== side || typeof u !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) break;
      const board = new Chess(s.fen);
      const move = board.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      const fen = board.fen();
      const position = positionKey(fen);
      const positions = move.captured || move.piece === 'p' ? [position] : [...s.positions, position];
      const repeated = positions.filter((p) => p === position).length >= 3;
      const end =
        automaticEnding(board) ??
        (repeated ? { result: '1/2-1/2' as const, termination: 'Threefold repetition' } : null);
      return {
        ...s,
        moves: [...s.moves, move.san],
        fen,
        lastMove: [move.from, move.to],
        positions,
        since: now,
        clock: { ...s.clock, [side]: remaining(s, side, now) + s.increment * 1000 },
        offer: s.offer === opp ? undefined : s.offer,
        ...end,
      };
    }
  }
  throw Error('Invalid action');
}
