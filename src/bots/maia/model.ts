/**
 * The human-move model behind the bots: Maia-3 5M (CSSLab, University of Toronto; AGPL-3.0),
 * converted to ONNX and run on the phone with ONNX Runtime Web. It predicts which moves a human of a
 * given rating would play; it does not search.
 */
import { Chess } from 'chess.js';
import type { InferenceSession } from 'onnxruntime-web';
import { assetUrl, loadOrt } from '../../input/camera/onnx';
import { decodeMoves, historyTokens, HISTORY, PLANES, tokenizePosition, type MovePrediction } from './encode';

export const MAIA_MODEL = 'models/maia3-5m.onnx';
export const MAIA_ID = 'maia3-5m';

export interface MaiaResult {
  /** Legal moves, most likely first. */
  moves: MovePrediction[];
  /** Maia's guess at the game result for the side to move: [loss, draw, win], adding up to 1. */
  value: [number, number, number];
  timeMs: number;
}

/** What the bots need from a human-move model, so a different model can be swapped in. */
export interface HumanModel {
  readonly id: string;
  /**
   * `moves` are the game so far in SAN from `startFen` (or the starting position).
   * `selfElo` is the rating of the side to move, `oppoElo` its opponent's.
   */
  predict(moves: string[], selfElo: number, oppoElo: number, startFen?: string): Promise<MaiaResult>;
}

type Ort = typeof import('onnxruntime-web/wasm');

/** Replays the game and keeps the encoded positions the model needs (the last 8). */
export function positionsOf(moves: string[], startFen?: string): { chess: Chess; positions: Float32Array[] } {
  const chess = startFen ? new Chess(startFen) : new Chess();
  const positions = [tokenizePosition(chess)];
  for (const san of moves) {
    chess.move(san);
    positions.push(tokenizePosition(chess));
    if (positions.length > HISTORY) positions.shift();
  }
  return { chess, positions };
}

export class OnnxHumanModel implements HumanModel {
  readonly id = MAIA_ID;

  private constructor(
    private readonly ort: Ort,
    private readonly session: InferenceSession,
  ) {}

  /** `model` is a URL (in the app) or the file's bytes (in tests). */
  static async create(ort: Ort, model: string | Uint8Array): Promise<OnnxHumanModel> {
    const options = { executionProviders: ['wasm'] };
    const session = await (typeof model === 'string'
      ? ort.InferenceSession.create(model, options)
      : ort.InferenceSession.create(model, options));
    return new OnnxHumanModel(ort, session);
  }

  predict(moves: string[], selfElo: number, oppoElo: number, startFen?: string): Promise<MaiaResult> {
    const { chess, positions } = positionsOf(moves, startFen);
    return this.predictPositions(chess, positions, selfElo, oppoElo);
  }

  /** `positions` are the encoded positions so far, oldest first, ending with `chess`'s position. */
  async predictPositions(chess: Chess, positions: Float32Array[], selfElo: number, oppoElo: number): Promise<MaiaResult> {
    const started = performance.now();
    const tokens = historyTokens(positions);
    const elo = (n: number) => new this.ort.Tensor('int64', BigInt64Array.from([BigInt(Math.round(n))]), [1]);
    const out = await this.session.run({
      tokens: new this.ort.Tensor('float32', tokens, [1, 64, PLANES * HISTORY]),
      self_elo: elo(selfElo),
      oppo_elo: elo(oppoElo),
    });
    const logits = out.logits_move.data as Float32Array;
    const v = Array.from(out.logits_value.data as Float32Array);
    const m = Math.max(...v);
    const e = v.map((x) => Math.exp(x - m));
    const s = e.reduce((a, b) => a + b, 0);
    return {
      moves: decodeMoves(chess, logits),
      value: [e[0] / s, e[1] / s, e[2] / s],
      timeMs: Math.round(performance.now() - started),
    };
  }
}

let shared: Promise<HumanModel> | null = null;

/** Loads Maia-3 once for the whole app (about 21 MB, kept by the browser after the first time). */
export function loadHumanModel(): Promise<HumanModel> {
  shared ??= loadOrt()
    .then((ort) => OnnxHumanModel.create(ort, assetUrl(MAIA_MODEL)))
    .catch((e) => {
      shared = null;
      throw e;
    });
  return shared;
}
