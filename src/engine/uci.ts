/** Parsing of the UCI text protocol that Stockfish speaks. */
import { cp, mate, type Score } from '../core/lichess/score';
import type { EngineLine } from './types';

export interface InfoLine {
  depth?: number;
  multipv: number;
  score?: Score;
  /** "lowerbound"/"upperbound" scores are provisional and ignored by callers. */
  bound?: 'lower' | 'upper';
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pv?: string[];
}

export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null;
  const tokens = line.split(/\s+/);
  const result: InfoLine = { multipv: 1 };
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    switch (token) {
      case 'depth':
        result.depth = Number(tokens[++i]);
        break;
      case 'multipv':
        result.multipv = Number(tokens[++i]);
        break;
      case 'nodes':
        result.nodes = Number(tokens[++i]);
        break;
      case 'nps':
        result.nps = Number(tokens[++i]);
        break;
      case 'time':
        result.timeMs = Number(tokens[++i]);
        break;
      case 'score': {
        const kind = tokens[++i];
        const value = Number(tokens[++i]);
        result.score = kind === 'mate' ? mate(value) : cp(value);
        if (tokens[i + 1] === 'lowerbound') {
          result.bound = 'lower';
          i++;
        } else if (tokens[i + 1] === 'upperbound') {
          result.bound = 'upper';
          i++;
        }
        break;
      }
      case 'pv':
        result.pv = tokens.slice(i + 1).filter(Boolean);
        i = tokens.length;
        break;
      case 'string':
        return null;
      default:
        break;
    }
  }
  return result;
}

export function parseBestMove(line: string): string | null | undefined {
  if (!line.startsWith('bestmove')) return undefined;
  const move = line.split(/\s+/)[1];
  return move && move !== '(none)' ? move : null;
}

/** Keeps the latest complete (non-bound) line for each multipv slot. */
export class LineCollector {
  private lines = new Map<number, EngineLine>();
  depth = 0;
  nodes = 0;
  nps = 0;
  timeMs = 0;

  push(info: InfoLine): void {
    if (info.nodes !== undefined) this.nodes = info.nodes;
    if (info.nps !== undefined) this.nps = info.nps;
    if (info.timeMs !== undefined) this.timeMs = info.timeMs;
    if (!info.score || info.bound || !info.pv || info.pv.length === 0 || info.depth === undefined) return;
    this.depth = Math.max(this.depth, info.depth);
    this.lines.set(info.multipv, { multipv: info.multipv, score: info.score, pv: info.pv, depth: info.depth });
  }

  result(): EngineLine[] {
    return [...this.lines.values()].sort((a, b) => a.multipv - b.multipv);
  }
}
