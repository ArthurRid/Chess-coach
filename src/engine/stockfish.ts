/** Stockfish 19 (full or lite build, single-threaded) running in a Web Worker. */
import type { Engine, EngineInfo, EngineResult, SearchLimits } from './types';
import { LineCollector, parseBestMove, parseInfo } from './uci';
import type { EngineBuild } from './index';

const CACHE_NAME = 'chess-coach-engine';
/** Loading the full engine can take a while on a slow connection; give up after this. */
const LOAD_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * The engine's WebAssembly file, kept in the phone's cache storage so the large
 * full build is only downloaded once. Returns a URL the worker can load it from.
 */
async function wasmUrl(url: string, onDownload?: (loaded: number, total: number) => void): Promise<{ url: string; revoke: () => void }> {
  if (typeof caches === 'undefined') return { url, revoke: () => undefined };
  const cache = await caches.open(CACHE_NAME);
  let response = await cache.match(url);
  if (!response) {
    const fresh = await fetch(url);
    if (!fresh.ok || !fresh.body) throw new Error(`Could not download the engine (${fresh.status}).`);
    const total = Number(fresh.headers.get('content-length') ?? 0);
    const reader = fresh.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onDownload?.(loaded, total);
    }
    response = new Response(new Blob(chunks as BlobPart[], { type: 'application/wasm' }));
    await cache.put(url, response.clone());
    // Remove older engine versions.
    for (const key of await cache.keys()) if (key.url !== new URL(url, location.href).href && !key.url.includes('lite')) await cache.delete(key);
  }
  const blobUrl = URL.createObjectURL(await response.blob());
  return { url: blobUrl, revoke: () => URL.revokeObjectURL(blobUrl) };
}

interface Pending {
  collector: LineCollector;
  resolve: (result: EngineResult) => void;
  onUpdate?: (partial: EngineResult) => void;
  startedAt: number;
}

export class StockfishEngine implements Engine {
  readonly info: EngineInfo;
  private worker: Worker;
  private ready: Promise<void>;
  private pending: Pending | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(line: string) => void>();

  private constructor(build: EngineBuild, baseUrl: string, wasm?: string) {
    this.info = { name: build.name, id: build.id };
    const script = new URL(build.script, baseUrl).href;
    // Stockfish.js reads the location of its .wasm file from the part after "#".
    this.worker = new Worker(wasm ? `${script}#${encodeURIComponent(wasm)}` : script);
    this.worker.onmessage = (event: MessageEvent) => {
      if (typeof event.data === 'string') this.onLine(event.data);
    };
    const failed = new Promise<never>((_, reject) => {
      this.worker.onerror = (event) => reject(new Error(event.message || 'The engine stopped while loading.'));
      setTimeout(() => reject(new Error('The engine took too long to load.')), LOAD_TIMEOUT_MS);
    });
    this.ready = Promise.race([this.handshake(), failed]);
  }

  /** Creates the engine and waits until it has loaded and answered "readyok". Throws if it cannot load. */
  static async create(
    build: EngineBuild,
    onDownload?: (loaded: number, total: number) => void,
    baseUrl: string = document.baseURI,
    /** Called once the file is on the phone, just before the engine starts (the memory-hungry part). */
    onStarting?: () => void,
  ): Promise<StockfishEngine> {
    const wasm = build.flavor === 'full' ? await wasmUrl(new URL(build.wasm, baseUrl).href, onDownload) : null;
    onStarting?.();
    const engine = new StockfishEngine(build, baseUrl, wasm?.url);
    try {
      await engine.ready;
    } catch (e) {
      engine.dispose();
      throw e;
    } finally {
      wasm?.revoke();
    }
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
