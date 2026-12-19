import { playableCopy } from '../../src/storage/validation';
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { expect, it } from 'vitest';
import { createGame, parsePgnFile } from '../../src/core/game/model';
import { IdbGameStore } from '../../src/storage/idbStore';
import { analyseGame } from '../../src/core/review/analysis';
import { nodeStockfish } from '../helpers/nodeEngine';
import { isBackup, readReview } from '../../src/storage/types';

const game = () => createGame({ white: 'Me', black: 'Guest', myColor: 'white' });

it('only one concurrent save can advance a revision', async () => {
  const a = await IdbGameStore.open('tabs'),
    b = await IdbGameStore.open('tabs');
  const g = await a.save(game());
  const writes = await Promise.allSettled([a.save({ ...g, moves: ['e4'] }), b.save({ ...g, moves: ['d4'] })]);
  expect(writes.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  const winner = await a.get(g.id);
  await expect(b.save(g)).rejects.toMatchObject({ name: 'SaveConflict' });
  expect(await a.get(g.id)).toEqual(winner);
});

it('stale saves cannot undo bin changes, restore or purge', async () => {
  const s = await IdbGameStore.open('bin-protect');
  const g = await s.save(game());
  await s.moveToBin(g.id);
  await expect(s.save(g)).rejects.toThrow();
  await s.restoreFromBin(g.id);
  await expect(s.save(g)).rejects.toThrow();
  await s.moveToBin(g.id);
  await s.purgeBin(Date.now() + 32 * 86400000);
  await expect(s.save(g)).rejects.toThrow();
});

it('rejects a bad second row before touching the first and protects restored revisions', async () => {
  const s = await IdbGameStore.open('restore-protect');
  const g = await s.save({ ...game(), moves: ['e4'] });
  const b = await s.exportBackup();
  b.games[0].updatedAt += 1000;
  b.games[0].moves = ['d4'];
  for (const bad of [{}, { ...game(), moves: ['Ke3'] }, b.games[0]]) {
    const broken = { ...b, games: [...b.games, bad] };
    expect(isBackup(broken)).toBe(false);
    await expect(s.importBackup(broken as typeof b)).rejects.toThrow();
    expect(await s.get(g.id)).toEqual(g);
  }
  await s.importBackup(b);
  await expect(s.save(g)).rejects.toThrow();
  expect((await s.get(g.id))?.moves).toEqual(['d4']);
});

it('rolls back earlier writes if the database refuses a later review', async () => {
  const s = await IdbGameStore.open('rollback');
  const b = await s.exportBackup();
  b.games = [game(), game()];
  // Pass validation, then simulate a synchronous storage failure during put().
  b.analyses[b.games[1].id] = { engine: 'test', evals: [], uncloneable: () => 1 };
  expect(isBackup(b)).toBe(true);
  await expect(s.importBackup(b)).rejects.toMatchObject({ name: 'DataCloneError' });
  expect(await s.list()).toEqual([]);
});

it('isolates damaged records without deleting their raw data', async () => {
  const s = await IdbGameStore.open('damaged');
  const good = await s.save(game());
  const broken = { ...game(), moves: ['Ke3'] };
  const db = await openDB('damaged');
  await db.put('games', broken);
  await db.put('analyses', { gameId: good.id, analysis: { version: 2, positions: 42 } });
  expect(await s.list()).toEqual([good]);
  expect(await s.get(broken.id)).toBeUndefined();
  expect(await s.getAnalysis(good.id)).toBeUndefined();
  expect(await db.get('games', broken.id)).toEqual(broken);
  db.close();
});

it('rejects custom starts even if the first move is also legal from the normal start', () => {
  const { games, errors } = parsePgnFile(
    '[Event "Custom"]\n[SetUp "1"]\n[FEN "7k/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 *\n[Event "Normal"]\n\n1. d4 *',
  );
  expect(games.map((g) => g.moves)).toEqual([['d4']]);
  expect(errors[0]).toMatch(/starting position/);
});

it('restores a newer reviewed game with its own analysis and leaves older copies out', async () => {
  const s = await IdbGameStore.open('replace-reviewed');
  const g = await s.save({ ...game(), moves: ['e4'] });
  await s.saveAnalysis(g.id, { engine: 'old', evals: [1] });
  const old = await s.exportBackup();
  const newer = structuredClone(old);
  newer.games[0].updatedAt += 200;
  newer.games[0].moves = ['d4'];
  newer.analyses[g.id] = { engine: 'new', evals: [2] };
  await s.importBackup(newer);
  await s.importBackup(old);
  expect(await s.getAnalysis(g.id)).toEqual({ engine: 'new', evals: [2] });
  expect((await s.get(g.id))?.moves).toEqual(['d4']);
});

it('refuses a damaged analysis before committing a backup', async () => {
  const s = await IdbGameStore.open('review-validation');
  const b = await s.exportBackup();
  const g = game();
  b.games.push(g);
  b.analyses[g.id] = { version: 2, positions: 42 };
  await expect(s.importBackup(b)).rejects.toThrow();
  expect(await s.get(g.id)).toBeUndefined();
});

it('recovers only the playable prefix and preserves the original record', async () => {
  const g = { ...game(), moves: ['e4', 'e5', 'Ke3', 'Nf3'] };
  const copy = playableCopy(g);
  expect(copy?.id).not.toEqual(g.id);
  expect(copy?.moves).toEqual(['e4', 'e5']);
  expect(copy?.finished).toBe(false);
  expect(g.moves).toHaveLength(4);
  expect(playableCopy({ ...g, moves: ['Ke3'] })).toBeUndefined();
});

it('keeps a real reviewed game playable through backup and restore', async () => {
  const store = await IdbGameStore.open('review-source');
  const g = await store.save({ ...game(), moves: ['f3', 'e5', 'g4', 'Qh4#'], result: '0-1', finished: true });
  const engine = nodeStockfish();
  try {
    const analysis = await analyseGame({ engine, moves: g.moves, settings: { nodes: 5000, multiPv: 1, alternatives: 3 } });
    await store.saveAnalysis(g.id, analysis);
    const target = await IdbGameStore.open('review-copy');
    await target.importBackup(JSON.parse(JSON.stringify(await store.exportBackup())));
    expect(await readReview(target, g.id)).toEqual(analysis);
  } finally {
    engine.dispose();
  }
}, 30000);
