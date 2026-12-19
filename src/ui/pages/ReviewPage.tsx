import { playMove } from '../boardSounds';
import { readReview } from '../../storage/types';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { ChessBoard } from '../../board/ChessBoard';
import { legalDests } from '../../board/legal';
import type { Arrow, BoardState } from '../../board/types';
import { toPgn, type SavedGame } from '../../core/game/model';
import { formatScore, type Color, type Score } from '../../core/lichess/score';
import { winPercentFromScore } from '../../core/lichess/winPercent';
import { findOpening, type OpeningInfo } from '../../core/openings';
import { analyseGame, isComplete, type StoredAnalysis } from '../../core/review/analysis';
import { buildReport, type GameReport, type MoveReview } from '../../core/review/report';
import { explainMove, forkThreatAfter, type Names } from '../../core/explain/explain';
import { bestCard, classOf, coachCard, CLASS_WORD, splitMoves, type CardLine, type CoachCard, type MoveClass } from '../../core/explain/coach';
import { passTurn, threatsAgainstSideToMove } from '../../core/explain/facts';
import { activeFlavor, createEngine, ENGINES } from '../../engine';
import type { Engine } from '../../engine/types';
import { classifyTry, judgeTry, type TryVerdict } from '../../core/review/retry';
import { PromotionSheet } from '../components/PromotionSheet';
import { EvalGraph } from '../components/EvalGraph';
import { Icon } from '../components/Icon';
import { Mark, type MarkKind } from '../components/Mark';
import { NavBar } from '../components/NavBar';
import { safeFilename, shareOrDownload } from '../files';
import { getStore } from '../store';
import { nearestToCentre, useSwipe } from '../components/swipe';
import { savedReview, OUTCOME_WORD, opponentOf, outcomeOf, versus } from '../summaries';
import { keepScreenAwake } from '../wakeLock';

export function ReviewPage(props: { id: string; startPly?: number }) {
  const [game, setGame] = useState<SavedGame | null | undefined>(undefined);
  const [analysis, setAnalysis] = useState<StoredAnalysis | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const store = await getStore();
      const g = await store.get(props.id);
      setGame(g ?? null);
      if (g) {
        const stored = await readReview(store, g.id);
        // Kept even if the moves changed: the analysis reuses every position before the change.
        if (stored) setAnalysis(stored);
      }
      setLoaded(true);
    })();
  }, [props.id]);

  if (!loaded || game === undefined) return <div class="screen" />;
  if (game === null || game.moves.length === 0)
    return (
      <div class="screen">
        <div class="empty-state">
          <h3>{game === null ? 'Game not found' : 'No moves to review'}</h3>
          <a href={game ? `#/game/${game.id}` : '#/games'}>Back</a>
        </div>
      </div>
    );

  if (!analysis || !savedReview(analysis, game.moves) || !isComplete(analysis)) return <AnalysePanel game={game} existing={analysis} onDone={setAnalysis} />;
  return <Report game={game} analysis={analysis} startPly={props.startPly} />;
}

function leave(fallback: string) {
  if (window.history.length > 1) window.history.back();
  else window.location.hash = fallback;
}

