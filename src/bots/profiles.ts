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
    name: 'Tage the Tweaker',
    rating: 400,
    kind: 'human',
    style: 'Just learned the rules',
    hello: "Bro, my queen just looked at your king. I’m already geeking.",
    lean: {},
  },
  {
    id: 'benny',
    maiaElo: 875,
    maxDrop: 70,
    name: 'Roos the Rooster',
    rating: 1000,
    kind: 'human',
    style: 'Early queen attacks',
    hello: "I asked for a list of my weaknesses. They sent a blank page.",
    lean: { queenEarly: 0.6, check: 0.3 },
  },
  {
    id: 'rosa',
    maiaElo: 750,
    maxDrop: 70,
    name: 'Brage the Blunderer',
    rating: 1100,
    kind: 'human',
    style: 'Solid, likes to trade pieces',
    hello: "Let me finish my burger before you start that check bullshit.",
    lean: { trade: 0.6 },
  },
  {
    id: 'marguerite',
    maiaElo: 1500,
    maxDrop: 70,
    name: 'Ace the Alpha',
    rating: 1500,
    kind: 'human',
    style: 'Gambits, gives pawns for attack',
    hello: "Woof. Woof woof. GRRRR.",
    lean: { check: 0.4, forward: 0.15, trade: -0.3 },
  },
  ...(
    [
      [600, 600, 80, "Milan the Mindless", "ChatGPT, I’m playing chess. Just give me the move. No explanation."],
      [1200, 1050, 70, "Maurits the Menace", "I’d offer peace, but I’ve already started cooking."],
      [1800, 1900, 45, "Rinke the Rookless", "Castling is just admitting you’re scared."],
      [2400, 2600, 22, "Arthur Fischer", "Take your time. I’ve already decided how you lose."],
    ] as const
  ).map(
    ([rating, maiaElo, maxDrop, name, hello]): BotProfile => ({
      id: `ladder-${rating}`,
      name,
      rating,
      kind: 'human',
      style: 'Plain human style, no taste',
      hello,
      lean: {},
      maiaElo,
      maxDrop,
    }),
  ),
  {
    id: 'machine',
    name: 'Fisch',
    rating: 3000,
    kind: 'engine',
    style: 'Plays the best move it finds',
    hello: "Blub blub. (You’re playing for second.)",
    lean: {},
  },
];

export function botById(id: string): BotProfile | undefined {
  return BOTS.find((b) => b.id === id);
}

// A second line for the existing opening bubble, before either side has played twice.
export const openingLines = new Map<string, string>([
  ['ladder-1800', 'I’m bringing my king out. He paid to play too.'],
  ['machine', 'Blub. (I calculated this yesterday.)'],
  ['pip', 'My queen solos your entire bloodline. WATCH.'],
  ['ladder-600', 'It says ‘trust your instincts.’ I’m screwed.'],
  ['benny', 'When we disagree, that’s your first mistake.'],
  ['rosa', 'WHO THE HELL ATE MY FRIES? Oh. Me.'],
  ['ladder-1200', 'I’ll spare your king. The rest are getting cooked.'],
  ['marguerite', 'WOOF! WOOF! …woof.'],
  ['ladder-2400', 'You’re playing for second place in a two-man tournament.'],
]);
