// Copies the Stockfish single-threaded engines (full and lite) into public/engine so Vite serves it as-is.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'stockfish', 'bin');
const to = join(root, 'public', 'engine');
mkdirSync(to, { recursive: true });
for (const file of ['stockfish-19-single.js', 'stockfish-19-single.wasm', 'stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(from, file), join(to, file));
}
copyFileSync(join(root, 'node_modules', 'stockfish', 'Copying.txt'), join(to, 'COPYING.txt'));
console.log('Copied Stockfish engines to public/engine');
