/**
 * Finds the four board corners in a photo by itself. A small model (on the
 * phone) marks where corners are; the strongest four marks become the corners,
 * and the grid snap then lines them up exactly with the squares.
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Point } from './geometry';
import { assetUrl, loadOrt } from './onnx';
import { snapOnImage } from './snap';

const MODEL = 'models/corners-v1.onnx';
const IN = 256;
const HM = 64;
/** Below this, a mark is too weak to count as a corner. */
const MIN_SCORE = 0.15;

let session: Promise<InferenceSession> | null = null;

function load(): Promise<InferenceSession> {
  session ??= loadOrt()
    .then((ort) => ort.InferenceSession.create(assetUrl(MODEL), { executionProviders: ['wasm'] }))
    .catch((e) => {
      session = null;
      throw e;
    });
  return session;
}

/** The four strongest separate peaks of the corner heatmap (logits, 64x64), in heatmap cells, with their scores. */
export function heatmapPeaks(logits: Float32Array, count = 4): Array<Point & { score: number }> {
  const p = new Float32Array(HM * HM);
  for (let i = 0; i < p.length; i++) p[i] = 1 / (1 + Math.exp(-logits[i]));
  const found: Array<Point & { score: number }> = [];
  for (let y = 0; y < HM; y++) {
    for (let x = 0; x < HM; x++) {
      const i = y * HM + x;
      const v = logits[i]; // compare raw scores: probabilities can round to exactly 1 and tie
      let isMax = true;
      for (let dy = -2; dy <= 2 && isMax; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy;
          if (!(dx || dy) || xx < 0 || yy < 0 || xx >= HM || yy >= HM) continue;
          const j = yy * HM + xx;
          if (logits[j] > v || (logits[j] === v && j < i)) {
            isMax = false;
            break;
          }
        }
      }
      if (!isMax) continue;
      // Sub-cell position: weighted centre of the 3x3 neighbourhood.
      let sw = 0, sx = 0, sy = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= HM || yy >= HM) continue;
          const w = p[yy * HM + xx];
          sw += w;
          sx += (xx + 0.5) * w;
          sy += (yy + 0.5) * w;
        }
      }
      found.push({ x: sx / sw, y: sy / sw, score: p[i] });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, count);
}

/** Corners of the board in photo pixels (in no particular order), or null if no board was found. */
export async function findBoard(image: CanvasImageSource, width: number, height: number): Promise<Point[] | null> {
  const [s, ort] = await Promise.all([load(), loadOrt()]);
  const scale = IN / Math.max(width, height);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const ox = Math.floor((IN - w) / 2), oy = Math.floor((IN - h) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = IN;
  canvas.height = IN;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, IN, IN);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, ox, oy, w, h);
  const px = ctx.getImageData(0, 0, IN, IN).data;
  const plane = IN * IN;
  const data = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    data[i] = px[i * 4] / 255;
    data[i + plane] = px[i * 4 + 1] / 255;
    data[i + 2 * plane] = px[i * 4 + 2] / 255;
  }
  const out = await s.run({ image: new ort.Tensor('float32', data, [1, 3, IN, IN]) });
  const peaks = heatmapPeaks(out.heatmap.data as Float32Array);
  if (peaks.length < 4 || peaks[3].score < MIN_SCORE) return null;
  const k = IN / HM;
  const corners = peaks.map((p) => ({ x: (p.x * k - ox) / scale, y: (p.y * k - oy) / scale }));
  return corners;
}

/** Finds the board, then lines the grid up with the squares. Corners come back in a1, h1, h8, a8 order for `turn`. */
export async function findAndSnap(image: CanvasImageSource, width: number, height: number, order: (c: Point[]) => Point[]): Promise<Point[] | null> {
  const found = await findBoard(image, width, height);
  if (!found) return null;
  return snapOnImage(image, width, height, order(found));
}
