import { useEffect, useState } from 'preact/hooks';
import type { SavedGame } from '../../core/game/model';
import { BIN_DAYS } from '../../storage/types';
import { getStore } from '../store';

export function BinPage() {
  const [games, setGames] = useState<SavedGame[]>([]);
  const load = async () => setGames(await (await getStore()).listBin());
  useEffect(() => {
    void load();
  }, []);

  async function restore(id: string) {
    await (await getStore()).restoreFromBin(id);
    await load();
  }

  return (
    <section class="card">
      <h1>Bin</h1>
      <p class="muted">Deleted games stay here for {BIN_DAYS} days, then they are removed for good.</p>
      {games.length === 0 && <p>The bin is empty.</p>}
      <ul class="game-list">
        {games.map((g) => {
          const daysLeft = Math.max(0, BIN_DAYS - Math.floor((Date.now() - (g.deletedAt ?? 0)) / 86_400_000));
          return (
            <li key={g.id} class="bin-row">
              <span>
                <strong>
                  {g.white} vs {g.black}
                </strong>
                <span class="muted">
                  {g.date.replace(/\./g, '-')} · removed for good in {daysLeft} day{daysLeft === 1 ? '' : 's'}
                </span>
              </span>
              <button class="button" onClick={() => restore(g.id)}>
                Restore
              </button>
            </li>
          );
        })}
      </ul>
      <a href="#/">Back to your games</a>
    </section>
  );
}
