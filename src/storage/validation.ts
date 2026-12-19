import { Chess } from 'chess.js';
import { automaticEnding, createGame, replay, type SavedGame } from '../core/game/model';
import type { StoredAnalysis } from '../core/review/analysis';

export function record(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((m) => typeof m === 'string');

// Avoid replaying an unchanged library on every tab switch. Compare the actual
// moves, since two backups can have the same id and revision but different moves.
const checked = new Map<string, string>();
function legal(id: string, moves: unknown): boolean {
  if (!strings(moves)) return false;
  const key = JSON.stringify(moves);
  if (checked.get(id) === key) return true;
  try {
    replay({ moves });
    if (checked.size >= 1000) checked.clear();
    checked.set(id, key);
    return true;
  } catch {
    return false;
  }
}

export function validGame(g: unknown): g is SavedGame {
  if (!record(g) || typeof g.id !== 'string' || !g.id.length) return false;
  return (
    typeof g.white === 'string' &&
    typeof g.black === 'string' &&
    typeof g.date === 'string' &&
    typeof g.event === 'string' &&
    (g.myColor === null || g.myColor === 'white' || g.myColor === 'black') &&
    typeof g.finished === 'boolean' &&
    (g.result === '*' || g.result === '1-0' || g.result === '0-1' || g.result === '1/2-1/2') &&
    Number.isFinite(g.createdAt) &&
    Number.isFinite(g.updatedAt) &&
    typeof g.revision === 'number' &&
    Number.isSafeInteger(g.revision) &&
    g.revision >= 0 &&
    (g.deletedAt === undefined || Number.isFinite(g.deletedAt)) &&
    (g.termination === undefined || typeof g.termination === 'string') &&
    (g.bot === undefined ||
      (record(g.bot) && typeof g.bot.id === 'string' && typeof g.bot.name === 'string' && Number.isFinite(g.bot.rating))) &&
    (g.clock === undefined || (record(g.clock) && Number.isFinite(g.clock.since) &&
      Number.isInteger(g.clock.base) && Number(g.clock.base) > 0 && Number(g.clock.base) <= 10800 &&
      Number.isInteger(g.clock.increment) && Number(g.clock.increment) >= 0 && Number(g.clock.increment) <= 60 &&
      Array.isArray(g.clock.history) && Array.isArray(g.moves) && g.clock.history.length === g.moves.length + 1 &&
      g.clock.history.every(t => record(t) && Number.isFinite(t.white) && Number.isFinite(t.black) &&
        Number(t.white) >= 0 && Number(t.black) >= 0))) &&
    legal(g.id, g.moves)
  );
}

function score(x: unknown): boolean {
  return (
    record(x) &&
    (x.kind === 'mateGiven' || (x.kind === 'mate' && Number.isFinite(x.mate)) || (x.kind === 'cp' && Number.isFinite(x.cp)))
  );
}

function lines(x: unknown): boolean {
  return (
    Array.isArray(x) &&
    x.every((l) => record(l) && score(l.score) && strings(l.pv) && l.pv.every((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)))
  );
}

export function validAnalysis(id: string, a: unknown): a is StoredAnalysis {
  return (
    record(a) &&
    Number.isInteger(a.version) &&
    typeof a.engineId === 'string' &&
    Number.isFinite(a.startedAt) &&
    (a.completedAt === undefined || Number.isFinite(a.completedAt)) &&
    record(a.settings) &&
    Number.isFinite(a.settings.nodes) &&
    Number.isFinite(a.settings.multiPv) &&
    (a.settings.alternatives === undefined || Number.isFinite(a.settings.alternatives)) &&
    strings(a.moves) &&
    Array.isArray(a.positions) &&
    a.positions.length === a.moves.length + 1 &&
    a.positions.every(
      (p) =>
        p === null ||
        (record(p) &&
          Number.isFinite(p.depth) &&
          score(p.score) &&
          lines(p.lines) &&
          (p.alternatives === undefined || lines(p.alternatives))),
    ) &&
    legal(id, a.moves)
  );
}

// Older opaque engine exports are preserved, but never passed to the review UI.
export function backupAnalysis(id: string, a: unknown): boolean {
  return (
    validAnalysis(id, a) ||
    (record(a) && !('version' in a) && !('positions' in a) && typeof a.engine === 'string' && Array.isArray(a.evals))
  );
}

/** Never skip a bad move and guess what the following position was. */
export function playableCopy(raw: unknown): SavedGame | undefined {
  if (!record(raw) || !Array.isArray(raw.moves)) return;
  const board = new Chess();
  const copy = createGame({
    white: typeof raw.white === 'string' ? raw.white : 'White',
    black: typeof raw.black === 'string' ? raw.black : 'Black',
    myColor: raw.myColor === 'white' || raw.myColor === 'black' ? raw.myColor : null,
  });
  for (const move of raw.moves) {
    if (typeof move !== 'string') break;
    try {
      copy.moves.push(board.move(move).san);
    } catch {
      break;
    }
  }
  if (!copy.moves.length) return;
  if (typeof raw.date === 'string') copy.date = raw.date;
  copy.event = 'Recovered game';
  const end = automaticEnding(board);
  return end ? { ...copy, ...end, finished: true } : copy;
}
