/** The bot brain with the real Maia-3 model and Stockfish lite, in Node. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import * as ort from 'onnxruntime-web/wasm';
import { OnnxHumanModel } from '../../src/bots/maia/model';
import { allowedDrop, createBot } from '../../src/bots/brain';
import { bookMove } from '../../src/bots/book';
import { applyLean, MAX_FACTOR, MIN_FACTOR } from '../../src/bots/lean';
import { BOTS, botById } from '../../src/bots/profiles';
import type { Engine } from '../../src/engine/types';
import { nodeStockfish } from '../helpers/nodeEngine';

/** Repeatable "random" numbers. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

let model: OnnxHumanModel;
let engine: Engine;

beforeAll(async () => {
  ort.env.wasm.numThreads = 1;
  model = await OnnxHumanModel.create(ort, readFileSync(join(__dirname, '../../public/models/maia3-5m.onnx')));
  engine = nodeStockfish('lite');
});
afterAll(() => engine.dispose());

describe('opening books', () => {
  it('Marguerite plays gambits as White', () => {
    const first = bookMove('marguerite', [], seeded(1));
    expect(['e2e4', 'd2d4']).toContain(first);
    expect(bookMove('marguerite', ['e2e4', 'e7e5'], seeded(2))).toMatch(/^(f2f4|d2d4|b1c3|g1f3)$/);
  });
  it('Benny brings the queen out early', () => {
    expect(bookMove('benny', ['e2e4', 'e7e5'], seeded(3))).toMatch(/^d1(h5|f3)$/);
  });
  it('stops once the game leaves the book', () => {
    expect(bookMove('rosa', ['a2a3', 'h7h6', 'h2h3'], seeded(4))).toBeNull();
    expect(bookMove('pip', [], seeded(5))).toBeNull();
  });
});

describe('style lean', () => {
  it('never more than doubles or halves a move', () => {
    const chess = new Chess();
    chess.move('e4');
    chess.move('e5');
    const flat = chess.moves({ verbose: true }).map((m) => ({ uci: m.from + m.to, probability: 1 / 29 }));
    const leaned = applyLean(chess, flat, { queenEarly: 5 }, 2);
    const max = Math.max(...leaned.map((m) => m.probability));
    const min = Math.min(...leaned.map((m) => m.probability));
    expect(max / min).toBeLessThanOrEqual(MAX_FACTOR / MIN_FACTOR + 1e-9);
    expect(leaned[0].uci.startsWith('d1')).toBe(true);
    expect(leaned.reduce((a, b) => a + b.probability, 0)).toBeCloseTo(1, 9);
  });
});

describe('safety check limits', () => {
  it('are loose for beginners and strict for strong bots', () => {
    expect(allowedDrop(400)).toBeGreaterThan(allowedDrop(1500));
    expect(allowedDrop(1500)).toBeGreaterThan(allowedDrop(2400));
    expect(allowedDrop(1250)).toBeCloseTo(37.5, 5);
  });
});

describe('bots choose moves', () => {
  it('every bot always plays a legal move, in a 20-move game against itself', async () => {
    for (const profile of BOTS.filter((b) => b.kind === 'human')) {
      const bot = createBot(profile, { model, engine, random: seeded(profile.rating) });
      const chess = new Chess();
      for (let ply = 0; ply < 20 && !chess.isGameOver(); ply++) {
        const move = await bot.chooseMove({ moves: chess.history() });
        expect(chess.move(move.san).san).toBe(move.san);
        expect(move.thinkMs).toBeGreaterThanOrEqual(move.computeMs);
      }
    }
  }, 300_000);

  it('the same position gives varied moves', async () => {
    const bot = createBot(botById('ladder-1200')!, { model, engine, random: seeded(7) });
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) seen.add((await bot.chooseMove({ moves: ['d4', 'd5', 'c4'] })).san);
    expect(seen.size).toBeGreaterThan(1);
  }, 120_000);

  it('a strong bot does not hang its queen, a beginner sometimes may', async () => {
    // White to move; the queen on d4 is attacked by the knight on c6 (1. e4 e5 2. d4 exd4 3. Qxd4 Nc6).
    const moves = ['e4', 'e5', 'd4', 'exd4', 'Qxd4', 'Nc6'];
    const strong = createBot(botById('ladder-2400')!, { model, engine, random: seeded(9) });
    for (let i = 0; i < 6; i++) {
      const move = await strong.chooseMove({ moves });
      expect(move.san.startsWith('Q')).toBe(true);
      expect(move.considered.filter((c) => !c.dropped).every((c) => c.uci.startsWith('d4'))).toBe(true);
    }
  }, 120_000);

  it('the safety check drops exactly the moves that lose more than the bot is allowed to', async () => {
    // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4: Black has just put the knight where 4. Nxd4 wins it.
    const bot = createBot(botById('ladder-1800')!, { model, engine, random: seeded(11) });
    const move = await bot.chooseMove({ moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4'] });
    expect(move.considered.length).toBeGreaterThan(0);
    const top = Math.max(...move.considered.map((x) => x.winPercent ?? 0));
    for (const c of move.considered) {
      // The best engine move can be better than every candidate, so a kept move may still be below this line.
      if (c.dropped) expect(c.winPercent!).toBeLessThan(top - allowedDrop(1800));
    }
    expect(move.considered.find((c) => c.uci === move.uci)?.dropped).toBe(false);
  }, 60_000);

  it('The Machine plays Stockfish and finds mate in one', async () => {
    const bot = createBot(botById('machine')!, { model, engine });
    const move = await bot.chooseMove({ moves: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6'] });
    expect(move.san).toBe('Qxf7#');
    expect(move.source).toBe('engine');
  }, 60_000);

  it('follows its book while the game does', async () => {
    const bot = createBot(botById('benny')!, { model, engine, random: seeded(13) });
    const move = await bot.chooseMove({ moves: ['e4', 'e5'] });
    expect(move.source).toBe('book');
    expect(move.san).toMatch(/^Q(h5|f3)$/);
  });
});
