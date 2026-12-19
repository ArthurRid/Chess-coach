import type { Chess } from 'chess.js';
import type { PlayerColor, SavedGame } from './model';

export type Control = { base: number; increment: number };
type Times = Record<PlayerColor, number>;
export type Clock = Control & { since: number; history: Times[] };

export function startClock(control: Control, since: number): Clock {
  const ms = control.base * 1000;
  return { ...control, since, history: [{ white: ms, black: ms }] };
}

export function runningSide(clock: Clock): PlayerColor {
  return clock.history.length % 2 ? 'white' : 'black';
}

export function balance(clock: Clock, now: number): Times {
  const times = clock.history.at(-1)!;
  const side = runningSide(clock);
  return { ...times, [side]: Math.max(0, times[side] - Math.max(0, now - clock.since)) };
}

// Check the deadline before awarding the increment. A queued move costs 100 ms.
export function press(clock: Clock, now: number, queued = false): Clock | null {
  const side = runningSide(clock);
  const times = balance(clock, queued ? clock.since + 100 : now);
  if (!times[side]) return null;
  times[side] += clock.increment * 1000;
  return { ...clock, since: now, history: [...clock.history, times] };
}

export function flag(board: Chess): Pick<SavedGame, 'result' | 'termination'> {
  const white = board.turn() === 'w';
  const pieces = board.board().flat().filter(p => p && p.color !== board.turn() && p.type !== 'k');
  const draw = !pieces.length || (pieces.length === 1 && ['b', 'n'].includes(pieces[0]!.type));
  return {
    result: draw ? '1/2-1/2' : white ? '0-1' : '1-0',
    termination: draw ? 'Timeout vs insufficient material' : 'Timeout',
  };
}

export function digits(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  if (ms < 10000) return '0:0' + (Math.floor(ms / 100) / 10).toFixed(1);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function controlLabel({base, increment}: Control) {
  if (!base) return 'Unlimited';
  const min = Math.floor(base / 60);
  const time = base % 60 ? min + ':' + String(base % 60).padStart(2, '0') : String(min);
  return increment ? time + ' + ' + increment : time + (base % 60 ? '' : ' min');
}
