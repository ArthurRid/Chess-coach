/**
 * The bots in the app. A new bot is a new entry here (plus its openings in scripts/build-bot-books.mjs):
 * no other code needs to change.
 *
 * `rating` is the target. `maiaElo` and `maxDrop` were tuned with test games against real players' mistakes
 * (step 2 of the plan, 2026-12-17) so that each bot plays near its target; Pip needed no change.
 */
import type { BotProfile } from './types';

export const BOTS: readonly BotProfile[] = [
  {
    id: 'pip',
    name: 'Pip',
    rating: 400,
    kind: 'human',
    style: 'Just learned the rules',
    hello: "Hi, I'm Pip. Good luck.",
    lean: {},
  },
  {
    id: 'benny',
    maiaElo: 875,
    maxDrop: 70,
    name: 'Benny',
    rating: 1000,
    kind: 'human',
    style: 'Early queen attacks',
    hello: "Hello, I'm Benny. Let's play.",
    lean: { queenEarly: 0.6, check: 0.3 },
  },
  {
    id: 'rosa',
    maiaElo: 750,
    maxDrop: 70,
    name: 'Rosa',
    rating: 1100,
    kind: 'human',
    style: 'Solid, likes to trade pieces',
    hello: "Hi, I'm Rosa. Have a good game.",
    lean: { trade: 0.6 },
  },
  {
    id: 'marguerite',
    maiaElo: 1500,
    maxDrop: 70,
    name: 'Marguerite',
    rating: 1500,
    kind: 'human',
    style: 'Gambits, gives pawns for attack',
    hello: "Hello, I'm Marguerite. Ready when you are.",
    lean: { check: 0.4, forward: 0.15, trade: -0.3 },
  },
  ...(
    [
      [600, 600, 80],
      [1200, 1050, 70],
      [1800, 1900, 45],
      [2400, 2600, 22],
    ] as const
  ).map(
    ([rating, maiaElo, maxDrop]): BotProfile => ({
      id: `ladder-${rating}`,
      name: 'Ladder',
      rating,
      kind: 'human',
      style: 'Plain human style, no taste',
      hello: "Hi, I'm Ladder. Pick a step.",
      lean: {},
      maiaElo,
      maxDrop,
    }),
  ),
  {
    id: 'machine',
    name: 'The Machine',
    rating: 3000,
    kind: 'engine',
    style: 'Plays the best move it finds',
    hello: "Hello. I'm The Machine.",
    lean: {},
  },
];

export function botById(id: string): BotProfile | undefined {
  return BOTS.find((b) => b.id === id);
}
