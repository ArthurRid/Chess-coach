import { useEffect, useRef } from 'preact/hooks';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import type { BoardState, Square } from './types';

const BRUSH: Record<string, string> = { best: 'green', alt: 'blue', played: 'red', threat: 'yellow' };

function toConfig(state: BoardState, onMove: (from: Square, to: Square) => void): Config {
  const fenBoard = state.fen.split(' ')[0];
  return {
    fen: fenBoard,
    orientation: state.orientation,
    turnColor: state.fen.split(' ')[1] === 'b' ? 'black' : 'white',
    check: state.check,
    lastMove: state.lastMove as Key[] | undefined,
    viewOnly: false,
    coordinates: true,
    autoCastle: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: true },
    movable: {
      free: false,
      color: state.movableColor ?? undefined,
      dests: state.dests as Map<Key, Key[]>,
      showDests: true,
      events: { after: (from, to) => onMove(from, to) },
    },
    draggable: { enabled: state.movableColor !== null, showGhost: true },
    selectable: { enabled: true },
    premovable: { enabled: false },
    drawable: {
      enabled: false,
      visible: true,
      autoShapes: (state.arrows ?? []).map((a) => ({ orig: a.from as Key, dest: a.to as Key, brush: BRUSH[a.kind] })),
    },
  };
}

export function ChessBoard(props: { state: BoardState; onMove?: (from: Square, to: Square) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(props.onMove);
  onMove.current = props.onMove;

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, toConfig(props.state, (f, t) => onMove.current?.(f, t)));
    return () => api.current?.destroy();
  }, []);

  useEffect(() => {
    if (!api.current) return;
    const config = toConfig(props.state, (f, t) => onMove.current?.(f, t));
    api.current.set(config);
    api.current.setAutoShapes(config.drawable?.autoShapes ?? []);
  }, [props.state]);

  return (
    <div class="board-wrap">
      <div ref={el} class="board" />
    </div>
  );
}
