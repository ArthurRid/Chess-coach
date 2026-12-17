/**
 * Gives screens a ready bot. Every bot shares one Maia-3 model and one small Stockfish
 * (the lite build, which is also what the bots' ratings were measured with).
 */
import { createLiteEngine } from '../engine';
import type { Engine } from '../engine/types';
import { createBot } from './brain';
import { loadHumanModel } from './maia/model';
import { botById } from './profiles';
import type { BotPlayer, BotProfile } from './types';

let engine: Promise<Engine> | null = null;

export async function getBotPlayer(id: string): Promise<BotPlayer> {
  const profile = botById(id);
  if (!profile) throw new Error(`Unknown bot: ${id}`);
  engine ??= createLiteEngine().catch((e) => {
    engine = null;
    throw e;
  });
  const [model, e] = await Promise.all([loadHumanModel(), engine]);
  return createBot(profile, { model, engine: e });
}

/** "Ladder 1200" for Ladder's steps, the plain name for everyone else. */
export function botDisplayName(profile: BotProfile): string {
  return profile.id.startsWith('ladder-') ? `${profile.name} ${profile.rating}` : profile.name;
}

export const LEVELS: { name: string; range: string; min: number; max: number }[] = [
  { name: 'Beginner', range: 'up to 800', min: 0, max: 800 },
  { name: 'Intermediate', range: '900 to 1400', min: 801, max: 1400 },
  { name: 'Advanced', range: '1500 to 2000', min: 1401, max: 2000 },
  { name: 'Master', range: '2100 and up', min: 2001, max: 2999 },
  { name: 'Engine', range: 'full Stockfish', min: 3000, max: Infinity },
];
