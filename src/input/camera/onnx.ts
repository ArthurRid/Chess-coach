// Bundle the JS loader with the page. A tab left open through a deploy must
// not request a retired, hashed JS chunk on its first bot move or camera use.
import * as ort from 'onnxruntime-web/wasm';

export function assetUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

// The WASM binary and model still load on demand, when a session is created.
let configured = false;
export async function loadOrt(): Promise<typeof ort> {
  if (!configured) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: assetUrl('ort/ort-wasm-simd-threaded.wasm') };
    configured = true;
  }
  return ort;
}
