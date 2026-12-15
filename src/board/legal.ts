import type { Chess } from 'chess.js';
import type { BoardState, Square } from './types';

export function legalDests(chess: Chess): Map<Square, Square[]> {
  const dests = new Map<Square, Square[]>();
  for (const move of chess.moves({ verbose: true })) {
    const list = dests.get(move.from) ?? [];
    if (!list.includes(move.to)) list.push(move.to);
    dests.set(move.from, list);
  }
  return dests;
}

/** Board state for the current position of a game, with the last move highlighted. */
export function boardStateFor(chess: Chess, orientation: 'white' | 'black', editable: boolean): BoardState {
  const history = chess.history({ verbose: true });
  const last = history.at(-1);
  return {
    fen: chess.fen(),
    orientation,
    movableColor: editable && !chess.isGameOver() ? (chess.turn() === 'w' ? 'white' : 'black') : null,
    dests: editable ? legalDests(chess) : new Map(),
    lastMove: last ? [last.from, last.to] : undefined,
    check: chess.inCheck(),
  };
}
