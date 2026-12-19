/** Backup, restore and PGN import, shared by the More screen. Nothing is ever deleted by these. */
import { parsePgnFile } from '../core/game/model';
import { isBackup } from '../storage/types';
import { pickTextFile, shareOrDownload } from './files';
import { getStore, lastBackupAt, markBackedUp } from './store';

const DAY_MS = 86_400_000;

export async function backupAll(): Promise<string | null> {
  const store = await getStore();
  const data = await store.exportBackup();
  const stamp = new Date().toISOString().slice(0, 10);
  const outcome = await shareOrDownload(`chess-coach-backup-${stamp}.json`, JSON.stringify(data, null, 1), 'application/json');
  if (outcome === 'cancelled') return null;
  markBackedUp();
  return `Backup of ${data.games.length} game${data.games.length === 1 ? '' : 's'} created. Keep it in Files or iCloud Drive.`;
}

export async function restoreBackup(): Promise<string | null> {
  const text = await pickTextFile('.json,application/json');
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    if (!isBackup(data)) throw new Error('Invalid backup or damaged game data. No changes were made.');
    const s = await (await getStore()).importBackup(data);
    return `Restored: ${s.added} new, ${s.updated} updated, ${s.unchanged} already up to date. Nothing was deleted.`;
  } catch (e) {
    return `Could not restore: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export async function importPgn(): Promise<string | null> {
  const text = await pickTextFile('.pgn,application/x-chess-pgn,text/plain');
  if (!text) return null;
  const { games, errors } = parsePgnFile(text);
  const store = await getStore();
  for (const game of games) await store.save(game);
  return `Imported ${games.length} game${games.length === 1 ? '' : 's'}.` + (errors.length ? ` ${errors.length} could not be read: ${errors.join('; ')}` : '');
}

/** True when there are games and no backup in the last 7 days. */
export function needsBackup(gameCount: number): boolean {
  const last = lastBackupAt();
  return gameCount > 0 && (last === null || Date.now() - last > 7 * DAY_MS);
}
