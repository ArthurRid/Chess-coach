/**
 * The storage boundary. Screens use this interface only, so the storage
 * technology can change (with an upgrade step for old data) without touching them.
 */
import type { SavedGame } from '../core/game/model';

import { backupAnalysis, record, validAnalysis, validGame } from './validation';

export class SaveConflict extends Error {
  constructor() {
    super('Another copy of this game has changed. Save your moves separately.');
    this.name = 'SaveConflict';
  }
}

export const BIN_DAYS = 30;

export interface Backup {
  format: 'chess-coach-backup';
  version: 1;
  exportedAt: string;
  games: SavedGame[];
  /** Stored analyses by game id (format owned by the review module). */
  analyses: Record<string, unknown>;
}

export interface RestoreSummary {
  added: number;
  updated: number;
  unchanged: number;
}

export interface GameStore {
  /** Games not in the bin, most recently changed first. */
  damaged(): Promise<unknown[]>;
  list(): Promise<SavedGame[]>;
  listBin(): Promise<SavedGame[]>;
  get(id: string): Promise<SavedGame | undefined>;
  /** Saves immediately; bumps `revision` and `updatedAt`. Returns the stored copy. */
  save(game: SavedGame): Promise<SavedGame>;
  moveToBin(id: string, revision?: number): Promise<void>;
  restoreFromBin(id: string): Promise<void>;
  /** Deletes games that have been in the bin longer than BIN_DAYS. Returns how many. */
  purgeBin(now?: number): Promise<number>;
  getAnalysis(gameId: string): Promise<unknown | undefined>;
  saveAnalysis(gameId: string, analysis: unknown): Promise<void>;
  exportBackup(): Promise<Backup>;
  /** Merges a backup: never deletes, keeps whichever copy of a game is newer. */
  importBackup(backup: Backup): Promise<RestoreSummary>;
}

export function isBackup(value: unknown): value is Backup {
  if (
    !record(value) ||
    value.format !== 'chess-coach-backup' ||
    value.version !== 1 ||
    typeof value.exportedAt !== 'string' ||
    !Array.isArray(value.games) ||
    !value.games.every(validGame) ||
    !record(value.analyses)
  )
    return false;
  const ids = new Set(value.games.map((g) => g.id));
  return (
    ids.size === value.games.length && Object.entries(value.analyses).every(([id, a]) => ids.has(id) && backupAnalysis(id, a))
  );
}

/** Only current, readable reviews go to screens. Preserve legacy engine data for backup. */
export async function readReview(store: GameStore, id: string) {
  const data = await store.getAnalysis(id);
  return validAnalysis(id, data) ? data : undefined;
}
