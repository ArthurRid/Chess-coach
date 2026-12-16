/**
 * The one place screens get an engine from. Screens only see the `Engine`
 * interface, so the engine can be replaced here without touching them.
 */
import type { Engine } from './types';

/** Stored with every analysis; a different engine means the review is redone. */
export const ENGINE_ID = 'stockfish-19.0.2-lite-single';

export async function createEngine(): Promise<Engine> {
  const { StockfishEngine } = await import('./stockfish');
  return StockfishEngine.create();
}
