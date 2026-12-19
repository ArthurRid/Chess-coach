import { ClockFace } from '../components/Clock';
import { flag, press, runningSide } from '../../core/game/clock';
import { usePremoves } from '../premovePreference';
import { playEnd, playMove, prepareSounds, soundsEnabled, setSoundsEnabled } from '../boardSounds';
import { Recording } from '../../storage/recording';
import { SaveConflict, readReview } from '../../storage/types';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { MAX_PREMOVES, playQueued, type Premove } from '../../board/premoves';
import { ChessBoard } from '../../board/ChessBoard';
import { boardStateFor } from '../../board/legal';
import type { Square } from '../../board/types';
import { automaticEnding, replay, toPgn, type GameResult, type SavedGame } from '../../core/game/model';
import { Icon } from '../components/Icon';
import { NavBar } from '../components/NavBar';
import { Sheet } from '../components/Sheet';
import { GLYPH, PromotionSheet } from '../components/PromotionSheet';
import { safeFilename, shareOrDownload } from '../files';
import { analyseDuringGame, getStore } from '../store';
import { createEngine } from '../../engine';
import { BackgroundAnalyser } from '../../core/review/background';
import { dayLabel, savedReview, OUTCOME_WORD, outcomeOf, versus } from '../summaries';
import { isComplete } from '../../core/review/analysis';
import { useBotSpeech } from '../useBotSpeech';
import { botById } from '../../bots/profiles';
import { getBotPlayer } from '../../bots/player';
import { botPortrait } from '../../bots/portraits';

type SaveState = 'saved' | 'saving' | 'failed' | 'conflict';

const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
// U+FE0E asks iOS to draw these as text, not emoji.

/** Pieces each side has taken, and the material balance, from the board in a FEN. */
function captured(fen: string) {
  const board = fen.split(' ')[0];
  const count: Record<'w' | 'b', Record<string, number>> = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of board) {
    const t = ch.toLowerCase();
    if (!(t in START)) continue;
    count[ch === t ? 'b' : 'w'][t]++;
  }
  const took = (side: 'w' | 'b') => {
    const other = side === 'w' ? 'b' : 'w';
    let text = '';
    let value = 0;
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const n = Math.max(0, START[t] - count[other][t]);
      text += GLYPH[t].repeat(n);
      value += n * VALUE[t];
    }
    return { text, value };
  };
  const w = took('w');
  const b = took('b');
  return { white: { text: w.text, lead: w.value - b.value }, black: { text: b.text, lead: b.value - w.value } };
}

