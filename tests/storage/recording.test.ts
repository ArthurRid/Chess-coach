import { expect, it } from 'vitest';
import { createGame, type SavedGame } from '../../src/core/game/model';
import { Recording, recoveryDrafts } from '../../src/storage/recording';

const game = () => createGame({ white: 'W', black: 'B', myColor: 'black' });
const mate = ['f3', 'e5', 'g4', 'Qh4#'];

it('records camera checkmate and reopens the game on takeback', async () => {
  const r = new Recording(game(), async (g) => g);
  await r.moves(mate);
  expect(await r.finish()).toMatchObject({ finished: true, result: '0-1', termination: 'Checkmate', moves: mate });
  await r.moves(mate.slice(0, 3));
  expect(await r.finish()).toMatchObject({ finished: false, result: '*', termination: undefined });
});

it('refuses to leave on failed Stop, retaining all moves for retry', async () => {
  let offline = true;
  const r = new Recording(game(), async (g) => {
    if (offline) throw Error('No space');
    return g;
  });
  await expect(r.moves(mate)).rejects.toThrow();
  await expect(r.finish()).rejects.toThrow();
  expect(r.latest.moves).toEqual(mate);
  offline = false;
  expect(await r.finish()).toMatchObject({ moves: mate, finished: true });
});

it('waits for the newest save, carrying revisions across rapid updates', async () => {
  const writes: SavedGame[] = [];
  const r = new Recording(game(), async (g) => {
    writes.push(g);
    return { ...g, revision: g.revision + 1 };
  });
  await Promise.all([r.moves(['e4']), r.moves(['e4', 'e5']), r.finish()]);
  expect(writes.map((g) => g.revision)).toEqual([0, 1]);
  expect(r.latest.moves).toEqual(['e4', 'e5']);
  expect(r.latest.revision).toBe(2);
});

it('keeps unsaved moves for recovery even without local storage, then clears the draft', async () => {
  const g = game();
  let fail = true;
  const r = new Recording(g, async (next) => {
    if (fail) throw Error('Storage unavailable');
    return next;
  });
  await expect(r.moves(['d4'])).rejects.toThrow();
  expect(recoveryDrafts().find((d) => d.game.id === g.id)?.game.moves).toEqual(['d4']);
  fail = false;
  await r.finish();
  expect(recoveryDrafts().some((d) => d.game.id === g.id)).toBe(false);
});
