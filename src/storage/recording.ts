import { automaticEnding, newGameId, replay, type SavedGame } from '../core/game/model';
import { validGame } from './validation';

const prefix = 'chess-coach:draft:';
// If storage is full, an in-app Back swipe must still leave a recoverable copy.
const volatile = new Map<string, SavedGame>();

export function recoveryDrafts(): Array<{ key: string; game: SavedGame }> {
  const drafts = new Map(volatile);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix) || volatile.has(key)) continue;
      try {
        const game: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (validGame(game)) drafts.set(key, game);
      } catch {
        /* Leave unreadable drafts untouched. */
      }
    }
  } catch {
    /* Safari can disable localStorage. */
  }
  return Array.from(drafts, ([key, game]) => ({ key, game }));
}

export function forgetDraft(key: string) {
  volatile.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* A committed game remains safe. */
  }
}

export function asCopy(game: SavedGame): SavedGame {
  return { ...game, id: newGameId(), revision: 0 };
}

/** One writer per open game. A second tab gets its own emergency copy and
 * cannot advance this writer's revision until the database accepts its moves. */
export class Recording {
  private readonly key = prefix + newGameId();
  private tail: Promise<void> = Promise.resolve();
  private committed: SavedGame;
  latest: SavedGame;

  constructor(
    game: SavedGame,
    private readonly save: (g: SavedGame) => Promise<SavedGame>,
  ) {
    this.committed = this.latest = game;
  }

  moves(list: string[]) {
    const moves = [...list];
    const end = automaticEnding(replay({ moves }));
    return this.write({ ...this.latest, moves, finished: !!end, result: end?.result ?? '*', termination: end?.termination });
  }

  write(next: SavedGame): Promise<SavedGame> {
    this.latest = next;
    try {
      localStorage.setItem(this.key, JSON.stringify(next));
      volatile.delete(this.key);
    } catch {
      volatile.set(this.key, next);
    }
    const task = this.tail.then(async () => {
      const stored = await this.save({ ...next, revision: this.committed.revision });
      this.committed = stored;
      if (this.latest === next) {
        this.latest = stored;
        forgetDraft(this.key);
      }
      return stored;
    });
    this.tail = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async finish(): Promise<SavedGame> {
    await this.tail;
    return this.latest === this.committed ? this.committed : this.write(this.latest);
  }

  async saveCopy(): Promise<SavedGame> {
    await this.tail;
    const copy = await this.save(asCopy(this.latest));
    forgetDraft(this.key);
    return copy;
  }
}
