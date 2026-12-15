/**
 * Training photos, kept on this device only, in their own IndexedDB database so
 * they never mix with saved games. Nothing is stored unless the owner saves a photo.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Point } from './geometry';

export interface TrainingPhoto {
  id: string;
  createdAt: number;
  image: Blob;
  width: number;
  height: number;
  /** Board corners a1, h1, h8, a8 as fractions (0..1) of the photo's width and height. */
  corners: Point[];
  /** The position on the board (FEN), when known. */
  fen: string | null;
  /** Free text such as "side view, lamp light". */
  note: string;
}

interface Schema extends DBSchema {
  photos: { key: string; value: TrainingPhoto };
}

let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;

export function photoDb(name = 'chess-coach-training'): Promise<IDBPDatabase<Schema>> {
  if (!dbPromise || name !== 'chess-coach-training') {
    const p = openDB<Schema>(name, 1, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) db.createObjectStore('photos', { keyPath: 'id' });
      },
    });
    if (name !== 'chess-coach-training') return p;
    dbPromise = p;
  }
  return dbPromise;
}

export async function savePhoto(photo: Omit<TrainingPhoto, 'id' | 'createdAt'>, db?: IDBPDatabase<Schema>): Promise<TrainingPhoto> {
  const full: TrainingPhoto = { ...photo, id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, createdAt: Date.now() };
  await (db ?? (await photoDb())).put('photos', full);
  return full;
}

export async function listPhotos(db?: IDBPDatabase<Schema>): Promise<TrainingPhoto[]> {
  const all = await (db ?? (await photoDb())).getAll('photos');
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function deletePhoto(id: string, db?: IDBPDatabase<Schema>): Promise<void> {
  await (db ?? (await photoDb())).delete('photos', id);
}

export async function deleteAllPhotos(db?: IDBPDatabase<Schema>): Promise<void> {
  await (db ?? (await photoDb())).clear('photos');
}
