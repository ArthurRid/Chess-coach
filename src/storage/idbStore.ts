/** GameStore backed by the browser's IndexedDB, which lives only on this device. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SavedGame } from '../core/game/model';
import { backupAnalysis, validGame } from './validation';
import { BIN_DAYS, SaveConflict, isBackup, type Backup, type GameStore, type RestoreSummary } from './types';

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

  async damaged(): Promise<unknown[]> {
    return (await this.db.getAll('games')).filter((g) => !validGame(g));
  }

  private async all(): Promise<SavedGame[]> {
    const games = await this.db.getAll('games');
    return games.filter(validGame).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async list(): Promise<SavedGame[]> {
    return (await this.all()).filter((g) => g.deletedAt === undefined);
  }

  async listBin(): Promise<SavedGame[]> {
    return (await this.all()).filter((g) => g.deletedAt !== undefined);
  }

  async get(id: string): Promise<SavedGame | undefined> {
    const row = await this.db.get('games', id);
    return validGame(row) ? row : undefined;
  }

  async save(game: SavedGame): Promise<SavedGame> {
    const tx = this.db.transaction('games', 'readwrite');
    const current = await tx.store.get(game.id);
    if (
      game.deletedAt !== undefined ||
      (current ? current.deletedAt !== undefined || current.revision !== game.revision : game.revision !== 0)
    )
      throw new SaveConflict();
    const stored = {
      ...game,
      moves: [...game.moves],
      updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1),
      revision: game.revision + 1,
    };
    await Promise.all([tx.store.put(stored), tx.done]);
    return stored;
  }

  private async changeBin(id: string, remove: boolean, revision?: number): Promise<void> {
    const tx = this.db.transaction('games', 'readwrite');
    const game = await tx.store.get(id);
    if (!game || (game.deletedAt !== undefined) === remove) return;
    if (revision !== undefined && game.revision !== revision) throw new SaveConflict();
    game.revision++;
    game.updatedAt = Math.max(Date.now(), game.updatedAt + 1);
    if (remove) game.deletedAt = Date.now();
    else delete game.deletedAt;
    await Promise.all([tx.store.put(game), tx.done]);
  }

  moveToBin(id: string, revision?: number) {
    return this.changeBin(id, true, revision);
  }

  restoreFromBin(id: string) {
    return this.changeBin(id, false);
  }

  async purgeBin(now = Date.now()): Promise<number> {
    let purged = 0;
    for (const { id } of await this.listBin()) {
      const tx = this.db.transaction(['games', 'analyses'], 'readwrite');
      const game = await tx.objectStore('games').get(id);
      if (game?.deletedAt !== undefined && now - game.deletedAt > BIN_DAYS * DAY_MS) {
        await Promise.all([tx.objectStore('games').delete(id), tx.objectStore('analyses').delete(id), tx.done]);
        purged++;
      }
    }
    return purged;
  }

  async getAnalysis(gameId: string): Promise<unknown | undefined> {
    const value = (await this.db.get('analyses', gameId))?.analysis;
    return backupAnalysis(gameId, value) ? value : undefined;
  }

  async saveAnalysis(gameId: string, analysis: unknown): Promise<void> {
    await this.db.put('analyses', { gameId, analysis });
  }

  async exportBackup(): Promise<Backup> {
    const tx = this.db.transaction(['games', 'analyses']);
    const [rows, reviews] = await Promise.all([tx.objectStore('games').getAll(), tx.objectStore('analyses').getAll()]);
    const games = rows.filter(validGame);
    const ids = new Set(games.map((g) => g.id));
    const analyses = Object.fromEntries(
      reviews.filter((r) => ids.has(r.gameId) && backupAnalysis(r.gameId, r.analysis)).map((r) => [r.gameId, r.analysis]),
    );
    return { format: 'chess-coach-backup', version: 1, exportedAt: new Date().toISOString(), games, analyses };
  }

  async importBackup(backup: Backup): Promise<RestoreSummary> {
    if (!isBackup(backup)) throw new Error('Invalid game or review. No changes were made.');
    const summary = { added: 0, updated: 0, unchanged: 0 };
    const tx = this.db.transaction(['games', 'analyses'], 'readwrite');
    const games = tx.objectStore('games');
    const reviews = tx.objectStore('analyses');
    try {
      for (const incoming of backup.games) {
        const id = incoming.id;
        const existing = await games.get(id);
        const replace = !existing || incoming.updatedAt > existing.updatedAt;
        if (replace) {
          const revision = existing ? Math.max(incoming.revision, existing.revision + 1) : incoming.revision;
          await games.put({ ...incoming, revision });
          if (existing) summary.updated++;
          else summary.added++;
        } else summary.unchanged++;
        const review = Object.hasOwn(backup.analyses, id) ? backup.analyses[id] : undefined;
        const sameMoves = existing && JSON.stringify(existing.moves) === JSON.stringify(incoming.moves);
        if (review !== undefined && (replace || (sameMoves && !(await reviews.get(id))))) {
          await reviews.put({ gameId: id, analysis: review });
        } else if (replace && !sameMoves) await reviews.delete(id);
      }
      await tx.done;
      return summary;
    } catch (error) {
      // Synchronous clone errors do not automatically abort an IndexedDB transaction.
      try {
        tx.abort();
      } catch {
        /* already aborted */
      }
      await tx.done.catch(() => undefined);
      throw error;
    }
  }
}

/** Asks Safari to keep this site's data even when storage is low or the site is unused. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
