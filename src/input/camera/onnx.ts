/** Loads ONNX Runtime Web once (WebAssembly, one thread: GitHub Pages cannot enable shared memory for threads). */
type Ort = typeof import('onnxruntime-web/wasm');

let ortPromise: Promise<Ort> | null = null;

export function assetUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

export function loadOrt(): Promise<Ort> {
  ortPromise ??= import('onnxruntime-web/wasm')
    .then((ort) => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = { wasm: assetUrl('ort/ort-wasm-simd-threaded.wasm') };
      return ort;
    })
    .catch((e) => {
      ortPromise = null;
      throw e;
    });
  return ortPromise;
}