function AnalysePanel(props: { game: SavedGame; existing?: StoredAnalysis; onDone: (a: StoredAnalysis) => void }) {
  const [total, setTotal] = useState(props.game.moves.length + 1);
  const already = props.existing?.positions.filter(Boolean).length ?? 0;
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(already);
  const [startedAt, setStartedAt] = useState(0);
  const [doneAtStart, setDoneAtStart] = useState(already);
  const [error, setError] = useState('');
  const [download, setDownload] = useState<{ loaded: number; total: number } | null>(null);
  const [engineName, setEngineName] = useState('');
  const stopRef = useRef(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(
    () => () => {
      stopRef.current = true;
    },
    [],
  );

  async function start() {
    setRunning(true);
    setError('');
    setStartedAt(Date.now());
    setDoneAtStart(done);
    stopRef.current = false;
    const release = await keepScreenAwake();
    let engine: Engine | null = null;
    try {
      engine = await createEngine({ onDownload: (loaded, total) => setDownload({ loaded, total }) });
      setDownload(null);
      setEngineName(engine.info.name);
      // Restart the clock so the time estimate doesn't include the download.
      setStartedAt(Date.now());
      const store = await getStore();
      const result = await analyseGame({
        engine,
        moves: props.game.moves,
        existing: props.existing,
        save: (a) => store.saveAnalysis(props.game.id, a),
        onProgress: (d, t) => {
          setDone(d);
          setTotal(t);
        },
        shouldStop: () => stopRef.current,
      });
      if (isComplete(result)) props.onDone(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setDownload(null);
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
    <div class="screen with-cta">
      <NavBar
        left={
          <a class="icon-btn" href={`#/game/${props.game.id}`} aria-label="Back to the game">
            <Icon name="close" size={22} />
          </a>
        }
        title="Review"
        subtitle={versus(props.game)}
      />
      <div class="pad">
        <h1 class="large-title" style={{ fontSize: '30px' }}>
          Analyse this game
        </h1>
        <p class="body-text" style={{ marginTop: '12px' }}>
          {activeFlavor() === 'full' ? 'Stockfish 19, the full version,' : 'Stockfish 19 (the lighter version)'} looks at every position of the game with the same search size Lichess uses (1 million positions per move), then
          looks again at the moves it marks to find the best 3 alternatives. It all runs on this phone.
        </p>
        <p class="body-text muted">
          Keep the app open and the screen on. If you leave, the progress so far is saved and the review carries on from there next time.
        </p>
        {download && (
          <>
            <div class="progressbar">
              <div style={{ width: `${download.total ? (download.loaded / download.total) * 100 : 0}%` }} />
            </div>
            <p class="muted">
              Downloading the engine: {Math.round(download.loaded / 1e6)} of {download.total ? Math.round(download.total / 1e6) : ENGINES.full.sizeMb} MB. This
              happens only once; it is kept on the phone after that.
            </p>
          </>
        )}
        {!download && engineName && running && <p class="muted small">Engine: {engineName}</p>}
        {!download && (running || done > 0) && (
          <>
            <div class="progressbar">
              <div style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <p class="muted">
              {done} of {total} positions
              {remaining !== null && running ? `, about ${remaining < 60 ? `${remaining} seconds` : `${Math.ceil(remaining / 60)} minutes`} left` : ''}
            </p>
          </>
        )}
        {error && <p class="notice warn">The review stopped: {error}. Tap the button to carry on.</p>}
      </div>
      {!running && (
        <div class="sticky-cta no-tabs">
          <button class="btn primary large" onClick={start}>
            {done > 0 ? 'Continue the analysis' : 'Start the analysis'}
          </button>
        </div>
      )}
    </div>
  );
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(1));
const moveLabel = (m: MoveReview) => `${m.moveNumber}${m.color === 'white' ? '.' : '…'} ${m.san}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const CLASSES: MoveClass[] = ['book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'missed', 'blunder'];

function namesFor(game: SavedGame, move: MoveReview): Names {
  if (game.myColor === move.color) return { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };
  if (game.myColor) return { mover: 'Your opponent', moverPossessive: "your opponent's", opponent: 'you' };
  const mover = move.color === 'white' ? 'White' : 'Black';
  return { mover, moverPossessive: `${mover}'s`, opponent: move.color === 'white' ? 'Black' : 'White' };
}

/** The factual one-line story of the game: the judged move that cost the most winning chance. */
function verdictOf(report: GameReport, game: SavedGame): string {
  const side = game.myColor;
  let k: MoveReview | null = null;
  for (const m of report.moves)
    if (m.judgement && (!side || m.color === side) && (!k || m.chanceBefore - m.chanceAfter > k.chanceBefore - k.chanceAfter)) k = m;
  if (!k) return side ? 'No inaccuracies, mistakes or blunders by you in this game.' : 'No inaccuracies, mistakes or blunders in this game.';
  const your = side ? 'your' : `${k.color === 'white' ? 'White' : 'Black'}'s`;
  return `The biggest swing was ${moveLabel(k)}, which took ${your} winning chance from ${Math.round(k.chanceBefore)}% to ${Math.round(k.chanceAfter)}%.`;
}

function headlineOf(game: SavedGame): string {
  const outcome = outcomeOf(game);
  const how = game.termination ? ` · ${game.termination}` : '';
  if (outcome === 'won') return `You won${how}`;
  if (outcome === 'lost') return `You lost${how}`;
  if (outcome === 'draw') return `Draw${how}`;
  if (game.result === '1-0') return `White won${how}`;
  if (game.result === '0-1') return `Black won${how}`;
  return `No result${how}`;
}

/** Who is ahead according to a White-side score: 'white', 'black', or null when level. `mover` decides a finished mate. */
function leaderOf(score: Score, mover?: Color): Color | null {
  if (score.kind === 'cp') return score.cp > 0 ? 'white' : score.cp < 0 ? 'black' : null;
  if (score.kind === 'mate') return score.mate > 0 ? 'white' : score.mate < 0 ? 'black' : mover ?? null;
  return mover ?? null;
}

/** A score in a box coloured like the side that is ahead: light for White, dark for Black. */
function ScoreChip(props: { score: Score; mover?: Color }) {
  const lead = leaderOf(props.score, props.mover);
  return <span class={`chip2${lead ? ` ${lead}` : ''}`}>{formatScore(props.score)}</span>;
}

interface Preview {
  line: CardLine;
  /** The move of the line shown on the board (0 = its first move). */
  index: number;
}

const sameLine = (a: CardLine, b: CardLine) => a.fen === b.fen && a.sans.join(' ') === b.sans.join(' ');

function Coach(props: {
  kind?: MarkKind | null;
  card: CoachCard;
  chip?: ComponentChildren;
  children?: ComponentChildren;
  preview?: Preview | null;
  onTapMove?: (preview: Preview) => void;
}) {
  const lines = props.card.lines ?? [];
  const parts = props.onTapMove ? splitMoves(props.card.text, lines) : [{ text: props.card.text }];
  const box = useRef<HTMLDivElement>(null);
  // A new move starts at the top of its text, even if the previous one was scrolled.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [props.card.title, props.card.text]);
  return (
    // Fixed height, so the board below never jumps when the text gets longer or shorter.
    <div class="coach fixed" ref={box}>
      <div class="ch">
        {props.kind && <Mark kind={props.kind} size={24} />}
        <b>{props.card.title}</b>
        {props.chip}
      </div>
      {props.card.text && (
        <p>
          {parts.map((p, i) =>
            'line' in p ? (
              <button
                key={i}
                class={`mv${props.preview && sameLine(props.preview.line, lines[p.line]) && props.preview.index === p.index ? ' on' : ''}`}
                onClick={() => props.onTapMove!({ line: lines[p.line], index: p.index })}
              >
                {p.text}
              </button>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
      )}
      {props.children}
    </div>
  );
}

/** The board after the first `index + 1` moves of a line, with the last of them highlighted. */
function previewState(p: Preview, orientation: 'white' | 'black'): BoardState {
  const c = new Chess(p.line.fen);
  let last: [string, string] | undefined;
  for (const san of p.line.sans.slice(0, p.index + 1)) {
    try {
      const m = c.move(san);
      last = [m.from, m.to];
    } catch {
      break;
    }
  }
  return { fen: c.fen(), orientation, movableColor: null, dests: new Map(), check: c.inCheck(), lastMove: last };
}

function Report(props: { game: SavedGame; analysis: StoredAnalysis; startPly?: number }) {
  const { game, analysis } = props;
  const report = useMemo<GameReport>(() => buildReport(analysis), [analysis]);
  const [opening, setOpening] = useState<OpeningInfo | null>(null);
  const valid = (p?: number) => (p !== undefined && p >= 1 && p <= report.moves.length ? p : null);
  const [ply, setPly] = useState<number | null>(valid(props.startPly));

  useEffect(() => {
    void findOpening(game.moves).then(setOpening);
  }, [game.moves]);
  useEffect(() => window.scrollTo(0, 0), [ply === null]);

  const bookPlies = opening?.plies ?? 0;
  const classes = useMemo(() => report.moves.map((m) => classOf(m, bookPlies)), [report, bookPlies]);

  if (ply !== null)
    return <MoveScreen game={game} report={report} classes={classes} opening={opening} ply={ply} onPly={(next) => {
      const m = report.moves[next - 1];
      if (m && next !== ply) playMove(m.san, m.color);
      setPly(next);
    }} onClose={() => setPly(null)} />;

  const me: Color = game.myColor ?? 'white';
  const them: Color = me === 'white' ? 'black' : 'white';
  const meName = game.myColor ? 'You' : 'White';
  const themName = game.myColor ? opponentOf(game) : 'Black';
  const count = (c: Color, cls: MoveClass) => report.moves.filter((m, i) => m.color === c && classes[i] === cls).length;
  const phases = (['opening', 'middlegame', 'endgame'] as const).filter(
    (p) => report.phaseAccuracy[me][p] !== undefined || report.phaseAccuracy[them][p] !== undefined || report.ungradedPhases.includes(p),
  );
  const outcome = outcomeOf(game);

  async function exportPgn() {
    await shareOrDownload(`${safeFilename(`${game.date}_${game.white}_vs_${game.black}`)}.pgn`, toPgn(game), 'application/x-chess-pgn');
  }

  return (
    <div class="screen with-cta" style={{ paddingBottom: 'calc(100px + var(--safe-bottom))' }}>
      <NavBar
        left={
          <button class="icon-btn" onClick={() => leave(`#/game/${game.id}`)} aria-label="Close">
            <Icon name="close" size={22} />
          </button>
        }
        title="Game review"
        subtitle={`${versus(game)} · ${game.result === '*' ? 'no result' : game.result}`}
        right={
          <button class="icon-btn" onClick={exportPgn} aria-label="Export PGN">
            <Icon name="share" size={22} />
          </button>
        }
      />
      <div class="pad">
        <div class="coach">
          <div class="ch">
            {(outcome === 'won' || outcome === 'lost' || outcome === 'draw') && <span class={`chip ${outcome}`}>{OUTCOME_WORD[outcome]}</span>}
            <b>{headlineOf(game)}</b>
          </div>
          <p>{verdictOf(report, game)}</p>
        </div>
      </div>
      <EvalGraph report={report} onSelect={(p) => setPly(Math.max(1, p))} />
      <p class="muted pad small" style={{ marginTop: '6px' }}>
        White's winning chance over the game. Tap to open a move.
      </p>

      <div class="pad">
        <table class="sumtable">
          <thead>
            <tr>
              <th />
              <th>
                {meName}
                <small>{me === 'white' ? 'White' : 'Black'}</small>
              </th>
              <th />
              <th>
                {themName}
                <small>{them === 'white' ? 'White' : 'Black'}</small>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="lb">Accuracy</td>
              <td class="c">
                <span class="box on">{pct(report.accuracy[me])}</span>
              </td>
              <td />
              <td class="c">
                <span class="box">{pct(report.accuracy[them])}</span>
              </td>
            </tr>
            {CLASSES.map((k) => (
              <tr key={k}>
                <td class="lb">{CLASS_WORD[k]}</td>
                <td class="c n" style={{ color: `var(--${k})` }}>
                  {count(me, k)}
                </td>
                <td class="c">
                  <Mark kind={k} size={24} />
                </td>
                <td class="c n" style={{ color: `var(--${k})` }}>
                  {count(them, k)}
                </td>
              </tr>
            ))}
            {phases.map((p, i) => (
              <tr key={p} class={i === 0 ? 'sep' : ''}>
                <td class="lb">{cap(p)}</td>
                {report.ungradedPhases.includes(p) ? (
                  <td class="c muted small" colSpan={3}>
                    Not graded: game already decided
                  </td>
                ) : (
                  <>
                    <td class="c n">{pct(report.phaseAccuracy[me][p])}</td>
                    <td />
                    <td class="c n dim">{pct(report.phaseAccuracy[them][p])}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {opening && (
          <p class="muted small" style={{ marginTop: '12px' }}>
            Opening: <span style={{ color: 'var(--text)' }}>{opening.name}</span> ({opening.eco})
          </p>
        )}
        <p class="muted small" style={{ marginTop: '8px' }}>
          Moves are scored by how much they lower the chance of winning, on one fixed scale for every player, and by how much
          they give away even when the game is already decided, so random moves in a lost position still count as mistakes. The
          scores come from {analysis.engineId === ENGINES.full.id ? 'the full Stockfish 19' : 'the lighter Stockfish'} on this phone.
          Book means a known opening move. "Missed chance" is our own rule: after the opponent's mistake, a move that gave back 10 or
          more points of winning chance. A phase is graded only if both players made at least 3 moves in it before the game was
          decided (a forced mate on the board that was never missed again).
        </p>
      </div>

      <div class="sticky-cta no-tabs">
        <button class="btn primary large" onClick={() => setPly(1)}>
          Start review
        </button>
      </div>
    </div>
  );
}

type Mode = 'move' | 'best' | 'threat' | 'retry';
interface Tried {
  san: string;
  uci: string;
  fen: string;
  card: CoachCard;
  kind: MarkKind | null;
  /** The engine's score after the tried move, once checked. */
  score?: Score;
}

const TRY_WORD: Record<TryVerdict['cls'], string> = {
  best: 'the best move',
  excellent: 'an excellent move',
  good: 'a good move',
  inaccuracy: 'an inaccuracy',
  mistake: 'a mistake',
  blunder: 'a blunder',
};

/** The card for a move tried in Retry, from the engine's verdict. */
function tryCard(v: TryVerdict, names: Names): CoachCard {
  const chance = `${cap(names.moverPossessive)} winning chance would be ${Math.round(v.chanceAfter)}% (it was ${Math.round(v.chanceBefore)}% before the move).`;
  if (v.isPlayed) return { title: `${v.san} is the move played`, text: 'Try a different move.' };
  if (v.cls === 'best') return { title: `Yes! ${v.san} is the best move`, text: `That is the engine’s first choice. ${chance}` };
  if (v.cls === 'good' || v.cls === 'excellent')
    return {
      title: `${v.san} is ${TRY_WORD[v.cls]}`,
      text: `${chance} ${v.chanceAfter > v.chancePlayed + 1 ? 'Better than the move played.' : ''}`.trim(),
    };
  return { title: `${v.san} is also ${TRY_WORD[v.cls]}`, text: `${chance} Tap Retry to try again, or Best to see the answer.` };
}

function MoveScreen(props: {
  game: SavedGame;
  report: GameReport;
  classes: MoveClass[];
  opening: OpeningInfo | null;
  ply: number;
  onPly: (p: number) => void;
  onClose: () => void;
}) {
  const { game, report, ply } = props;
  const move = report.moves[ply - 1];
  const cls = props.classes[ply - 1];
  const [mode, setMode] = useState<Mode>('move');
  const [tried, setTried] = useState<Tried | null>(null);
  const [promoting, setPromoting] = useState<{ from: string; to: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const engineRef = useRef<Promise<Engine> | null>(null);
  const tryToken = useRef(0);
  useEffect(
    () => () => {
      void engineRef.current?.then((e) => e.dispose());
    },
    [],
  );
  const [orientation, setOrientation] = useState<'white' | 'black'>(game.myColor === 'black' ? 'black' : 'white');
  const swipe = useSwipe(
    (dir) => {
      const to = dir === 'next' ? ply + 1 : ply - 1;
      if (to >= 1 && to <= report.moves.length) props.onPly(to);
    },
    // While trying a move in Retry, finger movements on the board move pieces instead.
    !(mode === 'retry' && !tried),
  );
  useEffect(() => {
    setMode('move');
    setTried(null);
    setPromoting(null);
    setPreview(null);
    tryToken.current++;
  }, [ply]);

  const names = namesFor(game, move);
  const explanation = useMemo(() => explainMove(move, names), [move]);
  const threat = useMemo(() => {
    const t = threatsAgainstSideToMove(move.fenBefore)[0];
    const flipped = passTurn(move.fenBefore);
    if (!t || !flipped) return null;
    const played = new Chess(flipped).move(t.san);
    return { ...t, from: played.from, to: played.to };
  }, [move]);
  const forkThreat = useMemo(() => (move.best && !move.playedWasBest ? forkThreatAfter(move.fenBefore, move.best.uci) : null), [move]);

  const empty = { movableColor: null, dests: new Map() } as const;
  let state: BoardState;
  let card: CoachCard;
  let kind: MarkKind | null = cls;
  let score: Score = move.scoreAfter;
  let marker: string | undefined = move.uci.slice(2, 4);
  let extra: ComponentChildren = null;

  if (mode === 'best' && move.best) {
    const best = move.best;
    const arrows: Arrow[] = [{ from: best.uci.slice(0, 2), to: best.uci.slice(2, 4), kind: 'best' }];
    if (forkThreat) arrows.push({ from: best.uci.slice(2, 4), to: forkThreat.fork.square, kind: 'alt' });
    state = { fen: move.fenBefore, orientation, ...empty, check: new Chess(move.fenBefore).inCheck(), arrows };
    card = bestCard(move, explanation)!;
    kind = 'best';
    score = best.score;
    marker = best.uci.slice(2, 4);
    // Only moves that would not have been marked themselves are called good.
    const others = move.alternatives.slice(1).filter((a) => classifyTry(move, a.uci, a.san, '', a.score).judgement === null);
    if (others.length)
      extra = (
        <div class="also">
          Also good:{' '}
          {others.map((a, i) => (
            <span key={a.uci}>
              {i > 0 && ' · '}
              <b>{a.san}</b> <ScoreChip score={a.score} mover={move.color} />
            </span>
          ))}
        </div>
      );
  } else if (mode === 'threat') {
    state = {
      fen: move.fenBefore,
      orientation,
      ...empty,
      check: new Chess(move.fenBefore).inCheck(),
      arrows: threat ? [{ from: threat.from, to: threat.to, kind: 'threat' }] : [],
    };
    const who = cap(names.opponent);
    const was = names.opponent === 'you' ? 'were' : 'was';
    card = threat
      ? {
          title: 'The threat',
          text:
            threat.kind === 'mate'
              ? `Before ${move.san}, ${names.opponent} ${was} threatening checkmate with ${threat.san}.`
              : `Before ${move.san}, ${names.opponent} ${was} threatening to take the ${{ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[threat.target!.type]} on ${threat.target!.square} with ${threat.san}.`,
        }
      : { title: 'No direct threat', text: `${who} ${was} not threatening an immediate capture or checkmate before ${move.san}.` };
    kind = null;
    score = move.scoreBefore;
    marker = undefined;
  } else if (mode === 'retry') {
    if (tried) {
      const c = new Chess(tried.fen);
      const last = c.history({ verbose: true }).at(-1);
      state = { fen: tried.fen, orientation, ...empty, check: c.inCheck(), lastMove: last ? [last.from, last.to] : [tried.uci.slice(0, 2), tried.uci.slice(2, 4)] };
      card = tried.card;
      kind = tried.kind;
      marker = tried.kind ? tried.uci.slice(2, 4) : undefined;
    } else {
      const c = new Chess(move.fenBefore);
      state = { fen: move.fenBefore, orientation, movableColor: move.color, dests: legalDests(c), check: c.inCheck() };
      card = { title: `Find a better move for ${move.color === 'white' ? 'White' : 'Black'}`, text: `Play a move on the board instead of ${move.san}.` };
      kind = null;
      marker = undefined;
    }
    score = tried?.score ?? move.scoreBefore;
  } else {
    state = {
      fen: move.fenAfter,
      orientation,
      ...empty,
      lastMove: [move.uci.slice(0, 2), move.uci.slice(2, 4)],
      check: new Chess(move.fenAfter).inCheck(),
    };
    card = coachCard(move, cls, names, explanation);
    if (cls === 'book' && props.opening)
      extra = (
        <div class="op">
          <b>{props.opening.name.split(': ').slice(1).join(': ') || props.opening.name}</b>
          <span>
            {props.opening.eco} · {props.opening.name.split(': ')[0]}
          </span>
        </div>
      );
  }

  function tryMove(from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') {
    const c = new Chess(move.fenBefore);
    const candidate = c.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
    if (!candidate) return;
    if (candidate.isPromotion() && !promotion) {
      setPromoting({ from, to });
      return;
    }
    setPromoting(null);
    const played = c.move({ from, to, promotion });
    playMove(played.san, move.color);
    const uci = played.from + played.to + (played.promotion ?? '');
    const token = ++tryToken.current;
    setTried({ san: played.san, uci, fen: c.fen(), kind: null, card: { title: `Checking ${played.san}…`, text: 'The engine is looking at this move.' } });
    engineRef.current ??= createEngine();
    void (async () => {
      let verdict: TryVerdict | null = null;
      try {
        verdict = await judgeTry(await engineRef.current!, move, uci);
      } catch {
        verdict = null;
      }
      if (token !== tryToken.current) return;
      setTried(
        verdict
          ? { san: played.san, uci, fen: verdict.fenAfter, kind: verdict.cls, card: tryCard(verdict, names), score: verdict.scoreAfter }
          : { san: played.san, uci, fen: c.fen(), kind: null, card: { title: 'Could not check this move', text: 'Tap Retry to try again.' } },
      );
    })();
  }

  const toggle = (m: Mode) => {
    tryToken.current++;
    setPreview(null);
    setPromoting(null);
    // In Retry after a try, tapping Retry again starts a new try.
    if (m === 'retry' && mode === 'retry' && tried) {
      setTried(null);
      return;
    }
    setTried(null);
    setMode(mode === m ? 'move' : m);
  };
  if (preview) {
    state = previewState(preview, orientation);
    marker = undefined;
  }
  const white = winPercentFromScore(score);
  const isLast = ply >= report.moves.length;
  const who = game.myColor ? (move.color === game.myColor ? 'You' : opponentOf(game)) : move.color === 'white' ? 'White' : 'Black';

  return (
    <div class="screen with-toolbar">
      <NavBar
        left={
          <button class="icon-btn" onClick={props.onClose} aria-label="Back to the summary">
            <Icon name="back" size={24} stroke={2.2} />
          </button>
        }
        title={moveLabel(move)}
        subtitle={`Played by ${who}`}
        right={
          <button class="icon-btn" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} aria-label="Flip board">
            <Icon name="flip" size={22} />
          </button>
        }
      />
      <div class="hbar" aria-label={`White's winning chance ${Math.round(white)}%`}>
        <div style={{ width: `${white}%` }} />
        <span class={white < 12 ? 'dark' : ''}>{formatScore(score)}</span>
      </div>
      <div class="pad">
        <Coach kind={kind} card={card} preview={preview} onTapMove={setPreview} chip={
            mode === 'move' ? (
              <ScoreChip score={move.scoreAfter} mover={move.color} />
            ) : mode === 'best' && move.best ? (
              <ScoreChip score={move.best.score} mover={move.color} />
            ) : mode === 'retry' && tried?.score ? (
              <ScoreChip score={tried.score} mover={move.color} />
            ) : undefined
          }>
          {preview ? (
            <div class="stepper">
              <button class="icon-btn" disabled={preview.index <= 0} onClick={() => setPreview({ ...preview, index: preview.index - 1 })} aria-label="Previous move of the line">
                <Icon name="back" size={20} />
              </button>
              <span>
                Move {preview.index + 1} of {preview.line.sans.length}: <b>{preview.line.sans[preview.index]}</b>
              </span>
              <button
                class="icon-btn"
                disabled={preview.index >= preview.line.sans.length - 1}
                onClick={() => setPreview({ ...preview, index: preview.index + 1 })}
                aria-label="Next move of the line"
              >
                <Icon name="chevron" size={20} />
              </button>
              <button class="link" onClick={() => setPreview(null)}>
                Back
              </button>
            </div>
          ) : (
            extra
          )}
        </Coach>
      </div>
      <div
        class="swipe-area"
        {...swipe}
      >
        <ChessBoard
          key={mode + (tried ? 't' : '') + (promoting ? 'p' : '') + (preview ? 'v' : '')}
          state={state}
          onMove={mode === 'retry' && !tried ? (f, t) => tryMove(f, t) : undefined}
          marker={marker && kind ? { square: marker, node: <Mark kind={kind} size={28} /> } : undefined}
        />
      </div>
      <MoveStrip report={report} classes={props.classes} ply={ply} onPly={props.onPly} />
      {promoting && (
        <PromotionSheet onChoose={(p) => tryMove(promoting.from, promoting.to, p)} onCancel={() => setPromoting(null)} />
      )}

      <div class="toolbar">
        <div class="inner">
          <button class={`tool${mode === 'retry' ? ' on' : ''}`} onClick={() => toggle('retry')}>
            <Icon name="undo" size={22} />
            <span>Retry</span>
          </button>
          <button class={`tool${mode === 'best' ? ' on' : ''}`} onClick={() => toggle('best')} disabled={!move.best}>
            <Icon name="bulb" size={22} />
            <span>Best</span>
          </button>
          <button class={`tool${mode === 'threat' ? ' on' : ''}`} onClick={() => toggle('threat')}>
            <Icon name="eye" size={22} />
            <span>Threat</span>
          </button>
          <button class="btn primary next" onClick={() => (isLast ? props.onClose() : props.onPly(ply + 1))}>
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * All moves on one line with their symbols. Scrubbing the strip with a finger works like a video
 * timeline: while it moves (finger down or gliding after release), the move nearest the middle is
 * shown on the board at once. When it comes to rest, CSS scroll snapping centres that move. Next,
 * Back and tapping a move scroll the strip to the move instead (and are not mistaken for scrubbing).
 */
function MoveStrip(props: { report: GameReport; classes: MoveClass[]; ply: number; onPly: (p: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  /** True while a finger is on the strip or the strip glides after a finger scroll. */
  const scrubbing = useRef(false);
  const touching = useRef(false);
  /** The ply the strip itself picked last, so that ply is not scrolled to again. */
  const picked = useRef(props.ply);
  const frame = useRef(0);
  const rest = useRef<number | undefined>(undefined);
  const onPly = useRef(props.onPly);
  onPly.current = props.onPly;
  const current = useRef(props.ply);
  current.current = props.ply;
  /** Centre of every move button in scroll coordinates, measured once per layout. */
  const centres = useRef<{ x: number[]; plies: number[] } | null>(null);
  const measure = () => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>('button[data-ply]') ?? [])];
    centres.current = { x: buttons.map((b) => b.offsetLeft + b.offsetWidth / 2), plies: buttons.map((b) => Number(b.dataset.ply)) };
  };
  useEffect(() => {
    measure();
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame.current);
      window.clearTimeout(rest.current);
    };
  }, [props.report]);

  // Next, Back, a tap or a board swipe: bring the move to the middle (not when the strip picked it).
  useLayoutEffect(() => {
    if (props.ply === picked.current && scrubbing.current) return;
    picked.current = props.ply;
    const strip = ref.current;
    const el = strip?.querySelector('.cur') as HTMLElement | null;
    if (strip && el) strip.scrollLeft = el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2;
  }, [props.ply]);

  /** Shows the move nearest the middle; at most once per screen frame. */
  function follow() {
    const strip = ref.current;
    if (!strip) return;
    if (!centres.current) measure();
    const c = centres.current!;
    const i = nearestToCentre(c.x, strip.scrollLeft + strip.clientWidth / 2);
    if (i < 0) return;
    const ply = c.plies[i];
    if (ply !== current.current) {
      picked.current = ply;
      onPly.current(ply);
    }
  }
  function onScroll() {
    if (!scrubbing.current) return;
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        follow();
      });
    // The glide after release has ended once no scroll event came for a moment.
    window.clearTimeout(rest.current);
    if (!touching.current) rest.current = window.setTimeout(stop, 150);
  }
  function stop() {
    follow();
    scrubbing.current = false;
    // Settle the chosen move exactly in the middle, in case the snap stopped a little short.
    const strip = ref.current;
    const el = strip?.querySelector('.cur') as HTMLElement | null;
    if (!strip || !el) return;
    const target = el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2;
    if (Math.abs(strip.scrollLeft - target) > 1) strip.scrollTo({ left: target, behavior: 'smooth' });
  }

  const n = props.report.moves.length;
  return (
    <div class="mstrip-wrap">
      <button class="icon-btn" disabled={props.ply <= 1} onClick={() => props.onPly(props.ply - 1)} aria-label="Previous move">
        <Icon name="back" size={20} />
      </button>
      <div
        class="mstrip"
        ref={ref}
        onScroll={onScroll}
        onTouchStart={() => {
          touching.current = true;
          scrubbing.current = true;
          window.clearTimeout(rest.current);
        }}
        onTouchEnd={() => {
          touching.current = false;
          window.clearTimeout(rest.current);
          rest.current = window.setTimeout(stop, 150);
        }}
        onTouchCancel={() => {
          touching.current = false;
          rest.current = window.setTimeout(stop, 150);
        }}
      >
        {props.report.moves.map((m, i) => (
          <span key={m.ply}>
            {m.color === 'white' && <i>{m.moveNumber}.</i>}
            <button
              data-ply={m.ply}
              class={m.ply === props.ply ? 'cur' : ''}
              onClick={() => {
                scrubbing.current = false;
                props.onPly(m.ply);
              }}
            >
              {props.classes[i] !== 'good' && <Mark kind={props.classes[i]} size={16} />}
              {m.san}
            </button>
          </span>
        ))}
      </div>
      <button class="icon-btn" disabled={props.ply >= n} onClick={() => props.onPly(props.ply + 1)} aria-label="Next move">
        <Icon name="chevron" size={20} />
      </button>
    </div>
  );
}
