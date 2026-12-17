import { useState } from 'preact/hooks';
import { createGame, type PlayerColor } from '../../core/game/model';
import { Icon } from '../components/Icon';
import { NavBar } from '../components/NavBar';
import { getStore, myName, setMyName } from '../store';

const SIDES: Array<[PlayerColor | null, string]> = [
  ['white', 'White'],
  ['black', 'Black'],
  [null, 'Not playing'],
];

export function NewGamePage() {
  const [me, setMe] = useState(myName());
  const [opponent, setOpponent] = useState('');
  const [color, setColor] = useState<PlayerColor | null>('white');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);

  async function start(e: Event) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const myLabel = me.trim() || 'Me';
    setMyName(myLabel);
    const other = opponent.trim() || 'Opponent';
    const game = createGame({
      white: color === 'black' ? other : color === 'white' ? myLabel : 'White',
      black: color === 'black' ? myLabel : color === 'white' ? other : 'Black',
      myColor: color,
    });
    const saved = await (await getStore()).save(game);
    window.location.hash = camera ? `#/record/${saved.id}` : `#/game/${saved.id}`;
  }

  return (
    <form class="screen with-cta" onSubmit={start}>
      <NavBar
        left={
          <a class="icon-btn" href="#/" aria-label="Cancel">
            <Icon name="close" size={22} />
          </a>
        }
        title="New game"
      />
      <div class="pad">
        <a class="play-bot-row" href="#/bots">
          <span>
            <strong>Play a bot</strong>
            <span class="muted small">On screen, from beginner to full engine</span>
          </span>
          <Icon name="chevron" size={20} />
        </a>
        <div class="field">
          <label for="me">Your name</label>
          <input id="me" value={me} onInput={(e) => setMe((e.target as HTMLInputElement).value)} autocomplete="off" />
        </div>
        <div class="field">
          <label for="opp">Opponent</label>
          <input id="opp" value={opponent} placeholder="Opponent" onInput={(e) => setOpponent((e.target as HTMLInputElement).value)} autocomplete="off" />
        </div>
        <div class="field" style={{ borderBottom: 0 }}>
          <label>You play</label>
          <div class="segmented" role="radiogroup" style={{ marginTop: '4px' }}>
            {SIDES.map(([value, label]) => (
              <button key={label} type="button" role="radio" aria-checked={color === value} class={color === value ? 'on' : ''} onClick={() => setColor(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div class="field" style={{ borderBottom: 0 }}>
          <label>Record moves by</label>
          <div class="segmented" role="radiogroup" style={{ marginTop: '4px' }}>
            {([[false, 'Tapping'], [true, 'Camera']] as const).map(([value, label]) => (
              <button key={label} type="button" role="radio" aria-checked={camera === value} class={camera === value ? 'on' : ''} onClick={() => setCamera(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <p class="muted" style={{ marginTop: '8px' }}>
          {camera
            ? 'The phone stands next to or above the board and records the moves by itself. Start from the starting position. The game is saved after every move.'
            : 'Enter each move by tapping the piece and then its square. You can undo, and the game is saved after every move.'}
        </p>
      </div>
      <div class="sticky-cta no-tabs">
        <button class="btn primary large" type="submit" disabled={busy}>
          Start recording
        </button>
      </div>
    </form>
  );
}
