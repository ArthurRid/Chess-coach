/**
 * Reads a photo of the board: cuts out the 64 squares, runs the small
 * recogniser model on the phone (ONNX Runtime Web, WebAssembly, one thread),
 * and says for each square whether it is empty or which piece stands there.
 *
 * Everything runs on the device. The model files are loaded the first time
 * the owner presses "Read board", so the rest of the app stays fast.
 */
import type { InferenceSession } from 'onnxruntime-web';
import { calibrate, headFromJson, headToJson, logits, softmax, type Head } from './calibration';
import type { Point } from './geometry';
import { assetUrl as url, loadOrt } from './onnx';
import { CROP_H, CROP_W, squareBoxes, START_CLASSES, type CropBox } from './squares';

const MODEL = 'models/board-v1.onnx';
const HEAD = 'models/board-v1-head.json';
const SET_KEY = 'chess-coach.camera.set.v1';

export interface SquareReading {
  /** Index into CLASSES. */
  cls: number;
  /** 0..1, how sure the recogniser is of this answer. */
  confidence: number;
  /** Chance that a piece of each colour, or nothing, is there: [empty, white, black]. */
  colour: [number, number, number];
}

export interface BoardReading {
  squares: SquareReading[];
  /** One 576-number description per square, used by the 2-photo setup. */
  embeddings: Float32Array[];
}

let loading: Promise<{ session: InferenceSession; base: Head }> | null = null;

async function load() {
  loading ??= (async () => {
    const ort = await loadOrt();
    const [session, head] = await Promise.all([
      ort.InferenceSession.create(url(MODEL), { executionProviders: ['wasm'] }),
      fetch(url(HEAD)).then((r) => {
        if (!r.ok) throw new Error('model head missing');
        return r.text();
      }),
    ]);
    return { session, base: headFromJson(head) };
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Where a crop box lands on the 48x96 tile, clipped to the photo (the rest stays black, as in training). */
function clipped(box: CropBox, w: number, h: number) {
  const sx0 = Math.max(0, box.x), sy0 = Math.max(0, box.y);
  const sx1 = Math.min(w, box.x + box.w), sy1 = Math.min(h, box.y + box.h);
  if (sx1 <= sx0 || sy1 <= sy0) return null;
  const kx = CROP_W / box.w, ky = CROP_H / box.h;
  return { sx: sx0, sy: sy0, sw: sx1 - sx0, sh: sy1 - sy0, dx: (sx0 - box.x) * kx, dy: (sy0 - box.y) * ky, dw: (sx1 - sx0) * kx, dh: (sy1 - sy0) * ky };
}

export interface CropOptions {
  /** Mirror each tile left-right (used to give the 2-photo setup more variety). */
  flip?: boolean;
  /** Multiply the brightness, e.g. 0.8 or 1.2. */
  brightness?: number;
  /** Only these squares (indexes 0..63), in this order. Default: all 64. */
  only?: number[];
}

/** The square tiles as one float array (n x 3 x 96 x 48, values 0..1), in the order a1..h8 (or `opts.only`). */
export function cropSquares(image: CanvasImageSource, width: number, height: number, corners: Point[], opts: CropOptions = {}): Float32Array {
  const all = squareBoxes(corners);
  const boxes = opts.only ? opts.only.map((s) => all[s]) : all;
  const n = boxes.length;
  const canvas = document.createElement('canvas');
  canvas.width = CROP_W;
  canvas.height = CROP_H * n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  boxes.forEach((box, i) => {
    const c = clipped(box, width, height);
    if (!c) return;
    ctx.save();
    if (opts.flip) {
      ctx.translate(CROP_W, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(image, c.sx, c.sy, c.sw, c.sh, c.dx, i * CROP_H + c.dy, c.dw, c.dh);
    ctx.restore();
  });
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const k = (opts.brightness ?? 1) / 255;
  const plane = CROP_W * CROP_H;
  const out = new Float32Array(n * 3 * plane);
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < plane; p++) {
      const src = (i * plane + p) * 4;
      const dst = i * 3 * plane + p;
      out[dst] = Math.min(1, px[src] * k);
      out[dst + plane] = Math.min(1, px[src + 1] * k);
      out[dst + 2 * plane] = Math.min(1, px[src + 2] * k);
    }
  }
  return out;
}

async function embed(tiles: Float32Array): Promise<Float32Array[]> {
  const { session } = await load();
  const ort = await loadOrt();
  const n = tiles.length / (3 * CROP_H * CROP_W);
  if (n === 0) return [];
  const result = await session.run({ crops: new ort.Tensor('float32', tiles, [n, 3, CROP_H, CROP_W]) });
  const all = result.embedding.data as Float32Array;
  const d = all.length / n;
  return Array.from({ length: n }, (_, i) => all.slice(i * d, (i + 1) * d));
}

/** The chess-set setup saved on this phone, if any. */
export function savedSetHead(): Head | null {
  try {
    const text = localStorage.getItem(SET_KEY);
    return text ? headFromJson(text) : null;
  } catch {
    return null;
  }
}

export function forgetSet(): void {
  localStorage.removeItem(SET_KEY);
}

export function readingsFrom(head: Head, embeddings: Float32Array[]): SquareReading[] {
  return embeddings.map((e) => {
    const p = softmax(logits(head, e));
    let cls = 0;
    for (let c = 1; c < p.length; c++) if (p[c] > p[cls]) cls = c;
    let white = 0, black = 0;
    for (let c = 0; c < 6; c++) white += p[c];
    for (let c = 6; c < 12; c++) black += p[c];
    return { cls, confidence: p[cls], colour: [p[12], white, black] };
  });
}

/**
 * Reads one photo. Uses this phone's chess-set setup if there is one, unless
 * `fresh` is set: then the general model is used, so an old setup (another
 * set, other light, or one learnt the wrong way round) cannot mislead it.
 */
export async function readBoard(image: CanvasImageSource, width: number, height: number, corners: Point[], fresh = false): Promise<BoardReading> {
  const { base } = await load();
  const embeddings = await embed(cropSquares(image, width, height, corners));
  return { squares: readingsFrom((fresh ? null : savedSetHead()) ?? base, embeddings), embeddings };
}

/**
 * Reads only some squares (the ones that changed), which is much quicker than
 * all 64. Returns readings in the order of `squares`.
 */
export async function readSquares(image: CanvasImageSource, width: number, height: number, corners: Point[], squares: number[]): Promise<SquareReading[]> {
  const { base } = await load();
  const embeddings = await embed(cropSquares(image, width, height, corners, { only: squares }));
  return readingsFrom(savedSetHead() ?? base, embeddings);
}

/**
 * Descriptions of one starting-position photo for the setup: the photo itself,
 * mirrored, darker and brighter, so a couple of photos teach more.
 */
export async function setupSamples(image: CanvasImageSource, width: number, height: number, corners: Point[]): Promise<Float32Array[]> {
  const variants: CropOptions[] = [{}, { flip: true }, { brightness: 0.75 }, { brightness: 1.25 }];
  const out: Float32Array[] = [];
  for (const v of variants) out.push(...(await embed(cropSquares(image, width, height, corners, v))));
  return out;
}

/** Adapts the recogniser to this chess set from starting-position photos and saves it on this phone. */
export async function setUpSet(samples: Float32Array[]): Promise<void> {
  const { base } = await load();
  const labels = samples.map((_, i) => START_CLASSES[i % 64]);
  const head = calibrate(base, samples, labels);
  localStorage.setItem(SET_KEY, headToJson(head));
}
