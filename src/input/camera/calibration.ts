/**
 * The 2-photo setup: adapts the recogniser's last layer to one chess set,
 * using photos of the starting position, where every square's answer is known.
 * Pure maths (softmax regression with a pull back towards the original
 * weights), so it runs on the phone in about a second and is easy to test.
 */

export interface Head {
  /** classes x features, row-major. */
  w: Float32Array;
  b: Float32Array;
  classes: number;
  features: number;
}

export function cloneHead(h: Head): Head {
  return { w: new Float32Array(h.w), b: new Float32Array(h.b), classes: h.classes, features: h.features };
}

/** Scores for one embedding. */
export function logits(h: Head, e: Float32Array, out = new Float32Array(h.classes)): Float32Array {
  for (let c = 0; c < h.classes; c++) {
    let s = h.b[c];
    const row = c * h.features;
    for (let k = 0; k < h.features; k++) s += h.w[row + k] * e[k];
    out[c] = s;
  }
  return out;
}

export function softmax(z: Float32Array): Float32Array {
  let m = -Infinity;
  for (const v of z) m = Math.max(m, v);
  let sum = 0;
  const p = new Float32Array(z.length);
  for (let i = 0; i < z.length; i++) {
    p[i] = Math.exp(z[i] - m);
    sum += p[i];
  }
  for (let i = 0; i < z.length; i++) p[i] /= sum;
  return p;
}

/**
 * Trains a copy of `base` on (embedding, class) pairs. `pull` keeps the weights
 * close to the original so a few photos cannot make it forget what it knew.
 */
export function calibrate(base: Head, samples: Float32Array[], labels: number[], opts: { steps?: number; lr?: number; pull?: number; smoothing?: number } = {}): Head {
  const steps = opts.steps ?? 400;
  const lr = opts.lr ?? 0.003;
  const pull = opts.pull ?? 0.01;
  const smooth = opts.smoothing ?? 0.05;
  const h = cloneHead(base);
  const { classes: C, features: D } = h;
  const n = samples.length;
  // Adam state
  const mw = new Float32Array(h.w.length), vw = new Float32Array(h.w.length);
  const mb = new Float32Array(C), vb = new Float32Array(C);
  const gw = new Float32Array(h.w.length), gb = new Float32Array(C);
  const z = new Float32Array(C);
  const b1 = 0.9, b2 = 0.999, eps = 1e-8;
  for (let t = 1; t <= steps; t++) {
    gw.fill(0);
    gb.fill(0);
    for (let i = 0; i < n; i++) {
      const e = samples[i];
      const p = softmax(logits(h, e, z));
      for (let c = 0; c < C; c++) {
        const target = (c === labels[i] ? 1 - smooth : 0) + smooth / C;
        const d = (p[c] - target) / n;
        gb[c] += d;
        const row = c * D;
        for (let k = 0; k < D; k++) gw[row + k] += d * e[k];
      }
    }
    for (let j = 0; j < h.w.length; j++) gw[j] += 2 * pull * (h.w[j] - base.w[j]);
    for (let c = 0; c < C; c++) gb[c] += 2 * pull * (h.b[c] - base.b[c]);
    const c1 = 1 - Math.pow(b1, t), c2 = 1 - Math.pow(b2, t);
    for (let j = 0; j < h.w.length; j++) {
      mw[j] = b1 * mw[j] + (1 - b1) * gw[j];
      vw[j] = b2 * vw[j] + (1 - b2) * gw[j] * gw[j];
      h.w[j] -= (lr * (mw[j] / c1)) / (Math.sqrt(vw[j] / c2) + eps);
    }
    for (let c = 0; c < C; c++) {
      mb[c] = b1 * mb[c] + (1 - b1) * gb[c];
      vb[c] = b2 * vb[c] + (1 - b2) * gb[c] * gb[c];
      h.b[c] -= (lr * (mb[c] / c1)) / (Math.sqrt(vb[c] / c2) + eps);
    }
  }
  return h;
}

/** Stored per chess set in localStorage, as plain arrays. */
export function headToJson(h: Head): string {
  return JSON.stringify({ classes: h.classes, features: h.features, w: Array.from(h.w), b: Array.from(h.b) });
}

export function headFromJson(text: string): Head {
  const o = JSON.parse(text) as { classes: number; features: number; w: number[]; b: number[] };
  return { classes: o.classes, features: o.features, w: Float32Array.from(o.w), b: Float32Array.from(o.b) };
}
