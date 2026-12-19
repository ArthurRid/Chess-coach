import type { Chess } from 'chess.js';
import { read, write } from '@lichess-org/chessground/fen';
import type { Key, MobilityContext } from '@lichess-org/chessground/types';

export type Premove = { from: Key; to: Key };
export const MAX_PREMOVES = 5;

// Chessground supplies piece geometry. Allow conditional captures and recaptures,
// but don't show sliding moves through friendly pieces or castles without rights.
export function possible(ctx: MobilityContext, rights: string) {
  const { orig, dest, role, friendlies, color } = ctx;
  const dx = dest.pos[0] - orig.pos[0], dy = dest.pos[1] - orig.pos[1];
  if (friendlies.get(dest.key)?.role === 'king') return false;
  if (role === 'knight') return true;
  if (role === 'king' && Math.abs(dx) > 1) {
    const right = dx > 0 ? 'K' : 'Q';
    if (orig.key[0] !== 'e' || Math.abs(dx) !== 2 || !rights.includes(color === 'white' ? right : right.toLowerCase())) return false;
  }
  if (role === 'pawn' && !dx && friendlies.has(dest.key)) return false;
  for (let i = 1; i < Math.max(Math.abs(dx), Math.abs(dy)); i++) {
    const file = String.fromCharCode(orig.key.charCodeAt(0) + i * Math.sign(dx));
    if (friendlies.has((file + (Number(orig.key[1]) + i * Math.sign(dy))) as Key)) return false;
  }
  return true;
}

// Only the displayed board is speculative. Keep the actual FEN and history intact.
export function projectedFen(fen: string, queue: Premove[]) {
  const pieces = read(fen.split(' ')[0]);
  for (const { from, to } of queue) {
    const piece = pieces.get(from);
    // An intervening capture can remove the source of a later premove.
    if (!piece || piece.color === (fen.split(' ')[1] === 'w' ? 'white' : 'black')) break;
    pieces.delete(from);
    if (piece.role === 'king' && from[0] === 'e' && ['c', 'g'].includes(to[0])) {
      const short = to[0] === 'g';
      const rook = ((short ? 'h' : 'a') + from[1]) as Key;
      if (pieces.get(rook)?.role === 'rook') {
        pieces.set(((short ? 'f' : 'd') + from[1]) as Key, pieces.get(rook)!);
        pieces.delete(rook);
      }
    }
    pieces.set(to, piece.role === 'pawn' && '18'.includes(to[1]) ? { ...piece, role: 'queen' } : piece);
  }
  return write(pieces);
}

export function playQueued(board: Chess, queue: Premove[]) {
  const first = queue[0];
  if (!first || board.isGameOver()) return;
  const legal = board.moves({ verbose: true }).find(m => m.from === first.from && m.to === first.to && (!m.promotion || m.promotion === 'q'));
  if (legal) return board.move(legal.san);
}
