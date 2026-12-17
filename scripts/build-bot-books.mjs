// Builds src/bots/books.json, each bot's favourite openings, from the Lichess chess-openings TSV files (CC0).
// Usage: node scripts/build-bot-books.mjs <folder with a.tsv ... e.tsv>
// A bot follows a line while the game matches it; after that the human-move model takes over.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';

/** Opening names (start of the Lichess name) each bot likes, by the colour it plays. */
const TASTES = {
  benny: {
    white: ["King's Pawn Game: Wayward Queen Attack", "King's Pawn Game: Napoleon Attack"],
    black: ['Scandinavian Defense: Main Line', 'Scandinavian Defense: Mieses', 'Scandinavian Defense: Valencian'],
  },
  rosa: {
    white: ['Queen\'s Pawn Game: London System', 'London System', "Queen's Gambit Declined: Exchange Variation"],
    black: ['Caro-Kann Defense: Exchange Variation', 'Caro-Kann Defense: Classical Variation', 'Slav Defense: Exchange Variation', 'French Defense: Exchange Variation'],
  },
  marguerite: {
    white: ["King's Gambit Accepted", "King's Gambit Declined", 'Danish Gambit', 'Italian Game: Evans Gambit', 'Sicilian Defense: Smith-Morra Gambit', 'Blackmar-Diemer Gambit', 'Vienna Game: Vienna Gambit'],
    black: ['Englund Gambit', 'Indian Defense: Budapest Defense', 'Elephant Gambit', 'Latvian Gambit', "Queen's Gambit Declined: Albin Countergambit", 'Benko Gambit'],
  },
};

const folder = process.argv[2];
const rows = [];
for (const letter of ['a', 'b', 'c', 'd', 'e']) {
  for (const line of readFileSync(join(folder, `${letter}.tsv`), 'utf8').trim().split('\n').slice(1)) {
    const [, name, pgn] = line.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    rows.push({ name, uci: chess.history({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? '')) });
  }
}

const books = {};
for (const [bot, sides] of Object.entries(TASTES)) {
  books[bot] = {};
  for (const [side, names] of Object.entries(sides)) {
    const lines = rows.filter((r) => names.some((n) => r.name.startsWith(n))).map((r) => r.uci.join(' '));
    books[bot][side] = [...new Set(lines)].sort();
    if (books[bot][side].length === 0) throw new Error(`${bot} ${side}: no lines`);
    console.log(`${bot} ${side}: ${books[bot][side].length} lines`);
  }
}
writeFileSync(join(import.meta.dirname, '..', 'src', 'bots', 'books.json'), JSON.stringify(books));
