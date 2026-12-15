import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { ChessBoard } from '../../board/ChessBoard';
import type { Arrow, BoardState } from '../../board/types';
import { toPgn, type SavedGame } from '../../core/game/model';
import { formatScore, type Color } from '../../core/lichess/score';
import { findOpening, type OpeningInfo } from '../../core/openings';
import { analyseGame, isComplete, isUsable, type StoredAnalysis } from '../../core/review/analysis';
import { buildReport, type GameReport, type MoveReview } from '../../core/review/report';
import { explainMove, type Explanation, type Names } from '../../core/explain/explain';
import { StockfishEngine } from '../../engine/stockfish';
import { EvalGraph } from '../components/EvalGraph';
import { Icon } from '../components/Icon';
import { MARK_COLOR, MARK_WORD, Mark, kindOf, type MarkKind } from '../components/Mark';
import { NavBar } from '../components/NavBar';
import { Sheet } from '../components/Sheet';
import { safeFilename, shareOrDownload } from '../files';
import { getStore } from '../store';
import { ENGINE_ID, opponentOf, versus } from '../summaries';
import { keepScreenAwake } from '../wakeLock';
import { Notation } from './GamePage';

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
        const stored = (await store.getAnalysis(g.id)) as StoredAnalysis | undefined;
        if (isUsable(stored, g.moves, ENGINE_ID)) setAnalysis(stored);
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

  if (!analysis || !isComplete(analysis)) return <AnalysePanel game={game} existing={analysis} onDone={setAnalysis} />;
  return <Report game={game} analysis={analysis} startPly={props.startPly} />;
}

