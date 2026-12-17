import { useEffect, useRef, useState } from 'preact/hooks';
import { activeFlavor, createEngine, ENGINES, fullEngineFailure, preferredFlavor, setPreferredFlavor, type EngineFlavor } from '../../engine';
import type { Engine } from '../../engine/types';
import {
  LICHESS_NODES,
  POSITIONS,
  describeLimits,
  measureGame,
  measureSearch,
  type GameMeasurement,
  type SearchMeasurement,
} from '../../benchmark/benchmark';
import { BOT_TEST_PLIES, botTestCrashedLastTime, measureBotSpeed, type BotSpeed } from '../../benchmark/botSpeed';
import { loadHumanModel } from '../../bots/maia/model';
import { keepScreenAwake } from '../wakeLock';
import { analyseDuringGame, setAnalyseDuringGame } from '../store';
import { SubPage } from '../components/SubPage';

type Status = 'idle' | 'running' | 'done' | 'error';

const BOT_PLIES_TEXT = `${BOT_TEST_PLIES / 2} moves each`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const knps = (nps: number) => `${Math.round(nps / 1000).toLocaleString('en-GB')}k`;

export function BenchmarkPage() {
  const [status, setStatus] = useState<Status>('idle');
  const [step, setStep] = useState('');
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [searches, setSearches] = useState<SearchMeasurement[]>([]);
  const [game, setGame] = useState<GameMeasurement | null>(null);
  const [gameStatus, setGameStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const engineRef = useRef<Engine | null>(null);
  const [flavor, setFlavor] = useState<EngineFlavor>(preferredFlavor());
  const [failure, setFailure] = useState<string | null>(() => {
    activeFlavor(); // notices a full engine that crashed the page last time
    return fullEngineFailure();
  });
  const [engineName, setEngineName] = useState('');
  const [duringGame, setDuringGame] = useState(analyseDuringGame());
  const [botStatus, setBotStatus] = useState<Status>('idle');
  const [bots, setBots] = useState<BotSpeed | null>(null);
  const [botCrashed] = useState(botTestCrashedLastTime);

  function choose(f: EngineFlavor) {
    setPreferredFlavor(f);
    setFlavor(f);
    setFailure(null);
    engineRef.current?.dispose();
    engineRef.current = null;
    setLoadMs(null);
  }

  useEffect(() => () => engineRef.current?.dispose(), []);

  async function getEngine(): Promise<Engine> {
    if (engineRef.current) return engineRef.current;
    const started = performance.now();
    const engine = await createEngine({
      onDownload: (loaded, total) =>
        setStep(`Downloading the full engine: ${Math.round(loaded / 1e6)} of ${total ? Math.round(total / 1e6) : ENGINES.full.sizeMb} MB…`),
    });
    setLoadMs(Math.round(performance.now() - started));
    setEngineName(engine.info.name);
    setFailure(fullEngineFailure());
    engineRef.current = engine;
    return engine;
  }

  async function runQuick() {
    setStatus('running');
    setSearches([]);
    setError('');
    const release = await keepScreenAwake();
    try {
      setStep('Loading the engine…');
      const engine = await getEngine();
      const results: SearchMeasurement[] = [];
      const add = (m: SearchMeasurement) => {
        results.push(m);
        setSearches([...results]);
      };
      for (const p of POSITIONS) {
        setStep(`${p.name}: searching 1 million positions…`);
        add(await measureSearch(engine, p.name, p.fen, { nodes: LICHESS_NODES, multiPv: 1 }));
      }
      setStep('Middlegame: top 3 moves…');
      add(await measureSearch(engine, 'Middlegame', POSITIONS[1].fen, { nodes: LICHESS_NODES, multiPv: 3 }));
      setStep('Middlegame: 5 seconds…');
      add(await measureSearch(engine, 'Middlegame', POSITIONS[1].fen, { movetimeMs: 5000, multiPv: 1 }));
      setStatus('done');
      setStep('');
    } catch (e) {
      setError(String(e));
      setStatus('error');
    } finally {
      release();
    }
  }

  async function runGame() {
    setGameStatus('running');
    const release = await keepScreenAwake();
    try {
      const engine = await getEngine();
      const result = await measureGame(engine, { nodes: LICHESS_NODES, multiPv: 1 }, (done, total) =>
        setStep(`Full game: position ${done} of ${total}…`),
      );
      setGame(result);
      setGameStatus('done');
      setStep('');
    } catch (e) {
      setError(String(e));
      setGameStatus('error');
    } finally {
      release();
    }
  }

  async function runBots() {
    setBotStatus('running');
    setError('');
    const release = await keepScreenAwake();
    try {
      setStep('Loading the engine…');
      const engine = await getEngine();
      setBots(await measureBotSpeed(loadHumanModel, engine, setStep));
      setBotStatus('done');
      setStep('');
    } catch (e) {
      setError(String(e));
      setBotStatus('error');
    } finally {
      release();
    }
  }

  function reportText(): string {
    const lines = [
      'Chess Coach speed test',
      `Device: ${navigator.userAgent}`,
      `Engine: ${engineName || ENGINES[activeFlavor()].name} (single-threaded)`,
      `Engine load: ${loadMs ?? '?'} ms`,
      ...searches.map(
        (s) => `${s.name} [${describeLimits(s.limits)}]: ${seconds(s.timeMs)}, depth ${s.depth}, ${knps(s.nps)} positions/s`,
      ),
    ];
    if (game) {
      lines.push(
        `Full game (${game.positions} positions, 1M nodes, 1 line): total ${seconds(game.totalMs)}, average ${seconds(game.averageMs)}, slowest ${seconds(game.slowestMs)}`,
      );
    }
    if (bots) {
      lines.push(
        `Bots (Maia-3 5M + ${engineName}): Maia load ${seconds(bots.modelLoadMs)}, Maia ${bots.maiaAverageMs} ms per move (slowest ${bots.maiaSlowestMs}), ` +
          `whole bot move ${bots.moveAverageMs} ms (slowest ${bots.moveSlowestMs}), ${bots.moves} half-moves, ${bots.bookMoves} from the book`,
        `Bot game: ${bots.pgnMoves}`,
      );
    }
    if (botCrashed) lines.push('Bots: the page closed during the previous bot test');
    return lines.join('\n');
  }

  async function share() {
    const text = reportText();
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Chess Coach speed test', text });
        return;
      }
    } catch {
      // The person closed the share sheet; fall back to copying.
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
  }


  return (
    <SubPage title="Engine speed test">
      <p>
        This measures how fast Stockfish runs on your phone, so the review settings are based on real numbers. Keep the
        app open and the screen on while it runs. The quick test takes under a minute.
      </p>
      <p class="muted">
        "1 million positions" is the amount of searching Lichess's own server analysis does for every move. The app uses the
        same amount.
      </p>

      <h2>Engine</h2>
      <p class="muted">
        Full Stockfish 19 is the strongest: in tests it agreed with Lichess's marks more often (93 in 100 moves, against 91 for the
        lighter one), but it takes about twice as long and needs a one-time {ENGINES.full.sizeMb} MB download. If it doesn't fit in the
        phone's memory, the app switches to the lighter one by itself.
      </p>
      <div class="segmented" role="radiogroup" aria-label="Engine">
        {(['full', 'lite'] as const).map((f) => (
          <button key={f} role="radio" aria-checked={flavor === f} class={flavor === f ? 'on' : ''} onClick={() => choose(f)}>
            {f === 'full' ? 'Full (best)' : 'Lighter (faster)'}
          </button>
        ))}
      </div>
      {flavor === 'full' && failure && (
        <p class="notice warn">
          The full engine couldn't run on this phone, so the lighter one is used. Reason: {failure} Tap "Full (best)" to try again.
        </p>
      )}
      {engineName && <p class="muted small">In use: {engineName}</p>}

      <h2>Analyse during the game</h2>
      <p class="muted">
        While you record a game, the app quietly analyses each position, so the review is ready a few seconds after the last move.
        Nothing is shown during the game. It uses some battery; switch it off if you prefer to analyse afterwards.
      </p>
      <div class="segmented" role="radiogroup" aria-label="Analyse during the game">
        {([true, false] as const).map((on) => (
          <button
            key={String(on)}
            type="button"
            role="radio"
            aria-checked={duringGame === on}
            class={duringGame === on ? 'on' : ''}
            onClick={() => {
              setAnalyseDuringGame(on);
              setDuringGame(on);
            }}
          >
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </div>

      <button class="button primary" disabled={status === 'running' || gameStatus === 'running' || botStatus === 'running'} onClick={runQuick}>
        {status === 'done' ? 'Run the quick test again' : 'Start the quick test'}
      </button>

      {step && <p class="progress">{step}</p>}
      {error && <p class="error">Something went wrong: {error}</p>}

      {(searches.length > 0 || loadMs !== null) && (
        <table class="results">
          <thead>
            <tr>
              <th>Test</th>
              <th>Time</th>
              <th>Depth</th>
              <th>Speed</th>
            </tr>
          </thead>
          <tbody>
            {loadMs !== null && (
              <tr>
                <td>Load the engine</td>
                <td>{seconds(loadMs)}</td>
                <td />
                <td />
              </tr>
            )}
            {searches.map((s, i) => (
              <tr key={i}>
                <td>
                  {s.name}
                  <br />
                  <span class="muted">{describeLimits(s.limits)}</span>
                </td>
                <td>{seconds(s.timeMs)}</td>
                <td>{s.depth}</td>
                <td>{knps(s.nps)}/s</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Bot speed</h2>
      <p class="muted">
        Loads the human-like bot brain (Maia-3, about 21 MB the first time) next to Stockfish and lets two bots play {BOT_PLIES_TEXT}.
        It checks that your phone can hold both and how fast a bot chooses its move.
      </p>
      {botCrashed && (
        <p class="notice warn">The page closed during the last bot test, probably because the phone ran out of memory. Please send me the results anyway.</p>
      )}
      <button class="button" disabled={status === 'running' || gameStatus === 'running' || botStatus === 'running'} onClick={runBots}>
        {botStatus === 'done' ? 'Run the bot speed test again' : 'Run the bot speed test'}
      </button>
      {bots && (
        <table class="results">
          <tbody>
            <tr>
              <td>Load Maia-3</td>
              <td>{seconds(bots.modelLoadMs)}</td>
            </tr>
            <tr>
              <td>Maia-3 per move</td>
              <td>
                {bots.maiaAverageMs} ms <span class="muted">(slowest {bots.maiaSlowestMs})</span>
              </td>
            </tr>
            <tr>
              <td>Whole bot move, with the safety check</td>
              <td>
                {bots.moveAverageMs} ms <span class="muted">(slowest {bots.moveSlowestMs})</span>
              </td>
            </tr>
            <tr>
              <td>Bot game</td>
              <td>
                {Math.ceil(bots.moves / 2)} moves each, {bots.bookMoves} from the opening book
              </td>
            </tr>
          </tbody>
        </table>
      )}
      {bots && <p class="muted small">{bots.pgnMoves}</p>}

      {(status === 'done' || botStatus === 'done') && (
        <>
          <h2>Send me the results</h2>
          <button class="button primary" onClick={share}>
            Share results
          </button>
          {copied && <p class="muted">Copied. Paste it into our chat.</p>}
        </>
      )}

      {status === 'done' && (
        <>
          <h2>Full game test (optional)</h2>
          <p>
            Reviews a real 26-move game position by position, the way the app will. This takes a few minutes; keep the
            screen on.
          </p>
          <button class="button" disabled={gameStatus === 'running'} onClick={runGame}>
            {gameStatus === 'done' ? 'Run the full game test again' : 'Run the full game test'}
          </button>
          {game && (
            <p>
              {game.positions} positions in <strong>{seconds(game.totalMs)}</strong> (about {seconds(game.averageMs)} each,
              slowest {seconds(game.slowestMs)}).
              {' '}
              A review does this for every position, then looks again with the top 3 moves at the moves it marks (usually
              about 1 in 5), so expect about {seconds(game.totalMs * 1.2)}.
            </p>
          )}

        </>
      )}
    </SubPage>
  );
}
