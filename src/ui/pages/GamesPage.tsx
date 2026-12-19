import { Recovery } from '../components/Recovery';
import { useEffect, useState } from 'preact/hooks';
import { GameRow } from '../components/GameRow';
import { Icon } from '../components/Icon';
import { TabBar } from '../components/TabBar';
import { getStore } from '../store';
import { loadSummaries, type GameSummary } from '../summaries';

export function GamesPage() {
  const [all, setAll] = useState<GameSummary[] | null>(null);
  useEffect(() => {
    void getStore().then(loadSummaries).then(setAll);
  }, []);

  return (
    <div class="screen with-tabs">
      <div class="title-row" style={{ paddingTop: '14px' }}>
        <h1 class="large-title">Games</h1>
        <a class="icon-btn brass" href="#/new" aria-label="New game">
          <Icon name="plus" size={26} stroke={2.1} />
        </a>
      </div>
      <p class="subtitle">Saved on this phone only. Each move is saved the moment you make it.</p>
      <div class="pad" style={{ marginTop: '12px' }}>
        <Recovery />
        {all === null && <p class="muted">Loading…</p>}
        {all?.length === 0 && (
          <div class="empty-state">
            <h3>No games yet</h3>
            <p>Record a game as you play, or import a PGN file from More.</p>
            <p style={{ marginTop: '18px' }}>
              <a class="btn primary" href="#/new">
                New game
              </a>
            </p>
          </div>
        )}
        {all?.map((s) => (
          <GameRow key={s.game.id} s={s} />
        ))}
      </div>
      <TabBar active="games" />
    </div>
  );
}
