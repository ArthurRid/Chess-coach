/**
 * The bot boundary. Screens ask a `BotPlayer` for a move and never see how it is chosen, so the
 * human-move model, the opening books or the safety check can be replaced on their own.
 */

/** Small, capped preferences that give a bot its taste. Positive = likes, negative = avoids. */
export interface StyleLean {
  /** Captures that swap equal pieces (fewer pieces on the board). */
  trade?: number;
  /** Moves that give check. */
  check?: number;
  /** Queen moves in the first 12 moves. */
  queenEarly?: number;
  /** Moves towards the opponent's side of the board. */
  forward?: number;
}

export interface BotProfile {
  id: string;
  name: string;
  /** Target rating (Lichess scale); the app will show the measured one. */
  rating: number;
  /** 'human' = Maia-3 + book + lean + safety check; 'engine' = plain Stockfish. */
  kind: 'human' | 'engine';
  style: string;
  /** Calm, short hello shown in the bot's speech bubble. */
  hello: string;
  lean: StyleLean;
  /** Maia-3's rating setting, when it differs from `rating` (calibrated by test games). */
  maiaElo?: number;
  /** Largest win% drop the safety check allows, when it differs from the default for `rating`. */
  maxDrop?: number;
}

export interface BotMoveRequest {
  /** The game so far in SAN, from `startFen` or the starting position. */
  moves: string[];
  startFen?: string;
  /** The opponent's rating if known; Maia plays a little differently against stronger players. */
  opponentRating?: number;
}

export interface ConsideredMove {
  uci: string;
  /** Maia's probability after the style lean (0 to 1). */
  probability: number;
  /** Bot's winning chances after the move (0 to 100), from the quick Stockfish look. */
  winPercent?: number;
  /** Thrown out by the safety check. */
  dropped?: boolean;
}

export interface BotMove {
  uci: string;
  san: string;
  /** Where the move came from. */
  source: 'book' | 'human' | 'engine';
  /** How long the bot should appear to think, in milliseconds (includes the time already spent). */
  thinkMs: number;
  /** Time actually spent choosing. */
  computeMs: number;
  /** The moves the bot looked at (empty for book and engine moves). */
  considered: ConsideredMove[];
}

export interface BotPlayer {
  readonly profile: BotProfile;
  chooseMove(request: BotMoveRequest): Promise<BotMove>;
}
