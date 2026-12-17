import { describe, expect, it } from 'vitest';
import { createGame, toPgn } from '../../src/core/game/model';
import { BOTS } from '../../src/bots/profiles';
import { botDisplayName, LEVELS } from '../../src/bots/player';

describe('games against a bot', () => {
  it('remembers which bot was played and says so in the PGN', () => {
    const g = createGame({ white: 'You', black: 'Benny', myColor: 'white', bot: { id: 'benny', name: 'Benny', rating: 1000 } });
    expect(g.bot).toEqual({ id: 'benny', name: 'Benny', rating: 1000 });
    const pgn = toPgn({ ...g, moves: ['e4', 'e5'] });
    expect(pgn).toContain('[Event "Game against a bot"]');
    expect(pgn).toContain('[Site "Chess Coach"]');
  });

  it('leaves ordinary games unchanged', () => {
    const g = createGame({ white: 'A', black: 'B', myColor: null });
    expect(g.bot).toBeUndefined();
    expect('bot' in g).toBe(false);
    expect(toPgn(g)).toContain('[Site "Over the board"]');
  });

  it('puts every bot in exactly one level', () => {
    for (const bot of BOTS) {
      const homes = LEVELS.filter((l) => bot.rating >= l.min && bot.rating <= l.max);
      expect(homes.length, botDisplayName(bot)).toBe(1);
    }
  });
});
