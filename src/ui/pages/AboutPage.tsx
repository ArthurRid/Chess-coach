import { SubPage } from '../components/SubPage';

const CREDITS = [
  { name: 'Stockfish', what: 'Chess engine', licence: 'GPL-3.0', url: 'https://github.com/official-stockfish/Stockfish' },
  { name: 'Stockfish.js', what: 'Stockfish compiled for the browser (19, full and lite, single-threaded)', licence: 'GPL-3.0', url: 'https://github.com/nmrugg/stockfish.js' },
  { name: 'chess.js', what: 'Chess rules, legal moves and PGN', licence: 'BSD-2-Clause', url: 'https://github.com/jhlywa/chess.js' },
  { name: 'Chessground', what: 'The chessboard (from Lichess)', licence: 'GPL-3.0', url: 'https://github.com/lichess-org/chessground' },
  { name: 'Lichess (lila)', what: 'Accuracy and mistake formulas, rewritten in TypeScript', licence: 'AGPL-3.0', url: 'https://github.com/lichess-org/lila' },
  { name: 'scalachess', what: 'Winning-chance formula and game-phase rules, rewritten in TypeScript', licence: 'MIT', url: 'https://github.com/lichess-org/scalachess' },
  { name: 'Maia-3', what: 'Human-like move model behind the bots (CSSLab, University of Toronto)', licence: 'AGPL-3.0', url: 'https://github.com/CSSLab/maia3' },
  { name: 'Lichess chess-openings', what: "Opening names and the bots' favourite openings", licence: 'CC0', url: 'https://github.com/lichess-org/chess-openings' },
  { name: 'Preact', what: 'User interface', licence: 'MIT', url: 'https://github.com/preactjs/preact' },
  { name: 'Manrope', what: 'Interface typeface', licence: 'OFL-1.1', url: 'https://github.com/googlefonts/manrope' },
  { name: 'Newsreader', what: 'Headline typeface', licence: 'OFL-1.1', url: 'https://github.com/productiontype/Newsreader' },
  { name: 'Fontsource', what: 'Packaging of the two typefaces', licence: 'MIT', url: 'https://github.com/fontsource/font-files' },
  { name: 'idb', what: 'Saving games on the phone', licence: 'ISC', url: 'https://github.com/jakearchibald/idb' },
  { name: 'ONNX Runtime Web', what: 'Runs the camera board-reading model and the bot model on the phone (© Microsoft)', licence: 'MIT', url: 'https://github.com/microsoft/onnxruntime' },
];

export function AboutPage() {
  return (
    <SubPage title="About">
      <p>
        Chess Coach is free software under the{' '}
        <a href="https://www.gnu.org/licenses/gpl-3.0.html">GNU General Public License v3</a>. The source code is on{' '}
        <a href="https://github.com/ArthurRid/chess-coach">GitHub</a>.
      </p>
      <p>
        <strong>Privacy:</strong> Offline games and settings stay on this device. Private matches send names, moves and clocks to the room server. Unused invitations expire after 15 minutes. Rooms expire after 24 hours of inactivity.
      </p>
      <h2>Built with</h2>
      <ul class="credits">
        {CREDITS.map((c) => (
          <li key={c.name}>
            <a href={c.url}>{c.name}</a> ({c.licence}): {c.what}
          </li>
        ))}
      </ul>
      <p class="muted">
        Full licence texts are in the repository's LICENSE and THIRD_PARTY_NOTICES.md files, and the engine's licence is
        served at <a href="engine/COPYING.txt">engine/COPYING.txt</a>. The typeface licences are at{' '}
        <a href="licences/Manrope-OFL.txt">licences/Manrope-OFL.txt</a> and <a href="licences/Newsreader-OFL.txt">licences/Newsreader-OFL.txt</a>.
      </p>
    </SubPage>
  );
}
