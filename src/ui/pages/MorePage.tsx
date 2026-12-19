import { usePremoves } from '../premovePreference';
import { soundsEnabled, setSoundsEnabled } from '../boardSounds';
import { Recovery } from '../components/Recovery';
import { useEffect, useState } from 'preact/hooks';
import { backupAll, importPgn, needsBackup, restoreBackup } from '../backup';
import { Icon } from '../components/Icon';
import { TabBar } from '../components/TabBar';
import { getStore, lastBackupAt } from '../store';

export function MorePage() {
  const [premoves, togglePremoves] = usePremoves();
  const [sound, setSound] = useState(soundsEnabled);
  const [count, setCount] = useState(0);
  const [binCount, setBinCount] = useState(0);
  const [message, setMessage] = useState('');
  const [, refresh] = useState(0);

  async function load() {
    const store = await getStore();
    setCount((await store.list()).length);
    setBinCount((await store.listBin()).length);
  }
  useEffect(() => {
    void load();
  }, []);

  async function run(action: () => Promise<string | null>) {
    const text = await action();
    if (text) setMessage(text);
    await load();
    refresh((n) => n + 1);
  }

  const last = lastBackupAt();
  const due = needsBackup(count);
  const chev = (
    <span class="chev">
      <Icon name="chevron" size={18} />
    </span>
  );

  return (
    <div class="screen with-tabs">
      <div class="title-row" style={{ paddingTop: '14px' }}>
        <h1 class="large-title">More</h1>
      </div>
      <div class="pad">
        <Recovery />
        <div class="section-head"><h2>Board</h2></div>
        <button class="row" role="switch" aria-label="Board sounds" aria-checked={sound} onClick={() => {
          setSoundsEnabled(!sound);
          setSound(!sound);
        }}>
          <span class="main"><span class="t">Board sounds</span></span>
          <span>{sound ? 'On' : 'Off'}</span>
        </button>
        <button class="row" role="switch" aria-label="Premoves" aria-checked={premoves} onClick={togglePremoves}>
          <span class="main"><span class="t">Premoves</span></span>
          <span>{premoves ? 'On' : 'Off'}</span>
        </button>
        <div class="section-head">
          <h2>Backup</h2>
        </div>
        {due && (
          <p class="notice warn">
            {last === null ? "You haven't made a backup yet." : 'Your last backup is more than a week old.'} Safari can clear website data it
            thinks is unused, so keep a backup in Files or iCloud Drive.
          </p>
        )}
        {last !== null && <p class="muted">Last backup: {new Date(last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
        <button class="row" onClick={() => run(backupAll)}>
          <span class="main">
            <div class="t">Back up all games</div>
            <div class="s">Saves one file with every game and review</div>
          </span>
          {chev}
        </button>
        <button class="row" onClick={() => run(restoreBackup)}>
          <span class="main">
            <div class="t">Restore a backup</div>
            <div class="s">Adds games from a backup file. Nothing is deleted.</div>
          </span>
          {chev}
        </button>
        <button class="row" onClick={() => run(importPgn)}>
          <span class="main">
            <div class="t">Import PGN</div>
            <div class="s">Games from Lichess, Chess.com or another app</div>
          </span>
          {chev}
        </button>
        <a class="row" href="#/bin">
          <span class="main">
            <div class="t">Bin{binCount > 0 ? ` (${binCount})` : ''}</div>
            <div class="s">Deleted games are kept for 30 days</div>
          </span>
          {chev}
        </a>
        {message && <p class="notice">{message}</p>}
        <p class="muted" style={{ marginTop: '10px' }}>
          Tip: add this site to your Home Screen (Share, then "Add to Home Screen"). Safari then treats it as an app and keeps its data more
          reliably.
        </p>

        <div class="section-head">
          <h2>App</h2>
        </div>
        <a class="row" href="#/camera">
          <span class="main">
            <div class="t">Camera test</div>
            <div class="s">Line up the board and save training photos</div>
          </span>
          {chev}
        </a>
        <a class="row" href="#/label">
          <span class="main">
            <div class="t">Label a game video</div>
            <div class="s">Confirm the moves in a filmed game, to test and train the camera</div>
          </span>
          {chev}
        </a>
        <a class="row" href="#/benchmark">
          <span class="main">
            <div class="t">Engine speed test</div>
            <div class="s">How fast Stockfish runs on this phone</div>
          </span>
          {chev}
        </a>
        <a class="row" href="#/about">
          <span class="main">
            <div class="t">About and licences</div>
            <div class="s">Free software, no tracking</div>
          </span>
          {chev}
        </a>
      </div>
      <TabBar active="more" />
    </div>
  );
}
