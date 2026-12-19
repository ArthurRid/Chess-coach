import { describe, it, expect } from 'vitest';
import { create, apply, expire, remaining } from '../src/online/match';
function game() {
  const s = create('Arthur', 'white', 60, 2, 0);
  return apply(s, 'black', { type: 'join', name: 'Bella' }, 1000);
}
describe('private matches', () => {
  it('starts on join and charges only the moving player, once', () => {
    const s = game();
    expect(remaining(s, 'white', 4000)).toBe(57000);
    const e4 = { type: 'move', move: 'e2e4' };
    expect(() => apply(s, 'black', e4, 4000)).toThrow();
    expect(() => apply(s, 'white', { ...e4, move: 'e2e5' }, 4000)).toThrow();
    const next = apply(s, 'white', e4, 4000);
    expect(next.moves).toEqual(['e4']);
    expect(next.clock.white).toBe(59000);
    expect(remaining(next, 'black', 4400)).toBe(59600);
    expect(() => apply(next, 'white', e4, 4500)).toThrow();
    expect(() => apply(next, 'black', { type: 'join', name: 'Third' }, 4500)).toThrow();
  });
  it('flags at the deadline even with both players away', () => {
    const s = game();
    expect(expire(s, 60999)).toBe(s);
    expect(expire(s, 61000).result).toBe('0-1');
    expect(() => apply(s, 'white', { type: 'move', move: 'e2e4' }, 61000)).toThrow();
  });
});
it('requires mutual consent for draws and swaps colours only on mutual rematch', () => {
  const s = game();
  const offer = apply(s, 'black', { type: 'offer' }, 1100);
  expect(() => apply(offer, 'black', { type: 'accept' }, 1200)).toThrow();
  expect(apply(offer, 'white', { type: 'decline' }, 1200).offer).toBeUndefined();
  const end = apply(offer, 'white', { type: 'accept' }, 1300);
  expect(end.result).toBe('1/2-1/2');
  expect(remaining(end, 'white', 9000)).toBe(59700);
  const request = apply(end, 'black', { type: 'rematch' }, 1500);
  expect(apply(request, 'black', { type: 'rematch' }, 1600).round).toBe(1);
  const next = apply(request, 'white', { type: 'rematch' }, 1700);
  expect(next.round).toBe(2);
  expect(next.names.white).toBe('Bella');
  expect(next.clock.white).toBe(60000);
  expect(apply(next, 'white', { type: 'resign' }, 1800).result).toBe('0-1');
});
it('recognizes mate and enforces the final position in untimed games', () => {
  let s = apply(create('A', 'black', 0, 0, 0), 'white', { type: 'join', name: 'B' }, 1);
  for (const [i, move] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries())
    s = apply(s, i % 2 ? 'black' : 'white', { type: 'move', move }, i * 100000 + 1);
  expect(s.termination).toBe('Checkmate');
  expect(s.result).toBe('0-1');
  expect(() => apply(s, 'white', { type: 'resign' }, 600000)).toThrow();
});
it('rejects invalid names and settings', () => {
  expect(() => create('  ', 'white', 300, 0, 0)).toThrow();
  expect(() => create('A', 'white', -1, 0, 0)).toThrow();
  expect(() => create('A', 'white', 0, 2, 0)).toThrow();
});
it('preserves checks, castling, en passant and underpromotion across syncs', () => {
  function play(line: string) {
    let s = game();
    for (const [i, move] of line.split(' ').entries())
      s = apply(s, i % 2 ? 'black' : 'white', { type: 'move', move }, 2000 + i);
    return s.moves.at(-1);
  }
  expect(play('e2e4 a7a6 e4e5 d7d5 e5d6')).toBe('exd6');
  expect(play('e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1')).toBe('O-O');
  expect(play('a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8n')).toBe('bxa8=N');
});
it('recognizes a repeated position across independent room updates', () => {
  let s = game();
  for (const [i, move] of 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8'.split(' ').entries()) {
    s = apply(structuredClone(s), i % 2 ? 'black' : 'white', { type: 'move', move }, 2000 + i);
  }
  expect(s.termination).toBe('Threefold repetition');
  expect(s.result).toBe('1/2-1/2');
});
