import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { ChessBoard } from '../../board/ChessBoard';
import type { Arrow, BoardState } from '../../board/types';
import type { SavedGame } from '../../core/game/model';
import { formatScore } from '../../core/lichess/score';
import { findOpening, type OpeningInfo } from '../../core/openings';
import { analyseGame, isComplete, isUsable, type StoredAnalysis } from '../../core/review/analysis';
import { buildReport, type GameReport, type LineReview, type MoveReview } from '../../core/review/report';
import { StockfishEngine } from '../../engine/stockfish';
import { EvalGraph } from '../components/EvalGraph';
import { explainMove, type Names } from '../../core/explain/explain';
import { getStore } from '../store';
import { keepScreenAwake } from '../wakeLock';
import { MoveList } from './GamePage';

const MARK: Record<string, string> = { Inaccuracy: '?!', Mistake: '?', Blunder: '??' };
const ENGINE_ID = 'stockfish-19.0.2-lite-single';

export function ReviewPage(props: { id: string }) {
  const [game, setGame] = useState<SavedGame | null | undefined>(undefined);
  const [analysis, setAnalysis] = useState<StoredAnalysis | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const store = await getStore();
      const g = await store.get(props.id);
      setGame(g ?? null);
      if (g) {
        const stored = (await store.getAnalysis(g.id)) as StoredAnalysis | undefined;
        if (isUsable(stored, g.moves, ENGINE_ID)) setAnalysis(stored);
      }
      setLoaded(true);
    })();
  }, [props.id]);

  if (!loaded || game === undefined) return <section class="card">Loading…</section>;
  if (game === null) return <section class="card">This game could not be found. <a href="#/">Back to your games</a></section>;
  if (game.moves.length === 0) return <section class="card">This game has no moves to review. <a href={`#/game/${game.id}`}>Back</a></section>;

  if (!analysis || !isComplete(analysis)) {
    return <AnalysePanel game={game} existing={analysis} onDone={setAnalysis} />;
  }
  return <Report game={game} analysis={analysis} />;
}

