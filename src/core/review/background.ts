/**
 * Analyses a game while it is being played, so the review is ready soon after
 * the last move. Nothing is shown during the game: results only go to storage,
 * and the review screen shows them once the analysis is complete.
 *
 * - Every position is searched as soon as it appears (its score does not depend
 *   on later moves), with the same settings as the review.
 * - A taken-back move only throws away the positions after it.
 * - A search that is running is never cut short (a cut search gives a weaker
 *   score); the analyser waits for it and then moves on to the new position.
 * - Only one engine runs at a time, and it is closed when the screen closes.
 */
import type { Engine } from '../../engine/types';
import { analyseGame, firstPassDone, isComplete, type StoredAnalysis } from './analysis';

export interface BackgroundOptions {
  createEngine: () => Promise<Engine>;
  load: () => Promise<StoredAnalysis | undefined>;
  save: (analysis: StoredAnalysis) => Promise<void>;
  /** Called when the whole analysis (both passes) is complete. */
  onComplete?: (analysis: StoredAnalysis) => void;
  onError?: (error: unknown) => void;
}

export class BackgroundAnalyser {
  private engine: Promise<Engine> | null = null;
  private target: { moves: string[]; finished: boolean } | null = null;
  private running: Promise<void> | null = null;
  private generation = 0;
  private closed = false;

  constructor(private readonly options: BackgroundOptions) {}

  /** The game changed (a move, a take-back, or the game ended). */
  update(moves: ReadonlyArray<string>, finished: boolean): void {
    if (this.closed) return;
    this.target = { moves: [...moves], finished };
    this.generation++;
    if (!this.running) this.running = this.loop().finally(() => (this.running = null));
  }

  /** Resolves when the analyser has nothing left to do (for tests). */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  close(): void {
    this.closed = true;
    this.generation++;
    void this.engine?.then((e) => e.dispose()).catch(() => undefined);
    this.engine = null;
  }

  private async loop(): Promise<void> {
    let seen = -1;
    while (!this.closed && seen !== this.generation) {
      seen = this.generation;
      const target = this.target!;
      try {
        const existing = await this.options.load();
        if (existing && existing.moves.join(' ') === target.moves.join(' ')) {
          // Nothing to do: don't load the engine at all.
          if (target.finished && isComplete(existing)) {
            this.options.onComplete?.(existing);
            continue;
          }
          if (!target.finished && firstPassDone(existing)) continue;
        }
        this.engine ??= this.options.createEngine();
        const engine = await this.engine;
        if (this.closed) return;
        const result = await analyseGame({
          engine,
          moves: target.moves,
          existing,
          firstPassOnly: !target.finished,
          // Stop between positions when the game has changed, or the screen closed.
          shouldStop: () => this.closed || seen !== this.generation,
          save: async (a) => {
            if (!this.closed) await this.options.save(a);
          },
        });
        if (!this.closed && seen === this.generation && target.finished && result.completedAt) this.options.onComplete?.(result);
      } catch (e) {
        this.options.onError?.(e);
        return;
      }
    }
  }
}
