/** Stockfish 19 "lite, single-threaded" running in a Web Worker. */
import type { Engine, EngineInfo, EngineResult, SearchLimits } from './types';
import { LineCollector, parseBestMove, parseInfo } from './uci';
import { ENGINE_ID } from './index';

const ENGINE_FILE = 'engine/stockfish-19-lite-single.js';

interface Pending {
  collector: LineCollector;
  resolve: (result: EngineResult) => void;
  onUpdate?: (partial: EngineResult) => void;
  startedAt: number;
}

export class StockfishEngine implements Engine {
  readonly info: EngineInfo = { name: 'Stockfish 19 lite', id: ENGINE_ID };
  private worker: Worker;
  private ready: Promise<void>;
  private pending: Pending | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(line: string) => void>();

  private constructor(baseUrl: string) {
    this.worker = new Worker(new URL(ENGINE_FILE, baseUrl).href);
    this.worker.onmessage = (event: MessageEvent) => this.onLine(String(event.data));
    this.ready = this.handshake();
  }

  /** Creates the engine and waits until it has loaded and answered "readyok". */
  static async create(baseUrl: string = document.baseURI): Promise<StockfishEngine> {
    const engine = new StockfishEngine(baseUrl);
    await engine.ready;
    return engine;
  }

  private send(command: string): void {
    this.worker.postMessage(command);
  }

  private waitFor(predicate: (line: string) => boolean): Promise<string> {
    return new Promise((resolve) => {
      const listener = (line: string) => {
        if (predicate(line)) {
          this.listeners.delete(listener);
          resolve(line);
        }
      };
      this.listeners.add(listener);
    });
  }

  private async handshake(): Promise<void> {
    const uciOk = this.waitFor((l) => l === 'uciok');
    this.send('uci');
    await uciOk;
    this.send('setoption name Hash value 32');
    const readyOk = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await readyOk;
  }

  private onLine(line: string): void {
    for (const listener of [...this.listeners]) listener(line);
    const pending = this.pending;
    if (!pending) return;
    const info = parseInfo(line);
    if (info) {
      pending.collector.push(info);
      pending.onUpdate?.(this.snapshot(pending, null));
      return;
    }
    const best = parseBestMove(line);
    if (best !== undefined) {
      this.pending = null;
      pending.resolve(this.snapshot(pending, best));
    }
  }

  private snapshot(pending: Pending, bestMove: string | null): EngineResult {
    const c = pending.collector;
    const lines = c.result();
    return {
      lines,
      bestMove: bestMove ?? lines[0]?.pv[0] ?? null,
      depth: c.depth,
      nodes: c.nodes,
      nps: c.nps,
      timeMs: c.timeMs || Math.round(performance.now() - pending.startedAt),
    };
  }

  analyse(fen: string, limits: SearchLimits, onUpdate?: (partial: EngineResult) => void): Promise<EngineResult> {
    // Searches run one at a time, in the order they were asked for.
    const run = async () => {
      await this.ready;
      const result = new Promise<EngineResult>((resolve) => {
        this.pending = { collector: new LineCollector(), resolve, onUpdate, startedAt: performance.now() };
      });
      this.send(`setoption name MultiPV value ${limits.multiPv ?? 1}`);
      this.send(`position fen ${fen}`);
      const parts = ['go'];
      if (limits.nodes) parts.push('nodes', String(limits.nodes));
      if (limits.depth) parts.push('depth', String(limits.depth));
      if (limits.movetimeMs) parts.push('movetime', String(limits.movetimeMs));
      if (parts.length === 1) parts.push('depth', '18');
      this.send(parts.join(' '));
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  newGame(): Promise<void> {
    const run = async () => {
      await this.ready;
      const readyOk = this.waitFor((l) => l === 'readyok');
      this.send('ucinewgame');
      this.send('isready');
      await readyOk;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  stop(): void {
    this.send('stop');
  }

  dispose(): void {
    this.worker.terminate();
  }
}
