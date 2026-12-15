import { useEffect, useState } from 'preact/hooks';
import type { SavedGame } from '../../core/game/model';
import { BIN_DAYS } from '../../storage/types';
import { getStore } from '../store';
import { SubPage } from '../components/SubPage';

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
    <SubPage title="Bin">
      <p class="muted">Deleted games stay here for {BIN_DAYS} days, then they are removed for good.</p>
      {games.length === 0 && <p>The bin is empty.</p>}
      <div>
        {games.map((g) => {
          const daysLeft = Math.max(0, BIN_DAYS - Math.floor((Date.now() - (g.deletedAt ?? 0)) / 86_400_000));
          return (
            <div key={g.id} class="row">
              <span class="main">
                <div class="t">
                  {g.white} vs {g.black}
                </div>
                <div class="s">
                  {g.date.replace(/\./g, '-')} · removed for good in {daysLeft} day{daysLeft === 1 ? '' : 's'}
                </div>
              </span>
              <button class="btn tinted" onClick={() => restore(g.id)}>
                Restore
              </button>
            </div>
          );
        })}
      </div>
    </SubPage>
  );
}
