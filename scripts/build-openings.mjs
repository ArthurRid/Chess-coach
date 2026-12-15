// Builds src/core/openings/openings.json from the Lichess chess-openings TSV files (CC0).
// Usage: node scripts/build-openings.mjs <folder with a.tsv ... e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { positionKey } from '../src/core/openings/key.js';

const folder = process.argv[2];
const entries = {};
for (const letter of ['a', 'b', 'c', 'd', 'e']) {
  const lines = readFileSync(join(folder, `${letter}.tsv`), 'utf8').trim().split('\n').slice(1);
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    entries[positionKey(chess.fen())] = [eco, name];
  }
}
writeFileSync(join(import.meta.dirname, '..', 'src', 'core', 'openings', 'openings.json'), JSON.stringify(entries));
console.log(`${Object.keys(entries).length} opening positions`);
