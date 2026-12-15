import { useEffect, useState } from 'preact/hooks';
import { createGame, parsePgnFile, type PlayerColor, type SavedGame } from '../../core/game/model';
import { isBackup } from '../../storage/types';
import { pickTextFile, shareOrDownload } from '../files';
import { getStore, lastBackupAt, markBackedUp, myName, setMyName } from '../store';

const DAY_MS = 86_400_000;

function resultText(game: SavedGame): string {
  if (!game.finished) return 'In progress';
  if (game.result === '1/2-1/2') return 'Draw';
  return game.result === '1-0' ? `${game.white} won` : `${game.black} won`;
}

export function HomePage() {
  const [games, setGames] = useState<SavedGame[] | null>(null);
  const [binCount, setBinCount] = useState(0);
  const [showNew, setShowNew] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    const store = await getStore();
    setGames(await store.list());
    setBinCount((await store.listBin()).length);
  }

  useEffect(() => {
    void load();
  }, []);

  async function backup() {
    const store = await getStore();
    const data = await store.exportBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    const outcome = await shareOrDownload(`chess-coach-backup-${stamp}.json`, JSON.stringify(data, null, 1), 'application/json');
    if (outcome !== 'cancelled') {
      markBackedUp();
      setMessage(`Backup of ${data.games.length} game${data.games.length === 1 ? '' : 's'} created. Keep it in Files or iCloud Drive.`);
    }
  }

  async function restore() {
    const text = await pickTextFile('.json,application/json');
    if (!text) return;
    try {
      const data = JSON.parse(text);
      if (!isBackup(data)) throw new Error('This file is not a Chess Coach backup.');
      const store = await getStore();
      const s = await store.importBackup(data);
      setMessage(`Restored: ${s.added} new, ${s.updated} updated, ${s.unchanged} already up to date. Nothing was deleted.`);
      await load();
    } catch (e) {
      setMessage(`Could not restore: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function importPgn() {
    const text = await pickTextFile('.pgn,application/x-chess-pgn,text/plain');
    if (!text) return;
    const { games: parsed, errors } = parsePgnFile(text);
    const store = await getStore();
    for (const game of parsed) await store.save(game);
    setMessage(
      `Imported ${parsed.length} game${parsed.length === 1 ? '' : 's'}.` +
        (errors.length ? ` ${errors.length} could not be read: ${errors.join('; ')}` : ''),
    );
    await load();
  }

  const last = lastBackupAt();
  const needsBackup = (games?.length ?? 0) > 0 && (last === null || Date.now() - last > 7 * DAY_MS);

  return (
    <>
      <section class="card">
        <h1>Your games</h1>
        <p class="muted">Saved on this phone only. Each move is saved the moment you make it.</p>
        {showNew ? <NewGameForm onCancel={() => setShowNew(false)} /> : (
          <button class="button primary" onClick={() => setShowNew(true)}>
            New game
          </button>
        )}
        {games === null && <p class="muted">Loading…</p>}
        {games?.length === 0 && <p>No games yet. Tap "New game" to record one, or import a PGN file below.</p>}
        {games && games.length > 0 && (
          <ul class="game-list">
            {games.map((g) => (
              <li key={g.id}>
                <a href={`#/game/${g.id}`}>
                  <strong>
                    {g.white} vs {g.black}
                  </strong>
                  <span class="muted">
                    {g.date.replace(/\./g, '-')} · {Math.ceil(g.moves.length / 2)} moves · {resultText(g)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="card">
        <h2>Backup</h2>
        {needsBackup && (
          <p class="warning">
            {last === null ? "You haven't made a backup yet." : 'Your last backup is more than a week old.'} Safari can
            clear website data it thinks is unused, so keep a backup in Files or iCloud Drive.
          </p>
        )}
        {last !== null && <p class="muted">Last backup: {new Date(last).toLocaleString('en-GB')}</p>}
        <div class="button-row">
          <button class="button" onClick={backup}>
            Back up all games
          </button>
          <button class="button" onClick={restore}>
            Restore a backup
          </button>
          <button class="button" onClick={importPgn}>
            Import PGN
          </button>
        </div>
        {message && <p class="notice">{message}</p>}
        <p class="muted">
          Tip: add this site to your Home Screen (Share, then "Add to Home Screen"). Safari then treats it as an app and
          keeps its data more reliably.
        </p>
        {binCount > 0 && (
          <p>
            <a href="#/bin">Bin ({binCount})</a>: deleted games are kept for 30 days.
          </p>
        )}
      </section>
    </>
  );
}

function NewGameForm(props: { onCancel: () => void }) {
  const [me, setMe] = useState(myName());
  const [opponent, setOpponent] = useState('');
  const [color, setColor] = useState<PlayerColor | null>('white');

  async function start(e: Event) {
    e.preventDefault();
    setMyName(me.trim() || 'Me');
    const myLabel = me.trim() || 'Me';
    const other = opponent.trim() || 'Opponent';
    const game = createGame({
      white: color === 'black' ? other : color === 'white' ? myLabel : 'White',
      black: color === 'black' ? myLabel : color === 'white' ? other : 'Black',
      myColor: color,
    });
    const store = await getStore();
    const saved = await store.save(game);
    window.location.hash = `#/game/${saved.id}`;
  }

  return (
    <form class="new-game" onSubmit={start}>
      <label>
        Your name
        <input value={me} onInput={(e) => setMe((e.target as HTMLInputElement).value)} autocomplete="off" />
      </label>
      <label>
        Opponent
        <input
          value={opponent}
          placeholder="Opponent"
          onInput={(e) => setOpponent((e.target as HTMLInputElement).value)}
          autocomplete="off"
        />
      </label>
      <fieldset>
        <legend>You play</legend>
        {(
          [
            ['white', 'White'],
            ['black', 'Black'],
            [null, 'Not playing'],
          ] as const
        ).map(([value, label]) => (
          <label key={label} class="choice">
            <input type="radio" name="color" checked={color === value} onChange={() => setColor(value)} /> {label}
          </label>
        ))}
      </fieldset>
      <div class="button-row">
        <button class="button primary" type="submit">
          Start recording
        </button>
        <button class="button" type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
