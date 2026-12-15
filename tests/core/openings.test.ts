import { describe, expect, it } from 'vitest';
import { findOpening } from '../../src/core/openings';

describe('opening names', () => {
  it('names a Sicilian Najdorf', async () => {
    const o = await findOpening('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3'.split(' '));
    expect(o?.name).toMatch(/^Sicilian Defense: Najdorf Variation/);
    expect(o?.eco).toBe('B90');
  });

  it('finds the opening through a transposition and reports where theory ended', async () => {
    const o = await findOpening('d4 Nf6 c4 e6 Nc3 Bb4 a3 Bxc3+ bxc3 h5'.split(' '));
    expect(o?.name).toMatch(/Nimzo-Indian Defense: Sämisch Variation/);
    expect(o?.plies).toBe(7); // 4.a3 is the last named move
  });

  it('returns null when nothing matches', async () => {
    expect(await findOpening([])).toBeNull();
  });
});
