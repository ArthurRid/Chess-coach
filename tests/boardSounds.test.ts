import { expect, it } from 'vitest';
import { moveCue } from '../src/ui/boardSounds';

it.each([
  ['e4', 'white'], ['exd5', 'capture'], ['exd6', 'capture'],
  ['Qxe4+', 'check'], ['Qh4#', 'mate'], ['Qxf7#', 'mate'], ['O-O', 'castle'],
  ['O-O-O', 'castle'], ['O-O+', 'check'], ['a8=N', 'promotion'],
  ['bxa8=Q+', 'check'],
])('selects the sound for %s', (san, cue) => {
  expect(moveCue(san, 'white')).toBe(cue);
});

it('uses the second knock for black', () => {
  expect(moveCue('e5', 'black')).toBe('black');
});
