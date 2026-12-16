import { describe, expect, it } from 'vitest';
import { calibrate, headFromJson, headToJson, logits, type Head } from '../../src/input/camera/calibration';

const argmax = (z: Float32Array) => z.indexOf(Math.max(...z));

describe('2-photo setup', () => {
  it('learns a set the original weights get wrong, and survives saving', () => {
    // Two features, two classes. The original head says "class 0" for everything.
    const base: Head = { classes: 2, features: 2, w: new Float32Array([1, 1, 0, 0]), b: new Float32Array([0, 0]) };
    const a = new Float32Array([1, 0]);
    const b = new Float32Array([0, 1]);
    expect(argmax(logits(base, b))).toBe(0);
    const tuned = calibrate(base, [a, b, a, b], [0, 1, 0, 1], { steps: 400, lr: 0.05, pull: 0.001 });
    expect(argmax(logits(tuned, a))).toBe(0);
    expect(argmax(logits(tuned, b))).toBe(1);
    const back = headFromJson(headToJson(tuned));
    expect(Array.from(back.w)).toEqual(Array.from(tuned.w));
    // The original is not changed.
    expect(Array.from(base.w)).toEqual([1, 1, 0, 0]);
  });
});
