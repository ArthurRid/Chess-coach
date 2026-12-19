import { TimePicker } from '../components/Clock';
import { endpoint } from '../../online/useRoom';
import { playStart, prepareSounds } from '../boardSounds';
import { useRef, useState } from 'preact/hooks';
import { createGame, type PlayerColor } from '../../core/game/model';
import { Icon } from '../components/Icon';
import { TabBar } from '../components/TabBar';
import { NavBar } from '../components/NavBar';
import { getStore, myName, setMyName } from '../store';

const MODES = [
  { icon: 'board', title: 'Play on screen', hint: 'Tap the moves for both players.' },
  { icon: 'camera', title: 'Record with camera', hint: 'Capture moves on a physical board.' },
  { icon: 'bot', title: 'Play a bot', hint: 'Choose an opponent and your colour.' },
  { icon: 'friends', title: 'Play a friend', hint: 'Share a private link to play online.' },
] as const;

const SIDES: Array<[PlayerColor | null, string]> = [
  ['white', 'White'],
  ['black', 'Black'],
  [null, 'Not playing'],
];

export function NewGamePage() {
  const [me, setMe] = useState(myName());
  const [opponent, setOpponent] = useState('');
  const [color, setColor] = useState<PlayerColor | null>('white');
  const [control, choose] = useState({base:0, increment:0});
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<(typeof MODES)[number]>(MODES[0]);
  const [expanded, setExpanded] = useState(false);

  const picker = useRef<HTMLButtonElement>(null);

  function closePicker() {
    setExpanded(false);
    picker.current?.focus();
  }

  async function start(e: Event) {
    e.preventDefault();
    if (busy) return;
    if (mode.icon === 'bot') {
      window.location.hash = '#/bots';
      return;
    }
    if (mode.icon === 'board') prepareSounds();
    setBusy(true);
    const myLabel = me.trim() || 'Me';
    setMyName(myLabel);
    const other = opponent.trim() || 'Opponent';
    const game = createGame({
      control: mode.icon === 'board' ? control : undefined,
      white: color === 'black' ? other : color === 'white' ? myLabel : 'White',
      black: color === 'black' ? myLabel : color === 'white' ? other : 'Black',
      myColor: color,
    });
    const saved = await (await getStore()).save(game);
    if (mode.icon === 'board') playStart();
    window.location.hash = mode.icon === 'camera' ? `#/record/${saved.id}` : `#/game/${saved.id}`;
  }

  return (
    <div class="screen with-tabs play-page">
      <NavBar
        left={<a class="icon-btn brass" href="#/" aria-label="Back"><Icon name="back" /></a>}
        title="Play"
      />
      <div class="play-crest" aria-hidden="true">
        <svg viewBox="0 0 120 90" width="120" height="90">
          <path fill="#60492e" d="M4 62l56-22 56 22v5L60 89 4 67Z" />
          <path fill="#a8804b" d="M4 62l56-22 56 22-56 22Z" />
          <path fill="#dfbc81" d="M4 62l28-11 28 11-28 11Zm56 0 28-11 28 11-28 11Z" />
          <ellipse cx="62" cy="64" rx="24" ry="7" fill="#382616" opacity=".6" />
          <g fill="currentColor" stroke="#382616" stroke-width="2" stroke-linejoin="round">
            <path d="M52 32q0 14-10 21l-3 8q21 8 42 0l-3-8q-10-7-10-21Z" />
            <circle cx="60" cy="21" r="14" />
            <rect x="45" y="32" width="30" height="7" rx="3.5" />
            <path d="M42 53q18 5 36 0" />
          </g>
          <path d="M74 59H46" stroke="#c6a56c" stroke-width="2" stroke-linecap="round" />
        </svg>
      </div>
      <form class="pad play-menu" onSubmit={start}>
        <div class="mode-picker" onKeyDown={(e) => {
          if (e.key === 'Escape') closePicker();
        }}>
          <button type="button" ref={picker} class="btn large play-row" aria-expanded={expanded}
            aria-controls="play-modes" onClick={() => setExpanded(!expanded)}>
            <Icon name={mode.icon} /> {expanded ? 'Choose a mode' : mode.title}
            <Icon name="chevron" size={20} />
          </button>
          <div id="play-modes" hidden={!expanded}>
            {MODES.filter((item) => item.icon !== 'friends' || endpoint).map((item) => (
              <button key={item.icon} type="button" aria-pressed={mode === item}
                onClick={() => {
                  if (item.icon === 'friends') { window.location.hash = '#/friend'; return; }
                  setMode(item);
                  closePicker();
                }}>
                <Icon name={item.icon} />
                <span>{item.title}<small>{item.hint}</small></span>
                {mode === item && <Icon name="check" size={20} />}
              </button>
            ))}
          </div>
        </div>
        {mode.icon === 'board' && <TimePicker value={control} choose={choose}/>}
        <button type="submit" class="btn primary large play-action" disabled={busy}>
          {mode.icon === 'bot' ? 'Choose a bot' : mode.icon === 'camera' ? 'Start recording' : 'Start game'}
        </button>
        <a class="btn large play-row" href="#/bots"><Icon name="bot" /> Play a bot</a>
        {mode.icon !== 'bot' && (
          <details>
            <summary class="btn large play-row"><Icon name="settings" /> Game settings <Icon name="chevron" size={20} /></summary>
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
          </details>
        )}
        {!expanded && <p class="muted">{mode.icon === 'camera' ? 'Place your phone above or beside the board before recording.' : mode.hint}</p>}
      </form>
      <TabBar active="home" />
    </div>
  );
}
