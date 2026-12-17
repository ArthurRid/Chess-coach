# Third-party notices

Chess Coach is licensed under the GNU General Public License v3.0 or later (see `LICENSE`). It includes or is derived from the following work. Each keeps its own licence.

| Component | Use in Chess Coach | Licence | Source |
| --- | --- | --- | --- |
| Stockfish | Chess engine | GPL-3.0 | https://github.com/official-stockfish/Stockfish |
| Stockfish.js 19.0.2 (full and lite, single-threaded builds) | Stockfish compiled to WebAssembly, shipped unmodified in `engine/`; its licence text is served as `engine/COPYING.txt` | GPL-3.0 | https://github.com/nmrugg/stockfish.js |
| Stockfish NNUE network nn-61e7af4bb97d (by Chris Bao, sscg13) | Embedded in the engine build | GPL-3.0 (with Stockfish) | https://tests.stockfishchess.org/nns |
| chess.js 1.4.0 | Rules, legal moves, PGN | BSD-2-Clause, (c) Jeff Hlywa | https://github.com/jhlywa/chess.js |
| Chessground 10.5.0 | On-screen board | GPL-3.0-or-later, (c) Lichess | https://github.com/lichess-org/chessground |
| Lichess chess-openings | Opening names (`src/core/openings/openings.json`, built by `scripts/build-openings.mjs`) and the bots' favourite openings (`src/bots/books.json`, built by `scripts/build-bot-books.mjs`) | CC0 | https://github.com/lichess-org/chess-openings |
| Maia-3 5M (Daniel Monroe, George Eilender, Philip Chalmers, Zhenwei Tang, Ashton Anderson; CSSLab, University of Toronto) | Human-like move model behind the bots: `public/models/maia3-5m.onnx`, the released weights converted to ONNX without changes to the numbers; `src/bots/maia/encode.ts` reimplements its input and output format. Licence text in `public/licences/maia3-AGPL-3.0.txt` | AGPL-3.0 | https://github.com/CSSLab/maia3 , https://huggingface.co/UofTCSSLab/Maia3-5M |
| Preact | User interface | MIT | https://github.com/preactjs/preact |
| idb | IndexedDB helper | ISC | https://github.com/jakearchibald/idb |
| Manrope typeface (via @fontsource/manrope 5.3.2) | Interface text, self-hosted; licence text in `public/licences/Manrope-OFL.txt` | SIL OFL-1.1, (c) The Manrope Project Authors | https://github.com/googlefonts/manrope |
| Newsreader typeface (via @fontsource/newsreader 5.3.1) | Headlines and big numbers, self-hosted; licence text in `public/licences/Newsreader-OFL.txt` | SIL OFL-1.1, (c) The Newsreader Project Authors | https://github.com/productiontype/Newsreader |
| Fontsource | Packaging of the two typefaces (CSS) | MIT | https://github.com/fontsource/font-files |
| ONNX Runtime Web 1.31.1 | Runs the camera recogniser and the bots' Maia-3 model on the phone (WebAssembly); licence text in `public/licences/onnxruntime-MIT.txt` | MIT, (c) Microsoft Corporation | https://github.com/microsoft/onnxruntime |

## Bot model

`public/models/maia3-5m.onnx` is Maia-3 5M from "Chessformer: A Unified Architecture for Chess Modeling" (ICLR 2026), converted from the published PyTorch checkpoint to ONNX by this project (RMSNorm written out as plain operations; outputs match the original to 0.00002). It is under the GNU Affero General Public License v3; GPL-3.0 section 13 allows it to be combined with this GPL-3.0-or-later app. Its source code is at the link above.

## Camera model

`public/models/board-v1.onnx` and `board-v1-head.json` are the camera recogniser; `corners-v1.onnx` finds the board in a photo. They were trained by this project; the data and starting weights they come from are listed, with their licences, in `public/models/MODEL-LICENCE.txt`. Because one of the training datasets is CC BY-NC-SA 4.0, the model files themselves are under CC BY-NC-SA 4.0 (non-commercial), not GPL.

## Code derived from Lichess

These files are TypeScript rewrites of Lichess code. No Lichess files are copied; the formulas and rules are reimplemented so that results match Lichess exactly.

| Our file | Based on | Licence of the original |
| --- | --- | --- |
| `src/core/lichess/score.ts`, `winPercent.ts` | scalachess `core/src/main/scala/eval.scala` | MIT, (c) Thibault Duplessis |
| `src/core/lichess/divider.ts` | scalachess `core/src/main/scala/Divider.scala` | MIT, (c) Thibault Duplessis |
| `src/core/lichess/accuracy.ts` | lila `modules/analyse/src/main/AccuracyPercent.scala`, scalalib `Maths.scala` | AGPL-3.0 (lila), MIT (scalalib) |
| `src/core/lichess/advice.ts` | lila `modules/tree/src/main/Advice.scala`, `modules/fishnet/src/main/AnalysisBuilder.scala` | AGPL-3.0 |

Lichess: https://github.com/lichess-org/lila and https://github.com/lichess-org/scalachess

## Test data

`tests/fixtures/lichess-analysed-games.json` holds 148 public games from lichess.org with Lichess's server analysis, exported through the Lichess API on 15 December 2026. Lichess game data is released under CC0. Player names were removed.
