/**
 * The one place screens get an engine from. Screens only see the `Engine`
 * interface, so the engine can be replaced here without touching them.
 *
 * Two builds of Stockfish 19 are available:
 * - full: the strongest (about 99 MB, downloaded once and kept on the phone);
 * - lite: a smaller network (about 2 MB), used when the full one cannot load.
 */
import type { Engine } from './types';
// Keep the worker launcher in the page bundle across deployments. The worker and WASM load on demand.
import { StockfishEngine } from './stockfish';

export type EngineFlavor = 'full' | 'lite';

export interface EngineBuild {
  flavor: EngineFlavor;
  /** Stored with every analysis; a review is never resumed with a different engine. */
  id: string;
  name: string;
  script: string;
  wasm: string;
  /** Approximate download size in MB, for the interface. */
  sizeMb: number;
}

export const ENGINES: Record<EngineFlavor, EngineBuild> = {
  full: {
    flavor: 'full',
    id: 'stockfish-19.0.2-single',
    name: 'Stockfish 19',
    script: 'engine/stockfish-19-single.js',
    wasm: 'engine/stockfish-19-single.wasm',
    sizeMb: 99,
  },
  lite: {
    flavor: 'lite',
    id: 'stockfish-19.0.2-lite-single',
    name: 'Stockfish 19 lite',
    script: 'engine/stockfish-19-lite-single.js',
    wasm: 'engine/stockfish-19-lite-single.wasm',
    sizeMb: 2,
  },
};

/** Every engine whose saved reviews can still be shown. */
export const ENGINE_IDS: ReadonlyArray<string> = Object.values(ENGINES).map((e) => e.id);

/** Kept for code that only needs the default lite id (tests, old data). */
export const ENGINE_ID = ENGINES.lite.id;

const PREF_KEY = 'chess-coach:engine';
const LOADING_KEY = 'chess-coach:engine-loading';
const FAILED_KEY = 'chess-coach:engine-full-failed';

const storage = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** The engine the owner chose; the full one unless they picked lite. */
export function preferredFlavor(): EngineFlavor {
  return storage()?.getItem(PREF_KEY) === 'lite' ? 'lite' : 'full';
}

/** Choosing an engine also clears an earlier failure, so the full one is tried again. */
export function setPreferredFlavor(flavor: EngineFlavor): void {
  storage()?.setItem(PREF_KEY, flavor);
  storage()?.removeItem(FAILED_KEY);
  storage()?.removeItem(LOADING_KEY);
}

/** Why the full engine could not be used on this phone, if it failed before. */
export function fullEngineFailure(): string | null {
  return storage()?.getItem(FAILED_KEY) ?? null;
}

export interface CreateOptions {
  /** Download progress of the full engine (bytes so far, total bytes or 0 when unknown). */
  onDownload?: (loaded: number, total: number) => void;
}

/** The engine in use right now: the full one, unless it is switched off or failed on this phone. */
export function activeFlavor(): EngineFlavor {
  if (preferredFlavor() === 'lite') return 'lite';
  const s = storage();
  // A load that never finished means Safari closed the page (usually: out of memory).
  if (s?.getItem(LOADING_KEY)) {
    s.removeItem(LOADING_KEY);
    s.setItem(FAILED_KEY, 'The page was closed while the full engine was loading, probably because it ran out of memory.');
  }
  return s?.getItem(FAILED_KEY) ? 'lite' : 'full';
}

export async function createEngine(options: CreateOptions = {}): Promise<Engine> {
  if (activeFlavor() === 'full') {
    const s = storage();
    let starting = false;
    try {
      const engine = await StockfishEngine.create(ENGINES.full, options.onDownload, undefined, () => {
        starting = true;
        // If Safari closes the page from here on, the next visit knows the full engine is too big for this phone.
        s?.setItem(LOADING_KEY, String(Date.now()));
      });
      s?.removeItem(LOADING_KEY);
      return engine;
    } catch (e) {
      s?.removeItem(LOADING_KEY);
      // A failed download (no connection) is tried again next time; a failed start is remembered.
      if (starting) s?.setItem(FAILED_KEY, e instanceof Error ? e.message : String(e));
    }
  }
  return StockfishEngine.create(ENGINES.lite);
}

/**
 * The small engine on its own, for jobs that need many quick looks rather than the strongest score:
 * the bots' safety check (their ratings were measured with this engine).
 */
export async function createLiteEngine(): Promise<Engine> {
  return StockfishEngine.create(ENGINES.lite);
}