function leave(fallback: string) {
  if (window.history.length > 1) window.history.back();
  else window.location.hash = fallback;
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
          Stockfish looks at every position of the game ({total} positions) as deeply as Lichess's own analysis does, and finds the best 3
          moves in each. It all runs on this phone.
        </p>
        <p class="body-text muted">
          Keep the app open and the screen on. If you leave, the progress so far is saved and the review carries on from there next time.
        </p>
        {(running || done > 0) && (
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
const moveLabel = (m: MoveReview) => `${m.moveNumber}${m.color === 'white' ? '.' : '...'} ${m.san}`;
const kindOfMove = (m: MoveReview): MarkKind | null => kindOf(m.judgement, m.missedChance, m.playedWasBest);

function namesFor(game: SavedGame, move: MoveReview): Names {
  if (game.myColor === move.color) return { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };
  if (game.myColor) return { mover: 'Your opponent', moverPossessive: "your opponent's", opponent: 'you' };
  const mover = move.color === 'white' ? 'White' : 'Black';
  return { mover, moverPossessive: `${mover}'s`, opponent: move.color === 'white' ? 'Black' : 'White' };
}

/** The factual one-line story of the game: the judged move that cost the most winning chance. */
function verdictOf(report: GameReport, game: SavedGame): { label: string; text: string; ply: number | null } {
  const side = game.myColor;
  let k: MoveReview | null = null;
  for (const m of report.moves)
    if (m.judgement && (!side || m.color === side) && (!k || m.winBefore - m.winAfter > k.winBefore - k.winAfter)) k = m;
  if (!k) return { label: 'Clean game', text: side ? 'No inaccuracies, mistakes or blunders by you in this game.' : 'No inaccuracies, mistakes or blunders in this game.', ply: null };
  const who = side ? 'You' : k.color === 'white' ? 'White' : 'Black';
  const your = side ? 'your' : `${who}'s`;
  const before = Math.round(k.winBefore);
  const after = Math.round(k.winAfter);
  const text =
    before >= 55
      ? `${who} ${side ? 'were' : 'was'} better on move ${k.moveNumber}, until ${k.san} dropped ${your} winning chances to ${after}%.`
      : `The biggest swing came on move ${k.moveNumber}: ${k.san} took ${your} winning chances from ${before}% to ${after}%.`;
  return { label: 'Turning point', text, ply: k.ply };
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

  if (ply !== null) return <MoveScreen game={game} report={report} ply={ply} onPly={setPly} onClose={() => setPly(null)} />;

  const me: Color = game.myColor ?? 'white';
  const them: Color = me === 'white' ? 'black' : 'white';
  const meName = game.myColor ? 'You' : 'White';
  const themName = game.myColor ? opponentOf(game) : 'Black';
  const v = verdictOf(report, game);
  const ofSide = (c: Color) => report.moves.filter((m) => m.color === c);
  const count = (c: Color, kind: MarkKind) =>
    ofSide(c).filter((m) => (kind === 'best' ? m.playedWasBest : kind === 'missed' ? m.missedChance : kindOfMove(m) === kind && !!m.judgement)).length;
  const firstForMe = report.moves.find((m) => (m.judgement || m.missedChance) && (!game.myColor || m.color === game.myColor));
  const keyMoments = report.moves.filter(
    (m) => m.judgement === 'Mistake' || m.judgement === 'Blunder' || m.missedChance || report.turningPoints.includes(m.ply),
  );
  const phases = (['opening', 'middlegame', 'endgame'] as const).filter(
    (p) => report.phaseAccuracy[me][p] !== undefined || report.phaseAccuracy[them][p] !== undefined,
  );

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
        title="Review"
        subtitle={`${versus(game)} · ${game.result === '*' ? 'no result' : game.result}`}
        right={
          <button class="icon-btn" onClick={exportPgn} aria-label="Export PGN">
            <Icon name="share" size={22} />
          </button>
        }
      />
      <div class="pad">
        <div class="label">{v.label}</div>
        <p class="verdict">{v.text}</p>
        <div class="accs">
          <div>
            <div class="n">{pct(report.accuracy[me])}</div>
            <div class="l">
              <span class={`pdot ${me}`} /> {meName} · accuracy
            </div>
          </div>
          <div>
            <div class="n dim">{pct(report.accuracy[them])}</div>
            <div class="l">
              <span class={`pdot ${them}`} /> {themName} · accuracy
            </div>
          </div>
        </div>
      </div>
      <EvalGraph report={report} onSelect={(p) => setPly(Math.max(1, p))} />
      <p class="muted pad small" style={{ marginTop: '6px' }}>
        White's winning chances. Tap the graph to open that move.
      </p>

      <div class="pad">
        <table class="qtable">
          <thead>
            <tr>
              <th />
              <th />
              <th>{meName}</th>
              <th>{game.myColor ? 'Opp.' : themName}</th>
            </tr>
          </thead>
          <tbody>
            {(['best', 'inaccuracy', 'mistake', 'blunder', 'missed'] as const).map((k) => (
              <tr key={k}>
                <td class="m">
                  <Mark kind={k} size={24} />
                </td>
                <td>{MARK_WORD[k]}</td>
                <td class="n">{count(me, k)}</td>
                <td class="n dim">{count(them, k)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="muted small" style={{ marginTop: '8px' }}>
          Accuracy and marks use Lichess's exact formulas. "Missed chance" is our own rule: after the opponent's mistake or blunder, a move that gave back 10 or more
          points of winning chance.
        </p>

        {(opening || phases.length > 0) && (
          <>
            <div class="section-head">
              <h2>By phase</h2>
            </div>
            {opening && (
              <p class="body-text">
                {opening.name} <span class="muted">({opening.eco}), known theory until move {Math.ceil(opening.plies / 2)}.</span>
              </p>
            )}
            {phases.length > 0 && (
              <table class="qtable">
                <tbody>
                  {phases.map((p) => (
                    <tr key={p}>
                      <td>{p[0].toUpperCase() + p.slice(1)}</td>
                      <td class="n">{pct(report.phaseAccuracy[me][p])}</td>
                      <td class="n dim">{pct(report.phaseAccuracy[them][p])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {keyMoments.length > 0 && (
          <>
            <div class="section-head">
              <h2>Key moments</h2>
            </div>
            {keyMoments.map((m) => {
              const kind = kindOfMove(m);
              const tags = report.turningPoints.includes(m.ply) ? ['turning point'] : [];
              return (
                <button key={m.ply} class="row" onClick={() => setPly(m.ply)}>
                  {kind && kind !== 'best' ? <Mark kind={kind} size={28} /> : <span class="mark" style={{ width: '28px', height: '28px', background: 'var(--raised-2)' }} />}
                  <span class="main">
                    <div class="t">
                      {moveLabel(m)} <span class="muted small">{game.myColor ? (m.color === game.myColor ? '· you' : `· ${opponentOf(game)}`) : ''}</span>
                    </div>
                    <div class="s">
                      Win chance {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%{tags.length ? ` · ${tags.join(', ')}` : ''}
                    </div>
                  </span>
                  <span class="chev">
                    <Icon name="chevron" size={18} />
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>

      <div class="sticky-cta no-tabs">
        <button class="btn primary large" onClick={() => setPly(firstForMe?.ply ?? 1)}>
          Review move by move
        </button>
      </div>
    </div>
  );
}

function MoveScreen(props: { game: SavedGame; report: GameReport; ply: number; onPly: (p: number) => void; onClose: () => void }) {
  const { game, report, ply } = props;
  const move = report.moves[ply - 1];
  const [alt, setAlt] = useState<number | null>(null);
  const [sheet, setSheet] = useState(false);
  const [orientation, setOrientation] = useState<'white' | 'black'>(game.myColor === 'black' ? 'black' : 'white');
  useEffect(() => setAlt(null), [ply]);

  const kind = kindOfMove(move);
  const names = namesFor(game, move);
  const card = useMemo<Explanation>(() => explainMove(move, names), [move]);
  const judged = !!move.judgement || move.missedChance;

  const state = useMemo<BoardState>(() => {
    const played: Arrow = { from: move.uci.slice(0, 2), to: move.uci.slice(2, 4), kind: 'played' };
    if (alt !== null && move.alternatives[alt]) {
      const a = move.alternatives[alt];
      const arrows: Arrow[] = [{ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), kind: alt === 0 ? 'best' : 'alt' }];
      if (a.uci !== move.uci) arrows.push(played);
      return { fen: move.fenBefore, orientation, movableColor: null, dests: new Map(), check: new Chess(move.fenBefore).inCheck(), arrows };
    }
    const arrows: Arrow[] = [];
    if (judged && !move.playedWasBest && move.best) {
      arrows.push(played, { from: move.best.uci.slice(0, 2), to: move.best.uci.slice(2, 4), kind: 'best' });
    }
    return {
      fen: move.fenAfter,
      orientation,
      movableColor: null,
      dests: new Map(),
      lastMove: [move.uci.slice(0, 2), move.uci.slice(2, 4)],
      check: new Chess(move.fenAfter).inCheck(),
      arrows,
    };
  }, [move, alt, orientation, judged]);

  const isMine = (m: MoveReview) => !game.myColor || m.color === game.myColor;
  const nextMistake = report.moves.find((m) => m.ply > ply && (m.judgement || m.missedChance) && isMine(m));
  const white = report.whiteWin[alt !== null ? ply - 1 : ply] ?? 50;
  const marks: Record<number, ComponentChildren> = {};
  for (const m of report.moves) {
    const k = kindOfMove(m);
    if (k && k !== 'best') marks[m.ply] = <Mark kind={k} size={16} />;
  }

  const head = judged ? (move.judgement ? 'What went wrong' : 'Missed chance') : move.playedWasBest ? 'Best move' : 'Good move';
  const summary =
    card.whyBad ??
    (move.missedChance && card.missed) ??
    (move.playedWasBest
      ? 'This was the engine’s top choice.'
      : move.winBefore - move.winAfter >= 1
        ? `${names.moverPossessive.charAt(0).toUpperCase()}${names.moverPossessive.slice(1)} winning chances went from ${Math.round(move.winBefore)}% to ${Math.round(move.winAfter)}%.`
        : 'About as good as the engine’s choice.');
  const hasMore = !!(card.whyBad || card.missed || card.threat || card.whyBetter || card.principle);

  return (
    <div class="screen with-toolbar">
      <NavBar
        left={
          <button class="icon-btn" onClick={props.onClose} aria-label="Back to the summary">
            <Icon name="back" size={24} stroke={2.2} />
          </button>
        }
        title={`Move ${move.moveNumber} of ${Math.ceil(report.moves.length / 2)}`}
        right={
          <button class="icon-btn" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')} aria-label="Flip board">
            <Icon name="flip" size={22} />
          </button>
        }
      />
      <div class="movehead">
        <span class="san">{moveLabel(move)}</span>
        {kind && <Mark kind={kind} size={26} />}
        {kind && kind !== 'best' && (
          <span class="word" style={{ color: MARK_COLOR[kind] }}>
            {MARK_WORD[kind]}
          </span>
        )}
        <span class="wc">
          {Math.round(move.winBefore)}% → {Math.round(move.winAfter)}%
        </span>
      </div>
      <div class="board-row">
        <div class={`evalbar${orientation === 'black' ? ' flip' : ''}`} aria-label={`White's winning chance ${Math.round(white)}%`}>
          <div style={{ height: `${white}%` }} />
        </div>
        <ChessBoard
          state={state}
          marker={alt === null && kind ? { square: move.uci.slice(2, 4), node: <Mark kind={kind} size={26} /> } : undefined}
        />
      </div>

      <div class="pad" style={{ marginTop: '16px' }}>
        <div class="label" style={{ color: kind ? MARK_COLOR[kind] : undefined }}>
          {head}
        </div>
        <p class="body-text" style={{ marginTop: '4px' }}>
          {summary}
        </p>
        {hasMore && (
          <button class="link-more" onClick={() => setSheet(true)}>
            Read the full explanation <Icon name="chevron" size={15} stroke={2.2} />
          </button>
        )}

        <div class="section-head">
          <h2>{move.playedWasBest ? 'Top engine moves' : 'Better moves'}</h2>
        </div>
        {move.alternatives.map((a, i) => (
          <button key={a.uci} class={`row alt-row${alt === i ? ' on' : ''}`} onClick={() => setAlt(alt === i ? null : i)}>
            <span class="ev">{formatScore(a.score)}</span>
            <span class="main">
              <div class="t">
                {a.san}
                {i === 0 && <span class="best-word">Best</span>}
                {a.uci === move.uci && <span class="best-word" style={{ color: 'var(--text-2)' }}>Played</span>}
              </div>
              <div class="s">{a.line.slice(0, 6).join(' ')}</div>
            </span>
            <span class="chev">{alt === i ? 'On board' : ''}</span>
          </button>
        ))}
        <p class="muted small" style={{ marginTop: '6px' }}>
          Tap a move to see it on the board. Scores are from White's side, in pawns.
        </p>
        {move.replyLine.length > 0 && !move.playedWasBest && (
          <p class="muted small" style={{ marginTop: '10px' }}>
            After {move.san}, the engine expects: {move.replyLine.slice(0, 6).join(' ')}
          </p>
        )}

        <div class="section-head">
          <h2>All moves</h2>
        </div>
      </div>
      <Notation moves={game.moves} current={ply} onSelect={(p) => props.onPly(Math.max(1, p))} marks={marks} />

      <div class="toolbar">
        <div class="inner">
          <button class="tool" disabled={ply <= 1} onClick={() => props.onPly(ply - 1)}>
            <Icon name="back" size={22} />
            <span>Previous</span>
          </button>
          <button class="btn tinted" disabled={!nextMistake} onClick={() => nextMistake && props.onPly(nextMistake.ply)}>
            {nextMistake ? 'Next mistake' : 'No more mistakes'}
          </button>
          <button class="tool" disabled={ply >= report.moves.length} onClick={() => props.onPly(ply + 1)}>
            <Icon name="chevron" size={22} />
            <span>Next</span>
          </button>
        </div>
      </div>

      {sheet && (
        <Sheet label="Explanation" onClose={() => setSheet(false)}>
          <div class="head">
            <span class="ttl">{moveLabel(move)}</span>
            {kind && <Mark kind={kind} size={26} />}
            {kind && <span class="word" style={{ color: MARK_COLOR[kind], fontWeight: 700 }}>{MARK_WORD[kind]}</span>}
            <button class="text-btn" style={{ marginLeft: 'auto' }} onClick={() => setSheet(false)}>
              Done
            </button>
          </div>
          {card.whyBad && (
            <div class="part">
              <div class="label" style={{ color: kind ? MARK_COLOR[kind] : undefined }}>
                What went wrong
              </div>
              <p class="body-text">{card.whyBad}</p>
            </div>
          )}
          {card.missed && (
            <div class="part">
              <div class="label">{names.mover === 'You' ? 'What you missed' : 'What was missed'}</div>
              <p class="body-text">{card.missed}</p>
              {move.best && !move.playedWasBest && (
                <button
                  class="link-more"
                  onClick={() => {
                    setAlt(0);
                    setSheet(false);
                  }}
                >
                  Show on board <Icon name="chevron" size={15} stroke={2.2} />
                </button>
              )}
            </div>
          )}
          {card.threat && (
            <div class="part">
              <div class="label">{names.mover === 'You' ? 'Their threat' : 'The threat'}</div>
              <p class="body-text">{card.threat}</p>
            </div>
          )}
          {card.whyBetter && (
            <div class="part">
              <div class="label">{move.best ? `Why ${move.best.san} works` : 'Why that is better'}</div>
              <p class="body-text">{card.whyBetter}</p>
            </div>
          )}
          {card.principle && (
            <div class="part">
              <div class="label brass">The principle · {card.principle.title}</div>
              <p class="principle-text">{card.principle.text}</p>
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}
