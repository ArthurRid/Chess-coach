/** Names the opening of a game using the Lichess chess-openings data set (CC0). */
import { Chess } from 'chess.js';
import { positionKey } from './key.js';

export interface OpeningInfo {
  eco: string;
  name: string;
  /** Number of half-moves that were still in the named opening. */
  plies: number;
}

let table: Promise<Record<string, [string, string]>> | null = null;

function loadTable() {
  table ??= import('./openings.json').then((m) => m.default as unknown as Record<string, [string, string]>);
  return table;
}

/** The deepest named opening position reached in the game, if any. */
export async function findOpening(moves: ReadonlyArray<string>): Promise<OpeningInfo | null> {
  const openings = await loadTable();
  const chess = new Chess();
  let found: OpeningInfo | null = null;
  for (let i = 0; i < moves.length && i < 40; i++) {
    chess.move(moves[i]);
    const entry = openings[positionKey(chess.fen())];
    if (entry) found = { eco: entry[0], name: entry[1], plies: i + 1 };
  }
  return found;
}
