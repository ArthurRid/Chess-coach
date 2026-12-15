import { useEffect, useMemo, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { ChessBoard } from '../../board/ChessBoard';
import { boardStateFor } from '../../board/legal';
import type { Square } from '../../board/types';
import { automaticEnding, replay, toPgn, type GameResult, type SavedGame } from '../../core/game/model';
import { safeFilename, shareOrDownload } from '../files';
import { getStore } from '../store';

type SaveState = 'saved' | 'saving' | 'failed';

export function GamePage(props: { id: string }) {
  const [game, setGame] = useState<SavedGame | null | undefined>(undefined);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  /** Ply being viewed, or null for the current position. */
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    void getStore()
      .then((s) => s.get(props.id))
      .then((g) => {
        setGame(g ?? null);
        if (g?.myColor === 'black') setOrientation('black');
      });
  }, [props.id]);

  const chess = useMemo(() => (game ? replay(game) : new Chess()), [game]);

  if (game === undefined) return <section class="card">Loading…</section>;
  if (game === null)
    return (
      <section class="card">
        <p>This game could not be found.</p>
        <a href="#/">Back to your games</a>
      </section>
    );

  async function persist(next: SavedGame) {
    setGame(next);
    setSaveState('saving');
    try {
      const stored = await (await getStore()).save(next);
      setGame(stored);
      setSaveState('saved');
    } catch {
      setSaveState('failed');
    }
  }

  function play(from: Square, to: Square, promo?: string) {
    const board = replay(game!);
    const candidate = board.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
    if (!candidate) return;
    if (candidate.isPromotion() && !promo) {
      setPromotion({ from, to });
      return;
    }
    const move = board.move({ from, to, promotion: promo });
    const next: SavedGame = { ...game!, moves: [...game!.moves, move.san] };
    const end = automaticEnding(board);
    if (end) Object.assign(next, { finished: true, result: end.result, termination: end.termination });
    setPromotion(null);
    void persist(next);
  }

  function undo() {
    if (game!.moves.length === 0) return;
    void persist({ ...game!, moves: game!.moves.slice(0, -1), finished: false, result: '*', termination: undefined });
  }

  function finish(result: GameResult, termination: string) {
    setEnding(false);
    void persist({ ...game!, finished: true, result, termination });
  }

  async function exportPgn() {
    await shareOrDownload(`${safeFilename(`${game!.date}_${game!.white}_vs_${game!.black}`)}.pgn`, toPgn(game!), 'application/x-chess-pgn');
  }

  async function moveToBin() {
    if (!confirm('Move this game to the bin? You can restore it for 30 days.')) return;
    await (await getStore()).moveToBin(game!.id);
    window.location.hash = '#/';
  }

  const total = game.moves.length;
  const shownPly = viewPly ?? total;
  const viewing = viewPly !== null && viewPly < total;
  const shown = viewing ? replay({ moves: game.moves.slice(0, shownPly) }) : chess;
  const state = boardStateFor(shown, orientation, !viewing && !game.finished);

  return (
    <>
      <section class="card game-head">
        <div>
          <strong>{game.white}</strong> vs <strong>{game.black}</strong>
          <div class="muted">
            {game.finished ? `${game.result}${game.termination ? ` · ${game.termination}` : ''}` : chess.turn() === 'w' ? 'White to move' : 'Black to move'}
          </div>
        </div>
        <SaveBadge state={saveState} />
      </section>

      {saveState === 'failed' && (
        <p class="error card">
          The last move could not be saved. Don't close the app: tap "Export PGN" now so nothing is lost.
        </p>
      )}

      <ChessBoard state={state} onMove={(f, t) => play(f, t)} />

      {promotion && (
        <div class="card promotion">
          <span>Promote to:</span>
          {(
            [
              ['q', 'Queen'],
              ['r', 'Rook'],
              ['b', 'Bishop'],
              ['n', 'Knight'],
            ] as const
          ).map(([p, label]) => (
            <button key={p} class="button" onClick={() => play(promotion.from, promotion.to, p)}>
              {label}
            </button>
          ))}
          <button class="button" onClick={() => setPromotion(null)}>
            Cancel
          </button>
        </div>
      )}

      <div class="nav-row">
        <button class="button" disabled={shownPly === 0} onClick={() => setViewPly(0)} aria-label="First position">
          |◀
        </button>
        <button class="button" disabled={shownPly === 0} onClick={() => setViewPly(shownPly - 1)} aria-label="Previous move">
          ◀
        </button>
        <button class="button" disabled={!viewing} onClick={() => setViewPly(shownPly + 1 >= total ? null : shownPly + 1)} aria-label="Next move">
          ▶
        </button>
        <button class="button" disabled={!viewing} onClick={() => setViewPly(null)} aria-label="Current position">
          ▶|
        </button>
        <button class="button" onClick={() => setOrientation(orientation === 'white' ? 'black' : 'white')}>
          Flip
        </button>
      </div>
      {viewing && <p class="notice">Looking at an earlier position. Tap ▶| to go back and keep playing.</p>}

      <section class="card">
        <MoveList moves={game.moves} current={shownPly} onSelect={(ply) => setViewPly(ply >= total ? null : ply)} />
      </section>

      <section class="card">
        {ending ? (
          <EndGameChoices game={game} onChoose={finish} onCancel={() => setEnding(false)} />
        ) : (
          <div class="button-row">
            {game.finished ? (
              <a class="button primary" href={`#/review/${game.id}`}>
                Review this game
              </a>
            ) : (
              <button class="button primary" onClick={() => setEnding(true)}>
                End game
              </button>
            )}
            <button class="button" disabled={total === 0 || viewing} onClick={undo}>
              Undo last move
            </button>
            <button class="button" onClick={exportPgn}>
              Export PGN
            </button>
            <button class="button" onClick={moveToBin}>
              Delete
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function SaveBadge(props: { state: SaveState }) {
  const text = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved' }[props.state];
  return <span class={`badge ${props.state}`}>{text}</span>;
}

export function MoveList(props: { moves: string[]; current: number; onSelect: (ply: number) => void; marks?: Record<number, string> }) {
  if (props.moves.length === 0) return <p class="muted">No moves yet. Make the first move on the board.</p>;
  const rows: Array<[number, string, string | undefined]> = [];
  for (let i = 0; i < props.moves.length; i += 2) rows.push([i / 2 + 1, props.moves[i], props.moves[i + 1]]);
  const cell = (ply: number, san: string | undefined) =>
    san ? (
      <button class={`move ${props.current === ply ? 'current' : ''}`} onClick={() => props.onSelect(ply)}>
        {san}
        {props.marks?.[ply] ?? ''}
      </button>
    ) : (
      <span />
    );
  return (
    <ol class="moves">
      {rows.map(([n, w, b]) => (
        <li key={n}>
          <span class="num">{n}.</span>
          {cell(2 * n - 1, w)}
          {cell(2 * n, b)}
        </li>
      ))}
    </ol>
  );
}

function EndGameChoices(props: { game: SavedGame; onChoose: (r: GameResult, t: string) => void; onCancel: () => void }) {
  const { white, black } = props.game;
  return (
    <div>
      <p>How did the game end?</p>
      <div class="button-row vertical">
        <button class="button" onClick={() => props.onChoose('0-1', `${white} resigned`)}>
          {white} (White) resigned
        </button>
        <button class="button" onClick={() => props.onChoose('1-0', `${black} resigned`)}>
          {black} (Black) resigned
        </button>
        <button class="button" onClick={() => props.onChoose('1/2-1/2', 'Draw agreed')}>
          Draw agreed
        </button>
        <button class="button" onClick={() => props.onChoose('1-0', 'White won on time')}>
          White won on time
        </button>
        <button class="button" onClick={() => props.onChoose('0-1', 'Black won on time')}>
          Black won on time
        </button>
        <button class="button" onClick={() => props.onChoose('*', 'Stopped')}>
          Stopped without a result
        </button>
        <button class="button" onClick={props.onCancel}>
          Keep playing
        </button>
      </div>
    </div>
  );
}
