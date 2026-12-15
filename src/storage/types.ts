/**
 * The storage boundary. Screens use this interface only, so the storage
 * technology can change (with an upgrade step for old data) without touching them.
 */
import type { SavedGame } from '../core/game/model';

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
  list(): Promise<SavedGame[]>;
  listBin(): Promise<SavedGame[]>;
  get(id: string): Promise<SavedGame | undefined>;
  /** Saves immediately; bumps `revision` and `updatedAt`. Returns the stored copy. */
  save(game: SavedGame): Promise<SavedGame>;
  moveToBin(id: string): Promise<void>;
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
  const v = value as Backup;
  return !!v && v.format === 'chess-coach-backup' && v.version === 1 && Array.isArray(v.games);
}
