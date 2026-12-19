import { Chess } from 'chess.js';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ChessBoard } from '../../board/ChessBoard';
import { boardStateFor } from '../../board/legal';
import { playQueued, type Premove } from '../../board/premoves';
import { createGame, type PlayerColor as Side } from '../../core/game/model';
import { other, remaining, turn, type Match } from '../../online/match';
import type { useRoom } from '../../online/useRoom';
import { BackgroundAnalyser } from '../../core/review/background';
import { createEngine } from '../../engine';
import { readReview } from '../../storage/types';
import { PromotionSheet } from '../components/PromotionSheet';
import { analyseDuringGame, getStore } from '../store';
import { playStart, playMove, playEnd } from '../boardSounds';
import { usePremoves } from '../premovePreference';
import { NavBar } from '../components/NavBar';
import { Icon } from '../components/Icon';

type Room = ReturnType<typeof useRoom>;
type Snapshot = NonNullable<Room['state']>;
function Player({ snap, side }: { snap: Snapshot; side: Side }) {
  const s = snap.game;
  const [, update] = useState(0);
  const active = s.result === '*' && turn(s) === side;
  useEffect(() => {
    if (!active || !s.base) return;
    const timer = setInterval(() => update((n) => n + 1), 150);
    return () => clearInterval(timer);
  }, [active, s.base]);
  const left = remaining(s, side, snap.now + Date.now() - snap.received);
  const sec = Math.ceil(left / 1000);
  return (
    <div class="duel-player">
      <span class={'duel-pawn ' + side}>♟︎</span>
      <b>{s.names[side]}</b>
      <time class={active ? 'running' : ''}>
        {!s.base
          ? '∞'
          : left < 10000
            ? (left / 1000).toFixed(1)
            : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}
      </time>
    </div>
  );
}
async function archive(id: string, s: Match, side: Side) {
  const store = await getStore();
  if (await store.get(id)) return;
  const game = createGame({ ...s.names, myColor: side, now: s.started });
  await store.save({
    ...game,
    id,
    event: 'Private online game',
    moves: s.moves,
    finished: true,
    result: s.result,
    termination: s.termination,
  });
}
export function LiveBoard({ id, room }: { id: string; room: Room }) {
  const snap = room.state!;
  return <Round key={snap.game.round} id={id} room={room} snap={snap} />;
}
function Round({ id, room, snap }: { id: string; room: Room; snap: Snapshot }) {
  const { game: s, side } = snap;
  const { pending, online, send } = room;
  const active = s.result === '*';
  const mine = turn(s) === side;
  const ready = online && !pending;
  const board = useMemo(() => new Chess(s.fen), [snap.version]);
  const [queue, setQueue] = useState<Premove[]>([]);
  const [premoves, toggle] = usePremoves();
  const [promotion, promote] = useState('');
  const [confirm, ask] = useState('');
  const [saved, save] = useState('');
  const [analysis, progress] = useState('');
  const [retry, again] = useState(0);
  const prev = useRef<Match | undefined>(undefined);
  const gameId = 'g-online-' + id + '-' + s.round;
  useEffect(() => {
    const last = prev.current;
    if (!last && active && !s.moves.length) playStart();
    else if (last && s.moves.length > last.moves.length) playMove(s.moves.at(-1)!, other(turn(s)), !active);
    else if (last?.result === '*' && !active) playEnd();
    prev.current = s;
    if (!active) {
      setQueue([]);
      ask('');
      promote('');
    }
  }, [snap.version]);
  useEffect(() => {
    if (active) return;
    archive(gameId, s, side).then(
      () => save('saved'),
      () => save('error'),
    );
  }, [active, retry]);
  useEffect(() => {
    if (!online || snap.error) {
      setQueue([]);
      promote('');
      return;
    }
    if (!active || !ready || !mine || !queue.length) return;
    const reply = playQueued(new Chess(s.fen), queue);
    setQueue(reply ? queue.slice(1) : []);
    if (reply) send('move', { move: reply.lan });
  }, [online, snap.version, pending, snap.error]);
  // Only run Stockfish after the room has a final result.
  useEffect(() => {
    if (saved !== 'saved' || !s.moves.length || !analyseDuringGame()) return;
    progress('Analysing game…');
    const analyser = new BackgroundAnalyser({
      createEngine: () => createEngine(),
      load: async () => readReview(await getStore(), gameId),
      save: async (a) => (await getStore()).saveAnalysis(gameId, a),
      onComplete: () => progress('Review ready'),
      onError: () => progress(''),
    });
    analyser.update(s.moves, true);
    return () => analyser.close();
  }, [saved]);
  function move(from: string, to: string) {
    if (!active || !ready || !mine) return;
    const candidate = board.moves({ verbose: true }).find((m) => m.from === from && m.to === to);
    if (!candidate) return;
    if (candidate.isPromotion()) promote(from + to);
    else send('move', { move: from + to });
  }
  const state = useMemo(
    () => ({ ...boardStateFor(board, side, active && ready && mine && !promotion), lastMove: s.lastMove }),
    [board, ready, promotion],
  );
  const plan = useMemo(
    () =>
      active && ready && !mine && premoves
        ? { color: side, queue, add: (p: Premove) => setQueue((q) => [...q, p]), clear: () => setQueue([]) }
        : undefined,
    [active, ready, mine, premoves, queue, side],
  );
  const status = !online
    ? 'Reconnecting…'
    : !active
      ? s.termination
      : !snap.opponent
        ? 'Opponent disconnected'
        : mine
          ? 'Your turn'
          : 'Waiting for ' + s.names[other(side)];
  const won = (s.result === '1-0') === (side === 'white');
  return (
    <>
      <NavBar
        title={active ? 'Private game' : s.result === '1/2-1/2' ? 'Draw' : won ? 'You won' : 'You lost'}
        subtitle={status}
        left={
          <a class="icon-btn brass" href="#/friend" aria-label="Leave board">
            <Icon name="back" />
          </a>
        }
        right={<span class="duel-control">{s.base ? s.base / 60 + ' + ' + s.increment : '∞'}</span>}
      />
      <Player snap={snap} side={other(side)} />
      <ChessBoard state={state} plan={plan} onMove={move} />
      <Player snap={snap} side={side} />
      <div class="duel-tools">
        <div class="duel-history">
          {s.moves.length
            ? s.moves.slice(-6).map((m, i) => {
                const ply = Math.max(0, s.moves.length - 6) + i;
                return (
                  <span key={ply}>
                    {ply % 2 === 0 && <small>{ply / 2 + 1}. </small>}
                    {m}
                  </span>
                );
              })
            : 'White moves first'}
        </div>
        {snap.error && <p role="alert">{snap.error}</p>}
        {!active ? (
          <>
            {analysis && <small>{analysis}</small>}
            <div class="duel-actions">
              {saved === 'saved' && s.moves.length > 0 && (
                <a class="btn" href={'#/review/' + gameId}>
                  Review game
                </a>
              )}
              <button class="btn primary" disabled={!ready || s.rematch === side} onClick={() => send('rematch')}>
                {s.rematch === side ? 'Rematch sent' : s.rematch ? 'Accept rematch' : 'Rematch'}
              </button>
            </div>
            {saved === 'error' && (
              <button class="text-btn" onClick={() => again(retry + 1)}>
                Save failed · Retry
              </button>
            )}
            <a class="text-btn" href="#/new">
              Back to Play
            </a>
          </>
        ) : promotion ? (
          <PromotionSheet
            onCancel={() => promote('')}
            onChoose={(piece) => {
              send('move', { move: promotion + piece });
              promote('');
            }}
          />
        ) : s.offer === other(side) ? (
          <>
            <b>Draw offered</b>
            <div class="duel-actions">
              <button class="btn" disabled={!ready} onClick={() => send('decline')}>
                Decline
              </button>
              <button class="btn primary" disabled={!ready} onClick={() => send('accept')}>
                Accept draw
              </button>
            </div>
          </>
        ) : confirm ? (
          <div class="duel-actions">
            <button class="btn" onClick={() => ask('')}>
              Cancel
            </button>
            <button
              class="btn danger"
              disabled={!ready}
              onClick={() => {
                send(confirm);
                ask('');
              }}
            >
              {confirm === 'resign' ? 'Confirm resignation' : 'Send draw offer'}
            </button>
          </div>
        ) : (
          <>
            <div class="duel-actions">
              <button class="btn" disabled={!ready || !!s.offer} onClick={() => ask('offer')}>
                {s.offer ? 'Draw offered' : 'Offer draw'}
              </button>
              <button class="btn" disabled={!ready} onClick={() => ask('resign')}>
                Resign
              </button>
            </div>
            {queue.length ? (
              <button class="text-btn" onClick={() => setQueue([])}>
                Clear premoves ({queue.length})
              </button>
            ) : (
              <button class="text-btn" onClick={toggle}>
                Premoves {premoves ? 'on' : 'off'}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