export function GamePage(props: { id: string }) {
  const [game, setGame] = useState<SavedGame | null | undefined>(undefined);
  const [premoves, togglePremoves] = usePremoves();
  const [sound, setSound] = useState(soundsEnabled);
  const [analysed, setAnalysed] = useState(false);
  const writer = useRef<Recording | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  /** Ply being viewed, or null for the current position. */
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [sheet, setSheet] = useState<'finish' | 'more' | null>(null);

  useEffect(() => {
    void (async () => {
      const store = await getStore();
      const g = await store.get(props.id);
      if (g) writer.current = new Recording(g, next => store.save(next));
      setGame(g ?? null);
      if (g?.myColor === 'black') setOrientation('black');
      if (g) {
        const a = await readReview(store, g.id);
        setAnalysed(!!savedReview(a, g.moves) && isComplete(a!));
      }
    })();
  }, [props.id]);

  const chess = useMemo(() => (game ? replay(game) : new Chess()), [game]);

  // Quiet analysis while the game is played, so the review is ready soon after it ends.
  // Only for games that were still going when this screen opened; nothing is shown here.
  const analyser = useRef<BackgroundAnalyser | null>(null);
  const wasLive = useRef<boolean | null>(null);
  if (game && wasLive.current === null) wasLive.current = !game.finished;
  useEffect(() => () => analyser.current?.close(), []);
  const movesKey = game ? `${game.moves.join(' ')}${game.finished ? ' #' : ''}` : '';
  useEffect(() => {
    if (saveState !== 'saved' || !game || !wasLive.current || game.moves.length === 0 || !analyseDuringGame()) return;
    analyser.current ??= new BackgroundAnalyser({
      createEngine: () => createEngine(),
      load: async () => readReview(await getStore(), game.id),
      save: async (a) => (await getStore()).saveAnalysis(game.id, a),
      onComplete: () => setAnalysed(true),
      onError: () => undefined, // the review screen analyses again if needed
    });
    analyser.current.update(game.moves, game.finished);
  }, [movesKey, saveState]);

  // Bot games: when it is the bot's turn, it chooses a move, "thinks" for a natural moment, then plays.
  const [queue, setQueue] = useState<Premove[]>([]);
  const pending = useRef(queue);
  function updateQueue(moves: Premove[]) {
    pending.current = moves;
    setQueue(moves);
  }
  const [botThinking, setBotThinking] = useState(false);
  const [botError, setBotError] = useState('');
  const [botRetry, setBotRetry] = useState(0);
  const speech = useBotSpeech(game, saveState !== 'saved' || viewPly !== null || !!sheet || !!promotion);
  const gameRef = useRef(game);
  gameRef.current = game;
  const persistRef = useRef<(next: SavedGame) => Promise<void>>(async () => undefined);
  function timeout(current: SavedGame) {
    if (gameRef.current !== current || current.finished) return;
    updateQueue([]);
    setPromotion(null);
    setSheet(null);
    setViewPly(null);
    playEnd();
    void persistRef.current({ ...current, ...flag(replay(current)), finished: true });
  }
  useEffect(() => {
    if (!game?.clock || game.finished || saveState !== 'saved') return;
    const c = game.clock;
    const deadline = c.since + c.history.at(-1)![runningSide(c)];
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      clearTimeout(timer);
      const left = deadline - Date.now();
      if (left <= 0) timeout(game!);
      else timer = setTimeout(check, Math.min(left, 60000));
    }
    check();
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check); };
  }, [game, saveState]);

  const botTurn = saveState === 'saved' && !!game?.bot && !game.finished && game.myColor !== null && (game.moves.length % 2 === 0 ? 'white' : 'black') !== game.myColor;
  useEffect(() => {
    if (!game || !botTurn) return;
    let cancelled = false;
    const at = game.moves.length;
    setBotThinking(true);
    setBotError('');
    void (async () => {
      try {
        const started = performance.now();
        const bot = await getBotPlayer(game.bot!.id);
        const move = await bot.chooseMove({ moves: game.moves });
        const wait = move.thinkMs - (performance.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        const now = gameRef.current;
        // Only play if nothing changed meanwhile (an undo, leaving the screen).
        if (cancelled || !now || now.finished || now.moves.length !== at) return;
        const stamp = Date.now();
        const clock = now.clock && press(now.clock, stamp);
        if (clock === null) return timeout(now);
        const board = replay(now);
        const played = board.move(move.san);
        const next: SavedGame = { ...now, moves: [...now.moves, played.san] };
        if (clock) next.clock = clock;
        const queuedClock = clock && press(clock, stamp, true);
        const reply = playQueued(board, pending.current);
        if (reply && queuedClock === null) {
          playEnd();
          updateQueue([]);
          await persistRef.current({ ...next, ...flag(replay(next)), finished: true });
          return;
        }
        if (reply && queuedClock) next.clock = queuedClock;
        if (reply) next.moves.push(reply.san);
        const end = automaticEnding(board);
        updateQueue(reply && !end ? pending.current.slice(1) : []);
        if (end) Object.assign(next, { finished: true, result: end.result, termination: end.termination });
        playMove(played.san, played.color === 'w' ? 'white' : 'black', !!end && !reply);
        if (reply) playMove(reply.san, reply.color === 'w' ? 'white' : 'black', !!end, 0.1);
        if (!end) speech.onMove(board, reply ?? played);
        await persistRef.current(next);
      } catch (e) {
        if (!cancelled) updateQueue([]);
        if (!cancelled) setBotError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setBotThinking(false);
      }
    })();
    return () => {
      cancelled = true;
      setBotThinking(false);
    };
  }, [movesKey, botTurn, botRetry]);

  if (game === undefined) return <div class="screen" />;
  if (game === null)
    return (
      <div class="screen">
        <div class="empty-state">
          <h3>Game not found</h3>
          <a href="#/games">Back to your games</a>
        </div>
      </div>
    );

  persistRef.current = persist;
  async function persist(next: SavedGame) {
    gameRef.current = next;
    setGame(next);
    setSaveState('saving');
    try {
      const stored = await writer.current!.write(next);
      setGame(stored);
      setSaveState('saved');
    } catch (error) {
      updateQueue([]);
      setSaveState(error instanceof SaveConflict ? 'conflict' : 'failed');
    }
  }

  function play(from: Square, to: Square, promo?: string) {
    if (botTurn || !game || gameRef.current !== game || game.finished || saveState !== 'saved') return;
    const clock = game.clock && press(game.clock, Date.now());
    if (clock === null) return timeout(game);
    const board = replay(game!);
    const candidate = board.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
    if (!candidate) return;
    if (candidate.isPromotion() && !promo) {
      setPromotion({ from, to });
      return;
    }
    const move = board.move({ from, to, promotion: promo });
    const next: SavedGame = { ...game!, moves: [...game!.moves, move.san] };
    if (clock) next.clock = clock;
    const end = automaticEnding(board);
    if (end) Object.assign(next, { finished: true, result: end.result, termination: end.termination });
    playMove(move.san, move.color === 'w' ? 'white' : 'black', !!end);
    if (!end) speech.onMove(board, move);
    setPromotion(null);
    void persist(next);
  }

  function undo() {
    updateQueue([]);
    if (game!.moves.length === 0) return;
    setViewPly(null);
    // Against a bot, take back the bot's reply too, so it is your move again.
    let back = 1;
    if (game!.bot && game!.myColor) {
      const lastWasMine = (game!.moves.length % 2 === 1 ? 'white' : 'black') === game!.myColor;
      if (!lastWasMine && game!.moves.length >= 2) back = 2;
      if (!lastWasMine && game!.moves.length < 2) return;
    }
    const c = game!.clock;
    const clock = c && { ...c, since: Date.now(), history: c.history.slice(0, -back) };
    void persist({ ...game!, clock, moves: game!.moves.slice(0, -back), finished: false, result: '*', termination: undefined });
  }

  function finish(result: GameResult, termination: string) {
    setSheet(null);
    setViewPly(null);
    playEnd();
    void persist({ ...game!, finished: true, result, termination });
  }

  async function exportPgn() {
    setSheet(null);
    await shareOrDownload(`${safeFilename(`${game!.date}_${game!.white}_vs_${game!.black}`)}.pgn`, toPgn(game!), 'application/x-chess-pgn');
  }

  async function moveToBin() {
    if (!confirm('Move this game to the bin? You can restore it for 30 days.')) return;
    try {
      await (await getStore()).moveToBin(game!.id, game!.revision);
    } catch {
      alert('Could not move this game. Reopen it to check the latest moves.');
      return;
    }
    window.location.hash = '#/games';
  }

  const total = game.moves.length;
  const shownPly = viewPly ?? total;
  const viewing = viewPly !== null && viewPly < total;
  const shown = viewing ? replay({ moves: game.moves.slice(0, shownPly) }) : chess;
  const state = boardStateFor(shown, orientation, saveState === 'saved' && !viewing && !game.finished && !botTurn);
  const go = (ply: number) => {
    if (ply > 0 && ply <= total && ply !== shownPly) playMove(game.moves[ply - 1], ply % 2 ? 'white' : 'black');
    updateQueue([]);
    setViewPly(ply >= total ? null : Math.max(0, ply));
  };

  function guardExit(e: Event) {
    if (saveState === 'saving' || (saveState !== 'saved' && !confirm('These moves have not been saved. Leave anyway?'))) e.preventDefault();
  }

  const saveText =
    saveState === 'saved' ? (
      <span class="saved">
        <Icon name="check" size={12} stroke={2.6} /> Saved
      </span>
    ) : saveState === 'saving' ? (
      <span class="saving">Saving…</span>
    ) : (
      <span class="not-saved">Not saved</span>
    );

  async function saveCopy() {
    setSaveState('saving');
    try {
      const copy = await writer.current!.saveCopy();
      window.location.replace('#/game/' + copy.id);
    } catch { setSaveState('conflict'); }
  }

  const failedBanner = (saveState === 'failed' || saveState === 'conflict') && (
    <div class="notice warn pad" role="alert">
      {saveState === 'conflict'
        ? 'This game changed elsewhere. Save these moves separately to keep both versions.'
        : 'Moves not saved. Retry or export before leaving.'}
      <div>
        {saveState === 'failed' && <button class="text-btn" onClick={() => persist(game)}>Retry save</button>}
        <button class="text-btn" onClick={saveCopy}>Save a copy</button>
        <button class="text-btn" onClick={exportPgn}>Export PGN</button>
      </div>
    </div>
  );

  const moreSheet = sheet === 'more' && (
    <Sheet label="Game options" onClose={() => setSheet(null)}>
      <div class="head">
        <span class="ttl">{versus(game)}</span>
      </div>
      <p class="muted">
        {game.date.replace(/\./g, '-')} · {total} half-moves
      </p>
      <div class="stack">
        <button class="btn" aria-pressed={sound} onClick={() => {
          setSoundsEnabled(!sound);
          setSound(!sound);
        }}>Board sounds {sound ? 'on' : 'off'}</button>
        {game.bot && !game.finished && (
          <button class="btn" aria-pressed={premoves} onClick={togglePremoves}>
            Premoves {premoves ? 'on' : 'off'}
          </button>
        )}
        <button class="btn" onClick={exportPgn}>
          <Icon name="share" size={18} /> Export PGN
        </button>
        <button class="btn danger" disabled={saveState !== 'saved'} onClick={moveToBin}>
          Move to bin
        </button>
        <button class="btn" onClick={() => setSheet(null)}>
          Cancel
        </button>
      </div>
    </Sheet>
  );

  const botProfile = game.bot ? botById(game.bot.id) : undefined;
  const greeting = !game.finished && total < 2 ? botProfile?.hello : undefined;
  const line = viewing ? undefined : speech.line ?? greeting;
  const speechBubble = botProfile && (!game.finished || speech.custom || line) && (
    <div class="bot-hello" aria-live="polite">
      {line && (
        <>
          <div class="bot-portrait" dangerouslySetInnerHTML={{ __html: botPortrait(botProfile.id) }} />
          <div class="bubble"><span class="speech-text">{line}</span></div>
        </>
      )}
    </div>
  );

  if (game.finished) {
    const outcome = outcomeOf(game);
    const sub = [outcome === 'other' ? null : OUTCOME_WORD[outcome], game.result === '*' ? 'No result' : game.result, dayLabel(game.createdAt)]
      .filter(Boolean)
      .join(' · ');
    return (
      <div class="screen with-toolbar" onTouchEndCapture={prepareSounds} onMouseDownCapture={prepareSounds}>
        <NavBar
          left={
            <a class="icon-btn brass" href="#/games" onClick={guardExit}>
              <Icon name="back" size={22} stroke={2.2} />
              Games
            </a>
          }
          title={versus(game)}
          subtitle={sub}
          right={
            <button class="icon-btn" onClick={() => setSheet('more')} aria-label="Game options">
              <Icon name="more" size={24} />
            </button>
          }
        />
        {failedBanner}
        {speechBubble}
        <ChessBoard state={state} />
        <div class="mnav">
          <button class="icon-btn" disabled={shownPly === 0} onClick={() => go(0)} aria-label="First position">
            <Icon name="first" size={22} />
          </button>
          <button class="icon-btn" disabled={shownPly === 0} onClick={() => go(shownPly - 1)} aria-label="Previous move">
            <Icon name="back" size={22} />
          </button>
          <div class="current">{shownPly === 0 ? 'Start' : `${Math.ceil(shownPly / 2)}.${shownPly % 2 === 0 ? '..' : ''} ${game.moves[shownPly - 1]}`}</div>
          <button class="icon-btn" disabled={!viewing} onClick={() => go(shownPly + 1)} aria-label="Next move">
            <Icon name="chevron" size={22} />
          </button>
          <button class="icon-btn" disabled={!viewing} onClick={() => go(total)} aria-label="Last move">
            <Icon name="last" size={22} />
          </button>
        </div>
        <Notation moves={game.moves} current={shownPly} onSelect={go} />
        {game.termination && <p class="muted pad" style={{ marginTop: '12px' }}>{game.termination}</p>}
        <div class="toolbar">
          <div class="inner">
            <button class="text-btn" onClick={exportPgn}>
              <Icon name="share" size={20} /> Export PGN
            </button>
            {total > 0 && saveState === 'saved' && (
              <a class="btn primary" href={`#/review/${game.id}`}>
                {analysed ? 'Open review' : 'Analyse game'}
              </a>
            )}
          </div>
        </div>
        {moreSheet}
      </div>
    );
  }

  const cap = captured(shown.fen());
  const top = orientation === 'white' ? 'black' : 'white';
  const bottom = orientation;
  const nameOf = (c: 'white' | 'black') => (game.myColor === c ? 'You' : c === 'white' ? game.white : game.black);
  const playerRow = (c: 'white' | 'black') => (
    <div class="player">
      <span class={`pdot ${c}`} />
      <span class="player-name">{nameOf(c)}</span>
      <span class="captured">
        {cap[c].text}
        {cap[c].lead > 0 ? ` +${cap[c].lead}` : ''}
      </span>
      {game.clock && <ClockFace active={runningSide(game.clock) === c} base={game.clock.base}
        ms={game.clock.history.at(-1)![c]} since={game.clock.since}/>}
    </div>
  );

  return (
    <div class="screen with-toolbar live-game" onTouchEndCapture={prepareSounds} onMouseDownCapture={prepareSounds}>
      <NavBar
        left={
          <a class="icon-btn" href="#/" onClick={guardExit} aria-label="Close">
            <Icon name="close" size={22} />
          </a>
        }
        title={versus(game)}
        subtitle={
          <>
            {botThinking ? `${game.bot!.name} is thinking…` : total === 0 ? 'Ready' : `Move ${Math.floor(total / 2) + 1}`} · {saveText}
          </>
        }
        right={
          <button class="icon-btn brass" disabled={saveState !== 'saved'} onClick={() => { updateQueue([]); setSheet('finish'); }}>
            Finish
          </button>
        }
      />
      {speechBubble}
      {playerRow(top)}
      <ChessBoard state={state} onMove={(f, t) => play(f, t)}
        plan={premoves && botTurn && game.myColor && !viewing && !sheet && !botError ? {
          color: game.myColor, queue,
          add: move => {
            if (gameRef.current === game && pending.current === queue && queue.length < MAX_PREMOVES)
              updateQueue([...queue, move]);
          },
          clear: () => updateQueue([]),
        } : undefined} />
      {playerRow(bottom)}
      {failedBanner}
      {botError && (
        <p class="notice warn pad">
          {game.bot!.name} couldn't choose a move ({botError}).{' '}
          <button class="text-btn" onClick={() => setBotRetry(botRetry + 1)}>
            Try again
          </button>
        </p>
      )}
      <MoveStrip moves={game.moves} current={shownPly} onSelect={go} />
      {viewing ? (
        <div class="viewing">
          <span>Looking at an earlier position.</span>
          <button class="text-btn" onClick={() => go(total)}>
            Back to the game
          </button>
        </div>
      ) : (
        queue.length ? <div class="viewing">
          <span aria-live="polite">{queue.length === 1 ? 'Premove' : 'Premoves'} · {queue.map(m => m.from + '–' + m.to).join('  ')}</span>
          <button class="text-btn" onClick={() => updateQueue([])}>Cancel</button>
        </div> : total === 0 && <p class="muted pad" style={{ marginTop: '10px' }}>Tap a piece, then the square it moves to. Or drag it.</p>
      )}

      <div class="toolbar">
        <div class="inner">
          <button class="tool" disabled={saveState !== 'saved' || total === 0 || viewing || botThinking} onClick={undo}>
            <Icon name="undo" size={22} />
            <span>Undo</span>
          </button>
          <button class="tool" disabled={shownPly === 0} onClick={() => go(shownPly - 1)} aria-label="Previous move">
            <Icon name="back" size={22} />
            <span>Back</span>
          </button>
          <button class="tool" disabled={!viewing} onClick={() => go(shownPly + 1)} aria-label="Next move">
            <Icon name="chevron" size={22} />
            <span>Forward</span>
          </button>
          <button class="tool" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}>
            <Icon name="flip" size={22} />
            <span>Flip</span>
          </button>
          <button class="tool" onClick={() => { updateQueue([]); setSheet('more'); }}>
            <Icon name="more" size={22} />
            <span>More</span>
          </button>
        </div>
      </div>

      {promotion && <PromotionSheet onChoose={(p) => play(promotion.from, promotion.to, p)} onCancel={() => setPromotion(null)} />}
      {sheet === 'finish' && <EndGameSheet game={game} onChoose={finish} onCancel={() => setSheet(null)} />}
      {moreSheet}
    </div>
  );
}

