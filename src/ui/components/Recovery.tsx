import { playableCopy } from '../../storage/validation';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { asCopy, forgetDraft, recoveryDrafts } from '../../storage/recording';
import { getStore } from '../store';
import { shareOrDownload } from '../files';
import { toPgn, type SavedGame } from '../../core/game/model';

export const exportMoves = (game: SavedGame) =>
  shareOrDownload('chess-coach-recovery.pgn', toPgn(game), 'application/x-chess-pgn');

export function Recovery() {
  const [drafts, setDrafts] = useState(recoveryDrafts);
  const [damaged, setDamaged] = useState<unknown[]>([]);
  const readable = useMemo(
    () =>
      damaged.flatMap((row) => {
        const copy = playableCopy(row);
        return copy ? [copy] : [];
      }),
    [damaged],
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getStore()
      .then((s) => s.damaged())
      .then(setDamaged);
    const refresh = () => setDrafts(recoveryDrafts());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  async function recover(key: string | null, game: SavedGame) {
    setBusy(true);
    try {
      const copy = await (await getStore()).save(asCopy(game));
      if (key) forgetDraft(key);
      window.location.hash = '#/game/' + copy.id;
    } catch {
      alert('Could not save a copy. Export the PGN to keep these moves.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {damaged.length > 0 && (
        <div class="notice warn">
          <p>
            {damaged.length} unreadable {damaged.length === 1 ? 'game' : 'games'} kept separately on this device. Export these
            records separately from your backup.
          </p>
          <button
            class="text-btn"
            onClick={() => shareOrDownload('chess-coach-damaged.json', JSON.stringify(damaged), 'application/json')}
          >
            Export original records
          </button>
          {readable.map((g) => (
            <div key={g.id}>
              <p>
                {g.white} vs {g.black} · {g.date}
              </p>
              <button class="btn" disabled={busy} onClick={() => recover(null, g)}>
                Recover first {g.moves.length} half-moves
              </button>
              <button class="text-btn" onClick={() => exportMoves(g)}>
                Export playable PGN
              </button>
            </div>
          ))}
        </div>
      )}
      {drafts.map(({ key, game }) => (
        <div key={key} class="notice warn">
          <p>
            Unsaved moves · {game.white} vs {game.black} · {game.moves.slice(-4).join(' ')}
          </p>
          <button class="btn" disabled={busy} onClick={() => recover(key, game)}>
            Save as separate game
          </button>
          <button class="text-btn" onClick={() => exportMoves(game)}>
            Export PGN
          </button>
          <button
            class="text-btn"
            disabled={busy}
            onClick={() => {
              if (confirm('Discard this unsaved copy?')) {
                forgetDraft(key);
                setDrafts(recoveryDrafts());
              }
            }}
          >
            Discard copy
          </button>
        </div>
      ))}
    </>
  );
}
