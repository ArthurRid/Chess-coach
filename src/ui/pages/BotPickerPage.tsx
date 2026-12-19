import { TimePicker } from '../components/Clock';
import { playStart, prepareSounds } from '../boardSounds';
import { useState } from 'preact/hooks';
import { createGame, type PlayerColor } from '../../core/game/model';
import { BOTS } from '../../bots/profiles';
import { botDisplayName, LEVELS } from '../../bots/player';
import { botPortrait } from '../../bots/portraits';
import type { BotProfile } from '../../bots/types';
import { Icon } from '../components/Icon';
import { NavBar } from '../components/NavBar';
import { getStore, myName } from '../store';

type ColorChoice = PlayerColor | 'random';

/** The bot's portrait; the SVG is drawn by this app's own code (portraits.ts), never from outside input. */
function Portrait(props: { id: string; class?: string }) {
  return <div class={`bot-portrait ${props.class ?? ''}`} dangerouslySetInnerHTML={{ __html: botPortrait(props.id) }} />;
}

const ratingLabel = (b: BotProfile) => (b.kind === 'engine' ? 'full engine' : `about ${b.rating}`);

/** Gallery of bots by level (design A1): the chosen bot large at the top with its hello, a grid below. */
export function BotPickerPage() {
  const [chosen, setChosen] = useState<BotProfile>(BOTS.find((b) => b.id === 'benny') ?? BOTS[0]);
  const [color, setColor] = useState<ColorChoice>('random');
  const [control, choose] = useState({base:0, increment:0});
  const [busy, setBusy] = useState(false);

  async function play() {
    if (busy) return;
    prepareSounds();
    setBusy(true);
    const mine: PlayerColor = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
    const me = myName() || 'Me';
    const name = botDisplayName(chosen);
    const game = createGame({
      control: control,
      white: mine === 'white' ? me : name,
      black: mine === 'black' ? me : name,
      myColor: mine,
      bot: { id: chosen.id, name, rating: chosen.rating },
    });
    const saved = await (await getStore()).save(game);
    playStart();
    window.location.hash = `#/game/${saved.id}`;
  }

  return (
    <div class="screen bot-picker">
      <NavBar
        left={
          <a class="icon-btn brass" href="#/new">
            <Icon name="back" size={22} stroke={2.2} />
            Back
          </a>
        }
        title="Play a bot"
      />
      <div class="bot-hero">
        <Portrait id={chosen.id} class="large" />
        <div class="bubble">{chosen.hello}</div>
      </div>
      <div class="bot-title" aria-live="polite" aria-atomic="true">
        <span class="name">{botDisplayName(chosen)}</span>
        <span class="rating">{ratingLabel(chosen)}</span>
        <span class="bot-chip">{chosen.style}</span>
      </div>
      <div class="bot-levels" role="region" aria-label="Bots by level" tabIndex={0}>
        {LEVELS.map((level) => {
          const bots = BOTS.filter((b) => b.rating >= level.min && b.rating <= level.max).sort((a, b) => a.rating - b.rating);
          if (bots.length === 0) return null;
          return (
            <section key={level.name}>
              <h2 class="level">
                {level.name}
                <span>{level.range}</span>
              </h2>
              <div class="bot-grid">
                {bots.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    class={`bot-tile${b.id === chosen.id ? ' on' : ''}`}
                    aria-pressed={b.id === chosen.id}
                    aria-label={`${botDisplayName(b)}, ${ratingLabel(b)}`}
                    onClick={() => setChosen(b)}
                  >
                    <span class="pwrap">
                      <Portrait id={b.id} />
                      <span class="elo">{b.kind === 'engine' ? '3000+' : b.rating}</span>
                    </span>
                    <span class="nm">{botDisplayName(b)}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
        <p class="muted small pad">
          Ratings are on the Lichess scale, measured from how many mistakes each bot makes compared with real players. Chess.com
          ratings for the same play are usually lower.
        </p>
      </div>
      <div class="bot-bottom">
        <div class="row">
          <span class="where">On screen</span>
          <div class="segmented colours" role="radiogroup" aria-label="Your colour">
            {(
              [
                ['white', 'White'],
                ['random', 'Random'],
                ['black', 'Black'],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={color === value} class={color === value ? 'on' : ''} onClick={() => setColor(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <TimePicker value={control} choose={choose}/>
        <button class="btn primary large play-action" disabled={busy} onClick={play}>
          Play {botDisplayName(chosen)}
        </button>
      </div>
    </div>
  );
}