function AnalysePanel(props: { game: SavedGame; existing?: StoredAnalysis; onDone: (a: StoredAnalysis) => void }) {
  const total = props.game.moves.length + 1;
  const already = props.existing?.positions.filter(Boolean).length ?? 0;
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(already);
  const [startedAt, setStartedAt] = useState(0);
  const [doneAtStart, setDoneAtStart] = useState(already);
  const [error, setError] = useState('');
  const stopRef = useRef(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => () => {
    stopRef.current = true;
  }, []);

  async function start() {
    setRunning(true);
    setError('');
    setStartedAt(Date.now());
    setDoneAtStart(done);
    stopRef.current = false;
    const release = await keepScreenAwake();
    let engine: StockfishEngine | null = null;
    try {
      engine = await StockfishEngine.create();
      const store = await getStore();
      const result = await analyseGame({
        engine,
        moves: props.game.moves,
        existing: props.existing,
        save: (a) => store.saveAnalysis(props.game.id, a),
        onProgress: (d) => setDone(d),
        shouldStop: () => stopRef.current,
      });
      if (isComplete(result)) props.onDone(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      engine?.dispose();
      release();
      setRunning(false);
    }
  }

  const elapsed = running ? (now - startedAt) / 1000 : 0;
  const perPosition = done > doneAtStart ? elapsed / (done - doneAtStart) : null;
  const remaining = perPosition ? Math.round(perPosition * (total - done)) : null;

  return (
    <section class="card">
      <h1>Review this game</h1>
      <p>
        Stockfish looks at every position of the game ({total} positions) as deeply as Lichess's own analysis does, and
        finds the best 3 moves in each. Keep the app open and the screen on. If you leave, the progress so far is saved
        and the review carries on from there next time.
      </p>
      {!running && (
        <button class="button primary" onClick={start}>
          {done > 0 ? 'Continue the review' : 'Start the review'}
        </button>
      )}
      {(running || done > 0) && (
        <div class="progress-box">
          <progress max={total} value={done} />
          <p>
            {done} of {total} positions
            {remaining !== null && running ? `, about ${remaining < 60 ? `${remaining} seconds` : `${Math.ceil(remaining / 60)} minutes`} left` : ''}
          </p>
        </div>
      )}
      {error && <p class="error">The review stopped: {error}. Tap the button to carry on.</p>}
      <p>
        <a href={`#/game/${props.game.id}`}>Back to the game</a>
      </p>
    </section>
  );
}

function pct(value: number | null | undefined) {
  return value === null || value === undefined ? '–' : `${Math.round(value)}%`;
}

function Report(props: { game: SavedGame; analysis: StoredAnalysis }) {
  const { game, analysis } = props;
  const report = useMemo<GameReport>(() => buildReport(analysis), [analysis]);
  const [opening, setOpening] = useState<OpeningInfo | null>(null);
  const firstMistake = report.moves.find((m) => m.judgement && (game.myColor === null || m.color === game.myColor));
  const [ply, setPly] = useState<number>(firstMistake?.ply ?? 1);
  const [showBest, setShowBest] = useState(false);
  const [altIndex, setAltIndex] = useState(0);
  const [orientation] = useState<'white' | 'black'>(game.myColor === 'black' ? 'black' : 'white');

  useEffect(() => {
    void findOpening(game.moves).then(setOpening);
  }, [game.moves]);

  const select = (p: number) => {
    setPly(Math.max(0, Math.min(report.moves.length, p)));
    setShowBest(false);
    setAltIndex(0);
  };

  const move: MoveReview | undefined = report.moves[ply - 1];
  const boardState = useMemo<BoardState>(() => {
    if (!move) return { fen: new Chess().fen(), orientation, movableColor: null, dests: new Map(), check: false };
    if (showBest && move.alternatives[altIndex]) {
      const alt = move.alternatives[altIndex];
      const arrows: Arrow[] = [
        { from: alt.uci.slice(0, 2), to: alt.uci.slice(2, 4), kind: altIndex === 0 ? 'best' : 'alt' },
        ...(move.playedWasBest && altIndex === 0 ? [] : [{ from: move.uci.slice(0, 2), to: move.uci.slice(2, 4), kind: 'played' as const }]),
      ];
      return { fen: move.fenBefore, orientation, movableColor: null, dests: new Map(), check: new Chess(move.fenBefore).inCheck(), arrows };
    }
    return {
      fen: move.fenAfter,
      orientation,
      movableColor: null,
      dests: new Map(),
      lastMove: [move.uci.slice(0, 2), move.uci.slice(2, 4)],
      check: new Chess(move.fenAfter).inCheck(),
    };
  }, [move, showBest, altIndex, orientation]);

  const marks: Record<number, string> = {};
  for (const m of report.moves) if (m.judgement) marks[m.ply] = MARK[m.judgement];

  const keyMoments = report.moves.filter(
    (m) => m.judgement === 'Mistake' || m.judgement === 'Blunder' || m.missedChance || report.turningPoints.includes(m.ply),
  );

  return (
    <>
      <section class="card">
        <h1>Game review</h1>
        <p class="muted">
          {game.white} vs {game.black} · {game.result}
          {game.termination ? ` · ${game.termination}` : ''}
        </p>
        {opening && (
          <p>
            <strong>Opening:</strong> {opening.name} ({opening.eco}). Known theory until move {Math.ceil(opening.plies / 2)}.
          </p>
        )}
        <table class="summary">
          <thead>
            <tr>
              <th />
              <th>{game.white}</th>
              <th>{game.black}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Accuracy</td>
              <td class="big">{pct(report.accuracy.white)}</td>
              <td class="big">{pct(report.accuracy.black)}</td>
            </tr>
            {(['opening', 'middlegame', 'endgame'] as const).map((phase) =>
              report.phaseAccuracy.white[phase] !== undefined || report.phaseAccuracy.black[phase] !== undefined ? (
                <tr key={phase}>
                  <td class="muted">{phase[0].toUpperCase() + phase.slice(1)}</td>
                  <td>{pct(report.phaseAccuracy.white[phase])}</td>
                  <td>{pct(report.phaseAccuracy.black[phase])}</td>
                </tr>
              ) : null,
            )}
            {(['Inaccuracy', 'Mistake', 'Blunder'] as const).map((j) => (
              <tr key={j}>
                <td>
                  <span class={`mark ${j}`}>{MARK[j]}</span> {j === 'Inaccuracy' ? 'Inaccuracies' : `${j}s`}
                </td>
                <td>{report.counts.white[j]}</td>
                <td>{report.counts.black[j]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="muted">Accuracy and marks use Lichess's exact formulas.</p>
      </section>

      <section class="card">
        <h2>How the game went</h2>
        <EvalGraph report={report} selected={ply} onSelect={select} />
        <p class="muted">White's winning chances. Dots mark mistakes; vertical lines mark turning points. Tap to jump.</p>
      </section>

      <ChessBoard state={boardState} />

      <div class="nav-row">
        <button class="button" disabled={ply <= 1} onClick={() => select(1)} aria-label="First move">|◀</button>
        <button class="button" disabled={ply <= 1} onClick={() => select(ply - 1)} aria-label="Previous move">◀</button>
        <button class="button" disabled={ply >= report.moves.length} onClick={() => select(ply + 1)} aria-label="Next move">▶</button>
        <button class="button" disabled={ply >= report.moves.length} onClick={() => select(report.moves.length)} aria-label="Last move">▶|</button>
      </div>

      {move && <MovePanel move={move} names={namesFor(game, move)} showBest={showBest} altIndex={altIndex} onShow={(i) => { setShowBest(true); setAltIndex(i); }} onHide={() => setShowBest(false)} />}

      {keyMoments.length > 0 && (
        <section class="card">
          <h2>Key moments</h2>
          <ul class="moments">
            {keyMoments.map((m) => (
              <li key={m.ply}>
                <button class="link" onClick={() => select(m.ply)}>
                  {m.moveNumber}
                  {m.color === 'white' ? '.' : '...'} {m.san}
                  {m.judgement ? MARK[m.judgement] : ''}
                </button>{' '}
                <span class="muted">
                  {[
                    m.judgement ? m.judgement.toLowerCase() : null,
                    m.missedChance ? 'missed chance' : null,
                    report.turningPoints.includes(m.ply) ? 'turning point' : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="card">
        <MoveList moves={game.moves} current={ply} onSelect={select} marks={marks} />
      </section>
      <p>
        <a href={`#/game/${game.id}`}>Back to the game</a>
      </p>
    </>
  );
}

function namesFor(game: SavedGame, move: MoveReview): Names {
  if (game.myColor === move.color) return { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };
  if (game.myColor) return { mover: 'Your opponent', moverPossessive: "your opponent's", opponent: 'you' };
  const mover = move.color === 'white' ? 'White' : 'Black';
  return { mover, moverPossessive: `${mover}'s`, opponent: move.color === 'white' ? 'Black' : 'White' };
}

function scoreText(line: LineReview) {
  return formatScore(line.score);
}

function MovePanel(props: { move: MoveReview; names: Names; showBest: boolean; altIndex: number; onShow: (i: number) => void; onHide: () => void }) {
  const m = props.move;
  const label = `${m.moveNumber}${m.color === 'white' ? '.' : '...'} ${m.san}${m.judgement ? MARK[m.judgement] : ''}`;
  const drop = m.winBefore - m.winAfter;
  const card = explainMove(m, props.names);
  return (
    <section class="card move-panel">
      <h2>
        {label} {m.judgement && <span class={`mark ${m.judgement}`}>{m.judgement}</span>}
        {m.missedChance && <span class="mark missed">Missed chance</span>}
      </h2>
      <p>
        Evaluation {formatScore(m.scoreBefore)} → {formatScore(m.scoreAfter)}.{' '}
        {m.playedWasBest
          ? 'This was the engine’s top choice.'
          : drop >= 1
            ? `${m.color === 'white' ? 'White' : 'Black'}’s winning chances went from ${Math.round(m.winBefore)}% to ${Math.round(m.winAfter)}%.`
            : 'About as good as the engine’s choice.'}
      </p>
      {!m.playedWasBest && m.best && (
        <p>
          <strong>Best was {m.best.san}</strong> ({scoreText(m.best)}): {m.best.line.slice(0, 6).join(' ')}
        </p>
      )}
      {m.replyLine.length > 0 && !m.playedWasBest && (
        <p class="muted">After {m.san}, the engine expects: {m.replyLine.slice(0, 6).join(' ')}</p>
      )}
      {(card.whyBad || card.threat || card.missed || card.whyBetter) && (
        <div class="explain">
          {card.whyBad && (
            <p>
              <strong>Why it was a problem.</strong> {card.whyBad}
            </p>
          )}
          {card.threat && (
            <p>
              <strong>The threat.</strong> {card.threat}
            </p>
          )}
          {card.missed && (
            <p>
              <strong>What was missed.</strong> {card.missed}
            </p>
          )}
          {card.whyBetter && (
            <p>
              <strong>Why that is better.</strong> {card.whyBetter}
            </p>
          )}
          {card.principle && (
            <div class="principle">
              <strong>Lesson: {card.principle.title}</strong>
              <p>{card.principle.text}</p>
            </div>
          )}
        </div>
      )}
      <h3>Top engine moves here</h3>
      <ol class="alternatives">
        {m.alternatives.map((alt, i) => (
          <li key={alt.uci}>
            <button class={`link ${props.showBest && props.altIndex === i ? 'active' : ''}`} onClick={() => props.onShow(i)}>
              {alt.san}
            </button>{' '}
            <span class="muted">
              {scoreText(alt)} · {alt.line.slice(1, 5).join(' ')}
            </span>
          </li>
        ))}
      </ol>
      {props.showBest ? (
        <button class="button" onClick={props.onHide}>
          Show the position after {m.san}
        </button>
      ) : (
        <button class="button" onClick={() => props.onShow(0)}>
          Show the best move on the board
        </button>
      )}
    </section>
  );
}
