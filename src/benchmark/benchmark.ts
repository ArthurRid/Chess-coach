/**
 * Measures how fast Stockfish runs on this device, so review settings are
 * chosen from real numbers rather than estimates.
 */
import { Chess } from 'chess.js';
import type { Engine, SearchLimits } from '../engine/types';

export const LICHESS_NODES = 1_000_000;

export const POSITIONS = [
  { name: 'Opening', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4' },
  { name: 'Middlegame', fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1' },
  { name: 'Endgame', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1' },
] as const;

/** A real 26-move club game (from the Lichess parity fixture) used for the full-game test. */
export const SAMPLE_GAME =
  'e4 c5 Nf3 d6 Bb5+ Nd7 Bxd7+ Bxd7 c4 Nf6 Nc3 e5 d4 cxd4 Nd5 Nxe4 Qd3 Nf6 Bg5 Be7 Bxf6 Bxf6 h4 O-O Ng5 ' +
  'e4 Nxe4 Re8 Kf1 Be5 Ng5 g6 f4 Bg7 h5 Bf5 Qd2 h6 hxg6 hxg5 gxf7+ Kxf7 fxg5 d3 Qf4 Kg8 Qxf5 Rf8 Nf6+ Bxf6 Qh7#';

export interface SearchMeasurement {
  name: string;
  limits: SearchLimits;
  timeMs: number;
  depth: number;
  nodes: number;
  nps: number;
}

export interface GameMeasurement {
  positions: number;
  totalMs: number;
  averageMs: number;
  slowestMs: number;
}

export function samplePositions(): string[] {
  const chess = new Chess();
  const fens = [chess.fen()];
  for (const san of SAMPLE_GAME.split(' ')) {
    chess.move(san);
    fens.push(chess.fen());
  }
  return fens;
}

export async function measureSearch(
  engine: Engine,
  name: string,
  fen: string,
  limits: SearchLimits,
): Promise<SearchMeasurement> {
  await engine.newGame(); // start from an empty hash table so results are comparable
  const started = performance.now();
  const result = await engine.analyse(fen, limits);
  const timeMs = Math.round(performance.now() - started);
  return { name, limits, timeMs, depth: result.depth, nodes: result.nodes, nps: result.nps };
}

export async function measureGame(
  engine: Engine,
  limits: SearchLimits,
  onProgress: (done: number, total: number) => void,
): Promise<GameMeasurement> {
  const fens = samplePositions();
  await engine.newGame();
  let total = 0;
  let slowest = 0;
  for (let i = 0; i < fens.length; i++) {
    const started = performance.now();
    await engine.analyse(fens[i], limits);
    const ms = performance.now() - started;
    total += ms;
    slowest = Math.max(slowest, ms);
    onProgress(i + 1, fens.length);
  }
  return {
    positions: fens.length,
    totalMs: Math.round(total),
    averageMs: Math.round(total / fens.length),
    slowestMs: Math.round(slowest),
  };
}

export function describeLimits(limits: SearchLimits): string {
  const parts: string[] = [];
  if (limits.nodes) parts.push(`${(limits.nodes / 1_000_000).toLocaleString('en-GB')}M nodes`);
  if (limits.depth) parts.push(`depth ${limits.depth}`);
  if (limits.movetimeMs) parts.push(`${limits.movetimeMs / 1000}s`);
  parts.push(`${limits.multiPv ?? 1} line${(limits.multiPv ?? 1) > 1 ? 's' : ''}`);
  return parts.join(', ');
}
