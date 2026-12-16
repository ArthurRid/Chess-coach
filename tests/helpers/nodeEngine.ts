/** The real Stockfish lite engine running in Node, behind the same Engine interface, for tests. */
import { createRequire } from 'node:module';
import type { Engine, EngineResult, SearchLimits } from '../../src/engine/types';
import { LineCollector, parseBestMove, parseInfo } from '../../src/engine/uci';

const require = createRequire(import.meta.url);

/** STOCKFISH_FLAVOR=full uses the full 99 MB build (as on the phone); default is lite, which is faster for tests. */
export function nodeStockfish(flavor: 'full' | 'lite' = process.env.STOCKFISH_FLAVOR === 'full' ? 'full' : 'lite'): Engine {
  let onLine: (line: string) => void = () => undefined;
  const sf = require('stockfish')(flavor === 'full' ? 'single' : 'lite-single', (line: string) => onLine(line));
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };
  const waitFor = (cmd: string[], match: (l: string) => boolean) =>
    new Promise<void>((resolve) => {
      onLine = (l) => {
        if (match(l)) resolve();
      };
      for (const c of cmd) sf.processCommand(c);
    });
  const ready = waitFor(['uci'], (l) => l === 'uciok');
  return {
    info: flavor === 'full'
      ? { name: 'Stockfish 19 (Node)', id: 'stockfish-19.0.2-single' }
      : { name: 'Stockfish 19 lite (Node)', id: 'stockfish-19.0.2-lite-single' },
    newGame: () => enqueue(async () => { await ready; await waitFor(['ucinewgame', 'isready'], (l) => l === 'readyok'); }),
    analyse: (fen: string, limits: SearchLimits) =>
      enqueue(async () => {
        await ready;
        const c = new LineCollector();
        const started = Date.now();
        return new Promise<EngineResult>((resolve) => {
          onLine = (l) => {
            const info = parseInfo(l);
            if (info) return c.push(info);
            const best = parseBestMove(l);
            if (best !== undefined)
              resolve({ lines: c.result(), bestMove: best, depth: c.depth, nodes: c.nodes, nps: c.nps, timeMs: Date.now() - started });
          };
          sf.processCommand(`setoption name MultiPV value ${limits.multiPv ?? 1}`);
          sf.processCommand(`position fen ${fen}`);
          sf.processCommand(`go nodes ${limits.nodes ?? 100000}`);
        });
      }),
    stop: () => sf.processCommand('stop'),
    dispose: () => sf.terminate(),
  };
}
