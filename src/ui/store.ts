import { IdbGameStore, requestPersistentStorage } from '../storage/idbStore';
import type { GameStore } from '../storage/types';

let storePromise: Promise<GameStore> | null = null;

/** The one GameStore for the app. Opening it also asks Safari to keep the data and empties the old bin. */
export function getStore(): Promise<GameStore> {
  if (!storePromise) {
    storePromise = IdbGameStore.open().then(async (store) => {
      void requestPersistentStorage();
      await store.purgeBin();
      return store;
    });
  }
  return storePromise;
}

const LAST_BACKUP_KEY = 'chess-coach:last-backup';
const MY_NAME_KEY = 'chess-coach:my-name';

export function lastBackupAt(): number | null {
  const value = localStorage.getItem(LAST_BACKUP_KEY);
  return value ? Number(value) : null;
}

export function markBackedUp(): void {
  localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
}

export function myName(): string {
  return localStorage.getItem(MY_NAME_KEY) ?? 'Me';
}

export function setMyName(name: string): void {
  localStorage.setItem(MY_NAME_KEY, name);
}

const ANALYSE_DURING_GAME_KEY = 'chess-coach:analyse-during-game';

/** Analyse moves quietly while a game is being recorded (on unless switched off). */
export function analyseDuringGame(): boolean {
  return localStorage.getItem(ANALYSE_DURING_GAME_KEY) !== 'off';
}

export function setAnalyseDuringGame(on: boolean): void {
  localStorage.setItem(ANALYSE_DURING_GAME_KEY, on ? 'on' : 'off');
}

