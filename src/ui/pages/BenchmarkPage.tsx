import { useEffect, useRef, useState } from 'preact/hooks';
import { StockfishEngine } from '../../engine/stockfish';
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
import { keepScreenAwake } from '../wakeLock';
import { SubPage } from '../components/SubPage';

type Status = 'idle' | 'running' | 'done' | 'error';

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

  useEffect(() => () => engineRef.current?.dispose(), []);

  async function getEngine(): Promise<Engine> {
    if (engineRef.current) return engineRef.current;
    const started = performance.now();
    const engine = await StockfishEngine.create();
    setLoadMs(Math.round(performance.now() - started));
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

  function reportText(): string {
    const lines = [
      'Chess Coach speed test',
      `Device: ${navigator.userAgent}`,
      `Engine: Stockfish 19 lite (single-threaded)`,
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

  const oneLine = searches.find((s) => s.name === 'Middlegame' && s.limits.nodes && s.limits.multiPv === 1);
  const threeLines = searches.find((s) => s.limits.multiPv === 3);
  const multiPvFactor = oneLine && threeLines ? threeLines.timeMs / oneLine.timeMs : null;

  return (
    <SubPage title="Engine speed test">
      <p>
        This measures how fast Stockfish runs on your phone, so the review settings are based on real numbers. Keep the
        app open and the screen on while it runs. The quick test takes under a minute.
      </p>
      <p class="muted">
        "1 million positions" is the amount of searching Lichess's own server analysis does for every move.
      </p>

      <button class="button primary" disabled={status === 'running' || gameStatus === 'running'} onClick={runQuick}>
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
              {multiPvFactor && (
                <>
                  {' '}
                  With the top 3 moves for every position, expect about {seconds(game.totalMs * multiPvFactor)}.
                </>
              )}
            </p>
          )}

          <h2>Send me the results</h2>
          <button class="button primary" onClick={share}>
            Share results
          </button>
          {copied && <p class="muted">Copied. Paste it into our chat.</p>}
        </>
      )}
    </SubPage>
  );
}
