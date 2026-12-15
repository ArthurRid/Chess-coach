/** GameStore backed by the browser's IndexedDB, which lives only on this device. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SavedGame } from '../core/game/model';
import { BIN_DAYS, type Backup, type GameStore, type RestoreSummary } from './types';

interface Schema extends DBSchema {
  games: { key: string; value: SavedGame; indexes: { updatedAt: number } };
  analyses: { key: string; value: { gameId: string; analysis: unknown } };
}

const DB_NAME = 'chess-coach';
const DB_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

export class IdbGameStore implements GameStore {
  private constructor(private db: IDBPDatabase<Schema>) {}

  static async open(name = DB_NAME): Promise<IdbGameStore> {
    const db = await openDB<Schema>(name, DB_VERSION, {
      upgrade(database, oldVersion) {
        // Each new version adds a step here; old data is upgraded, never dropped.
        if (oldVersion < 1) {
          const games = database.createObjectStore('games', { keyPath: 'id' });
          games.createIndex('updatedAt', 'updatedAt');
          database.createObjectStore('analyses', { keyPath: 'gameId' });
        }
      },
    });
    return new IdbGameStore(db);
  }

  private async all(): Promise<SavedGame[]> {
    const games = await this.db.getAll('games');
    return games.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async list(): Promise<SavedGame[]> {
    return (await this.all()).filter((g) => g.deletedAt === undefined);
  }

  async listBin(): Promise<SavedGame[]> {
    return (await this.all()).filter((g) => g.deletedAt !== undefined);
  }

  get(id: string): Promise<SavedGame | undefined> {
    return this.db.get('games', id);
  }

  async save(game: SavedGame): Promise<SavedGame> {
    const stored: SavedGame = { ...game, moves: [...game.moves], updatedAt: Date.now(), revision: game.revision + 1 };
    await this.db.put('games', stored);
    return stored;
  }

  async moveToBin(id: string): Promise<void> {
    const game = await this.get(id);
    if (game) await this.db.put('games', { ...game, deletedAt: Date.now() });
  }

  async restoreFromBin(id: string): Promise<void> {
    const game = await this.get(id);
    if (game) {
      const { deletedAt: _removed, ...rest } = game;
      await this.db.put('games', rest);
    }
  }

  async purgeBin(now = Date.now()): Promise<number> {
    let purged = 0;
    for (const game of await this.listBin()) {
      if (game.deletedAt !== undefined && now - game.deletedAt > BIN_DAYS * DAY_MS) {
        const tx = this.db.transaction(['games', 'analyses'], 'readwrite');
        await Promise.all([tx.objectStore('games').delete(game.id), tx.objectStore('analyses').delete(game.id), tx.done]);
        purged++;
      }
    }
    return purged;
  }

  async getAnalysis(gameId: string): Promise<unknown | undefined> {
    return (await this.db.get('analyses', gameId))?.analysis;
  }

  async saveAnalysis(gameId: string, analysis: unknown): Promise<void> {
    await this.db.put('analyses', { gameId, analysis });
  }

  async exportBackup(): Promise<Backup> {
    const analyses: Record<string, unknown> = {};
    for (const row of await this.db.getAll('analyses')) analyses[row.gameId] = row.analysis;
    return {
      format: 'chess-coach-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      games: await this.all(),
      analyses,
    };
  }

  async importBackup(backup: Backup): Promise<RestoreSummary> {
    const summary: RestoreSummary = { added: 0, updated: 0, unchanged: 0 };
    for (const incoming of backup.games) {
      const existing = await this.get(incoming.id);
      if (!existing) {
        await this.db.put('games', incoming);
        summary.added++;
      } else if (incoming.updatedAt > existing.updatedAt) {
        await this.db.put('games', incoming);
        summary.updated++;
      } else {
        summary.unchanged++;
      }
      const analysis = backup.analyses?.[incoming.id];
      if (analysis !== undefined && !(await this.getAnalysis(incoming.id))) {
        await this.saveAnalysis(incoming.id, analysis);
      }
    }
    return summary;
  }
}

/** Asks Safari to keep this site's data even when storage is low or the site is unused. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
