/**
 * The board-display boundary. Screens describe what to show; the implementation
 * (Chessground today) draws it. Another board component can replace it.
 */
export type Square = string; // "e4"

export interface Arrow {
  from: Square;
  to: Square;
  /** "best" = engine's choice, "played" = the move played, "threat" = opponent's threat. */
  kind: 'best' | 'alt' | 'played' | 'threat';
}

export interface BoardState {
  fen: string;
  orientation: 'white' | 'black';
  /** Side whose pieces can be moved, or null for a view-only board. */
  movableColor: 'white' | 'black' | null;
  /** Legal destinations per origin square. */
  dests: Map<Square, Square[]>;
  lastMove?: [Square, Square];
  check: boolean;
  arrows?: Arrow[];
}
