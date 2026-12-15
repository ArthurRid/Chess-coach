# Architecture

The full research write-up and decisions are in the project's planning doc. This file is the short technical map.

## Principles

- **Everything on the device.** Static site on GitHub Pages; the engine, analysis and storage run in Safari. No server, no accounts, no analytics.
- **Games are private and never silently lost.** Saved after every move; PGN export and full backup/restore; nothing deleted without confirmation.
- **Swappable parts.** Each part sits behind a small interface so it can be replaced on its own.
- **Facts, not guesses.** Explanations are built from checked facts (engine lines, material, attacked pieces, tactical patterns). No language model.
- **Match Lichess exactly** for accuracy, judgements and game phases, proven by tests on Lichess-analysed games.

## Layout

| Folder | What lives there | Boundary |
| --- | --- | --- |
| `src/core/lichess/` | Lichess's maths: scores, winning chances, accuracy, judgements, game phases | Pure functions, no browser APIs |
| `src/core/` (next) | Game review: runs the engine over a game and builds the report; explanation rules | Depends only on the `Engine` interface |
| `src/engine/` | `Engine` interface, UCI parsing, Stockfish Web Worker | `Engine` in `types.ts` |
| `src/storage/` (next) | Saved games and analyses in IndexedDB, backup and restore | `GameStore` interface |
| `src/board/` (next) | Wrapper around Chessground | `BoardView` interface |
| `src/input/` (Stage 2) | Ways to enter moves: tap, photo per move, live camera | `MoveSource` interface |
| `src/input/camera/` | Board geometry (corners to 8×8 grid via a homography), training-photo store (its own IndexedDB database, separate from games), ZIP export | Pure maths in `geometry.ts`; no network |
| `src/ui/` | Screens (Preact) | Uses the interfaces above, never the implementations' internals |
| `src/benchmark/` | Engine speed test | |

## Engine settings

Lichess's server analysis searches 1,000,000 nodes per position. We use the same node budget so results are comparable and do not depend on how fast the phone is. Every saved analysis records the engine id and settings, so old games can be re-analysed when the engine improves.

## Testing

- `tests/core/lichessParity.test.ts` feeds Lichess's own engine scores for 148 games into our code and checks the judgements, judgement counts, game phases, game accuracy and phase accuracy against Lichess's results.
- Unit tests for each analysis rule and for the UCI parser.
- The speed test page (`#/benchmark`) measures real engine speed on the phone.
