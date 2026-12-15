/**
 * The engine boundary. The rest of the app only talks to this interface, so the
 * engine (Stockfish build, version, or a different source of scores) can be
 * replaced without touching analysis or screens.
 */
import type { Score } from '../core/lichess/score';

export interface EngineLine {
  /** 1 = best line. */
  multipv: number;
  /** Score from the side to move's point of view, as engines report it. */
  score: Score;
  /** Principal variation in UCI notation, e.g. ["e2e4", "e7e5"]. */
  pv: string[];
  depth: number;
}

export interface EngineResult {
  lines: EngineLine[];
  bestMove: string | null;
  depth: number;
  nodes: number;
  nps: number;
  timeMs: number;
}

export interface SearchLimits {
  /** Lichess's server analysis uses 1,000,000 nodes per position. */
  nodes?: number;
  depth?: number;
  movetimeMs?: number;
  /** Number of best lines to return (1 to 5). */
  multiPv?: number;
}

export interface EngineInfo {
  name: string;
  /** Identifies the build, stored with every analysis so it can be redone later. */
  id: string;
}

export interface Engine {
  readonly info: EngineInfo;
  analyse(fen: string, limits: SearchLimits, onUpdate?: (partial: EngineResult) => void): Promise<EngineResult>;
  /** Forgets everything learned in earlier searches (clears the hash table). */
  newGame(): Promise<void>;
  /** Stops the current search; its promise resolves with what was found so far. */
  stop(): void;
  dispose(): void;
}
