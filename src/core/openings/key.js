/** Position key for opening lookup: piece placement, side to move and castling (no en passant or counters). */
export function positionKey(fen) {
  return fen.split(' ').slice(0, 3).join(' ');
}
