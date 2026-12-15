import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IdbGameStore } from '../../src/storage/idbStore';
import { createGame, parsePgnFile, replay, toPgn } from '../../src/core/game/model';

let counter = 0;
const freshStore = () => IdbGameStore.open(`test-${++counter}`);

describe('IdbGameStore', () => {
  it('saves a game after every move and reads it back', async () => {
    const store = await freshStore();
    let game = createGame({ white: 'Arthur', black: 'Opponent', myColor: 'white' });
    for (const move of ['e4', 'e5', 'Nf3']) {
      game = await store.save({ ...game, moves: [...game.moves, move] });
    }
    const loaded = await store.get(game.id);
    expect(loaded?.moves).toEqual(['e4', 'e5', 'Nf3']);
    expect(loaded?.revision).toBe(3);
  });

  it('moves games to the bin, restores them, and only purges after 30 days', async () => {
    const store = await freshStore();
    const game = await store.save(createGame({ white: 'A', black: 'B', myColor: null }));
    await store.moveToBin(game.id);
    expect(await store.list()).toHaveLength(0);
    expect(await store.listBin()).toHaveLength(1);
    expect(await store.purgeBin(Date.now() + 29 * 86400000)).toBe(0);
    await store.restoreFromBin(game.id);
    expect(await store.list()).toHaveLength(1);
    await store.moveToBin(game.id);
    expect(await store.purgeBin(Date.now() + 31 * 86400000)).toBe(1);
    expect(await store.get(game.id)).toBeUndefined();
  });

  it('backs up everything and restores into an empty store without losing anything', async () => {
    const source = await freshStore();
    const a = await source.save({ ...createGame({ white: 'A', black: 'B', myColor: 'white' }), moves: ['d4', 'd5'] });
    await source.save(createGame({ white: 'C', black: 'D', myColor: 'black' }));
    await source.saveAnalysis(a.id, { engine: 'test', evals: [1, 2, 3] });
    const backup = JSON.parse(JSON.stringify(await source.exportBackup()));

    const target = await freshStore();
    expect(await target.importBackup(backup)).toEqual({ added: 2, updated: 0, unchanged: 0 });
    expect((await target.get(a.id))?.moves).toEqual(['d4', 'd5']);
    expect(await target.getAnalysis(a.id)).toEqual({ engine: 'test', evals: [1, 2, 3] });
    // Restoring twice changes nothing.
    expect(await target.importBackup(backup)).toEqual({ added: 0, updated: 0, unchanged: 2 });
  });

  it('keeps the newer copy when a backup holds an older version of a game', async () => {
    const store = await freshStore();
    const game = await store.save({ ...createGame({ white: 'A', black: 'B', myColor: null }), moves: ['e4'] });
    const backup = await store.exportBackup();
    await new Promise((r) => setTimeout(r, 5));
    await store.save({ ...game, moves: ['e4', 'c5'] });
    expect(await store.importBackup(backup)).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect((await store.get(game.id))?.moves).toEqual(['e4', 'c5']);
  });
});

describe('PGN', () => {
  it('exports a game as PGN and imports it back', () => {
    const game = { ...createGame({ white: 'Arthur', black: 'Bob', myColor: 'white' }), moves: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], result: '1-0' as const, finished: true, termination: 'Checkmate' };
    const pgn = toPgn(game);
    expect(pgn).toContain('[White "Arthur"]');
    expect(pgn).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
    const { games, errors } = parsePgnFile(pgn + '\n' + pgn);
    expect(errors).toEqual([]);
    expect(games).toHaveLength(2);
    expect(games[0].moves).toEqual(game.moves);
    expect(games[0].result).toBe('1-0');
    expect(replay(games[0]).isCheckmate()).toBe(true);
  });

  it('reports a game with an illegal move instead of dropping it silently', () => {
    const { games, errors } = parsePgnFile('[Event "x"]\n\n1. e4 e5 2. Ke3 *');
    expect(games).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });

  it('exports an empty game', () => {
    expect(toPgn(createGame({ white: 'A', black: 'B', myColor: null }))).toContain('*');
  });
});
