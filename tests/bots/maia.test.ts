/**
 * Checks our Maia-3 code against the official Python code: the same positions must give the same
 * likely moves with the same probabilities. tests/fixtures/maia3-reference.json was made by
 * running CSSLab's maia3 package (PyTorch) on positions from random games.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, beforeAll } from 'vitest';
import { Chess } from 'chess.js';
import * as ort from 'onnxruntime-web/wasm';
import { OnnxHumanModel } from '../../src/bots/maia/model';
import { mirrorMove, moveIndex, squareIndex, tokenizePosition, VOCAB } from '../../src/bots/maia/encode';

interface Ref {
  moves: string[];
  history: boolean;
  elo: number;
  top: [string, number][];
  value: [number, number, number];
}

const refs: Ref[] = JSON.parse(readFileSync(join(__dirname, '../fixtures/maia3-reference.json'), 'utf8'));
let model: OnnxHumanModel;

beforeAll(async () => {
  ort.env.wasm.numThreads = 1;
  model = await OnnxHumanModel.create(ort, readFileSync(join(__dirname, '../../public/models/maia3-5m.onnx')));
});

describe('Maia-3 encoding', () => {
  it('numbers squares and moves like python-chess', () => {
    expect(squareIndex('a1')).toBe(0);
    expect(squareIndex('h8')).toBe(63);
    expect(moveIndex('e2e4')).toBe(12 * 64 + 28);
    expect(moveIndex('a7a8q')).toBe(4096);
    expect(moveIndex('h7g8n')).toBe(VOCAB - 5);
    expect(mirrorMove('e7e5')).toBe('e2e4');
  });

  it('sees the board from the side to move', () => {
    const start = new Chess();
    const afterE4 = new Chess();
    afterE4.move('e4');
    const t = tokenizePosition(afterE4);
    // Black to move: Black's own pieces are shown as "white" on the flipped board; the e4 pawn moves to e5.
    expect(t[squareIndex('e1') * 12 + 5]).toBe(1); // black king, shown as own king on e1
    expect(t[squareIndex('e5') * 12 + 6]).toBe(1); // white pawn, shown as opponent pawn on e5
    expect(tokenizePosition(start)[squareIndex('e2') * 12 + 0]).toBe(1);
  });
});

describe('Maia-3 matches the official Python code', () => {
  it(`gives the same top 5 moves and probabilities in ${refs.length} positions`, async () => {
    for (const ref of refs) {
      const chess = new Chess();
      const positions = [tokenizePosition(chess)];
      for (const uci of ref.moves) {
        chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        positions.push(tokenizePosition(chess));
      }
      const used = ref.history ? positions.slice(-8) : [positions[positions.length - 1]];
      const result = await model.predictPositions(chess, used, ref.elo, ref.elo);
      const top = result.moves.slice(0, 5);
      for (let i = 0; i < ref.top.length; i++) {
        expect(Math.abs(top[i].probability - ref.top[i][1])).toBeLessThan(1e-3);
        // Moves with (almost) equal probability may swap places.
        if (i === 0 || Math.abs(ref.top[i][1] - ref.top[i - 1][1]) > 1e-3) expect(top[i].uci).toBe(ref.top[i][0]);
      }
      for (let k = 0; k < 3; k++) expect(Math.abs(result.value[k] - ref.value[k])).toBeLessThan(1e-3);
    }
  });
});