/** One line of moves that scrolls sideways and keeps the current move in view. */
function MoveStrip(props: { moves: string[]; current: number; onSelect: (ply: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector('.current') as HTMLElement | null;
    if (el && ref.current) ref.current.scrollLeft = el.offsetLeft - ref.current.clientWidth + el.offsetWidth + 40;
    else if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth;
  }, [props.current, props.moves.length]);
  if (props.moves.length === 0) return <div class="strip"><span class="empty">No moves yet</span></div>;
  return (
    <div class="strip" ref={ref}>
      {props.moves.map((san, i) => {
        const ply = i + 1;
        return (
          <button key={ply} class={props.current === ply ? 'current' : ''} onClick={() => props.onSelect(ply)}>
            {i % 2 === 0 && <i>{i / 2 + 1}.</i>}
            {san}
          </button>
        );
      })}
    </div>
  );
}

/** All moves as flowing text, the way a scoresheet reads. `marks` adds a symbol after a move. */
export function Notation(props: { moves: string[]; current: number; onSelect: (ply: number) => void; marks?: Record<number, ComponentChildren> }) {
  if (props.moves.length === 0) return <p class="muted pad">No moves.</p>;
  return (
    <div class="notation">
      {props.moves.map((san, i) => {
        const ply = i + 1;
        return (
          <span key={ply}>
            {i % 2 === 0 && <i>{i / 2 + 1}.</i>}
            <button class={props.current === ply ? 'current' : ''} onClick={() => props.onSelect(ply)}>
              {san}
            </button>
            {props.marks?.[ply]}
          </span>
        );
      })}
    </div>
  );
}

function EndGameSheet(props: { game: SavedGame; onChoose: (r: GameResult, t: string) => void; onCancel: () => void }) {
  const { white, black } = props.game;
  const choices: Array<[GameResult, string, string]> = [
    ['0-1', `${white} resigned`, `${white} (White) resigned`],
    ['1-0', `${black} resigned`, `${black} (Black) resigned`],
    ['1/2-1/2', 'Draw agreed', 'Draw agreed'],
    ['1-0', 'White won on time', 'White won on time'],
    ['0-1', 'Black won on time', 'Black won on time'],
    ['*', 'Stopped', 'Stopped without a result'],
  ];
  return (
    <Sheet label="How did the game end?" onClose={props.onCancel}>
      <div class="head">
        <span class="ttl">How did the game end?</span>
      </div>
      <p class="muted">Checkmate, stalemate and draws by the rules are recorded automatically.</p>
      <div class="stack">
        {choices.map(([r, t, label]) => (
          <button key={label} class="btn" onClick={() => props.onChoose(r, t)}>
            {label}
          </button>
        ))}
        <button class="btn tinted" onClick={props.onCancel}>
          Keep playing
        </button>
      </div>
    </Sheet>
  );
}

