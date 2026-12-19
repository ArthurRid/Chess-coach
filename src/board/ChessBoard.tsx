import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import type { BoardState, Square } from './types';

import { MAX_PREMOVES, possible, projectedFen, type Premove } from './premoves';

const BRUSH: Record<string, string> = { best: 'green', alt: 'blue', played: 'red', threat: 'yellow' };

function toConfig(state: BoardState, onMove: (from: Square, to: Square) => void, coordinates = true, plan?: BoardProps["plan"]): Config {
  const fenBoard = state.fen.split(' ')[0];
  return {
    fen: plan ? projectedFen(fenBoard, plan.queue) : fenBoard,
    orientation: state.orientation,
    turnColor: state.fen.split(' ')[1] === 'b' ? 'black' : 'white',
    check: state.check,
    lastMove: state.lastMove as Key[] | undefined,
    viewOnly: false,
    coordinates,
    autoCastle: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: true,
      custom: new Map(plan?.queue.flatMap(({ from, to }) => [[from, 'queued'], [to, 'queued']] as const)) },
    movable: {
      free: false,
      color: plan?.color ?? state.movableColor ?? undefined,
      dests: state.dests as Map<Key, Key[]>,
      showDests: true,
      events: { after: (from, to) => onMove(from, to) },
    },
    draggable: { enabled: !!plan || state.movableColor !== null, showGhost: true },
    selectable: { enabled: true },
    premovable: {
      enabled: !!plan && plan.queue.length < MAX_PREMOVES,
      additionalPremoveRequirements: ctx => possible(ctx, state.fen.split(' ')[2]),
      events: { set: (from, to) => plan?.add({ from, to }) },
    },
    drawable: {
      enabled: false,
      visible: true,
      autoShapes: (state.arrows ?? []).map((a) => ({ orig: a.from as Key, dest: a.to as Key, brush: BRUSH[a.kind] })),
    },
  };
}

/** Where a square's top-right corner sits on the board, in percent, for overlays such as move marks. */
function cornerOf(square: Square, orientation: 'white' | 'black') {
  let file = square.charCodeAt(0) - 97;
  let rank = 8 - Number(square[1]);
  if (orientation === 'black') {
    file = 7 - file;
    rank = 7 - rank;
  }
  return { left: `${((file + (file === 7 ? 0.72 : 0.92)) / 8) * 100}%`, top: `${((rank + (rank === 0 ? 0.28 : 0.08)) / 8) * 100}%` };
}

export interface BoardProps {
  state: BoardState;
  plan?: { color: 'white' | 'black'; queue: Premove[]; add: (move: Premove) => void; clear: () => void };
  onMove?: (from: Square, to: Square) => void;
  /** Show a1-h8 labels (off for thumbnails). */
  coordinates?: boolean;
  /** Something drawn on a square's corner, e.g. the move-quality mark. */
  marker?: { square: Square; node: ComponentChildren };
  thumb?: boolean;
}

export function ChessBoard(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(props.onMove);
  onMove.current = props.onMove;

  useEffect(() => {
    if (!el.current) return;
    const board = el.current;
    api.current = Chessground(board, toConfig(props.state, (f, t) => onMove.current?.(f, t), props.coordinates ?? true, props.plan));
    // Chessground remembers where the board is on screen and only re-measures on resize or scroll. When
    // something above the board appears or disappears (a notice, the bot's hello), that memory is wrong and
    // taps land on the wrong square, so measure again at the start of every touch.
    const remeasure = () => api.current?.state.dom.bounds.clear();
    board.addEventListener('touchstart', remeasure, { capture: true, passive: true });
    board.addEventListener('mousedown', remeasure, { capture: true });
    return () => {
      board.removeEventListener('touchstart', remeasure, { capture: true });
      board.removeEventListener('mousedown', remeasure, { capture: true });
      api.current?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!api.current) return;
    const config = toConfig(props.state, (f, t) => onMove.current?.(f, t), props.coordinates ?? true, props.plan);
    api.current.cancelPremove();
    api.current.set(config);
    api.current.setAutoShapes(config.drawable?.autoShapes ?? []);
  }, [props.state, props.plan]);

  const tap = useRef<Key | undefined>(undefined);
  function clearPlan() {
    api.current?.cancelMove();
    props.plan?.clear();
  }

  return (
    <div onContextMenu={e => {
      if (props.plan) { e.preventDefault(); clearPlan(); }
    }} onPointerDown={e => {
      const board = api.current;
      tap.current = undefined;
      if (!board || !props.plan || board.state.selected) return;
      board.state.dom.bounds.clear();
      const key = board.getKeyAtDomPos([e.clientX, e.clientY]);
      if (props.plan.queue.some(m => m.to === key)) tap.current = key;
    }} onPointerUp={e => {
      if (tap.current && tap.current === api.current?.getKeyAtDomPos([e.clientX, e.clientY])) clearPlan();
      tap.current = undefined;
    }} class={`board-wrap${props.thumb ? ' mini' : ''}`}>
      <div ref={el} class="board" />
      {props.marker && (
        <div class="board-marker" style={{ ...cornerOf(props.marker.square, props.state.orientation), transform: 'translate(-50%, -50%)' }}>
          {props.marker.node}
        </div>
      )}
    </div>
  );
}
