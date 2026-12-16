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

Lichess's server analysis searches 1,000,000 nodes per position with 1 line (MultiPV 1; `manualRequest` in lila's `Work.scala`). The review does the same in two passes (`src/core/review/analysis.ts`):

1. every position with 1 line and 1,000,000 nodes. These scores drive the marks, accuracy, phases and graph;
2. 3 lines only for the positions before a marked move or missed chance, so those cards can show alternatives. This pass never changes a mark (`tests/review/twoPass.test.ts`).

Retry scores every tried move with the same search and judges it with the same Lichess rule (`src/core/review/retry.ts`).

The formulas match Lichess exactly. The scores do not quite: Lichess runs full Stockfish 18 on its servers. The phone runs full Stockfish 19 single-threaded (99 MB wasm, downloaded once and kept in Cache Storage `chess-coach-engine`, handed to the worker as a blob URL after `#`). If it cannot load or start (Safari's memory limit), `src/engine/index.ts` falls back to Stockfish 19 lite and remembers why; a page that dies while the engine starts is detected on the next visit. The owner can switch engines on the speed test page. Measured on 2026-12-16 (12 games, 1M nodes): full 92.9% of moves get the same mark (or no mark) as on Lichess at ~3.1 s per position; lite 90.6% at ~1.6 s. Every analysis stores its engine id: reviews by either engine are shown, but a review is only resumed with the engine that started it. The app says which engine on the review summary and never claims exact parity.

Every saved analysis records the engine id, settings and `ANALYSIS_VERSION`, so old games are re-analysed when the method changes (version 2 introduced the two passes).

## Analysis during the game

`src/core/review/background.ts` (BackgroundAnalyser) runs on the game screen for games that were still going when the screen opened (switch: speed test page, localStorage `chess-coach:analyse-during-game`). It runs the first pass on every new position with the review's settings and saves to the same analysis record; nothing is shown until the review. A take-back keeps all positions before it (`carryOver` in analysis.ts, also used by the review). A running search is never cut short; the analyser moves on after it finishes. When the game ends it also runs the second pass, so the review opens straight to the report. One engine at a time; it is closed when the screen closes, and the review screen carries on from what was saved.

## Testing

- `npm test` (fast, runs before every push):
  - `tests/core/lichessParity.test.ts` feeds Lichess's own engine scores for 148 games into our code and checks the judgements, judgement counts, game phases, game accuracy and phase accuracy against Lichess's results (must stay 100%).
  - `tests/review/twoPass.test.ts` checks which positions each pass searches, resuming, and that old analyses are redone.
  - `tests/review/retry.test.ts` checks Retry: the game move, moves inside and outside the top 3, a move that allows mate, promotion to every piece.
  - `tests/explain/*` check explanation facts, the honest "no simple reason" wording, and tappable moves in card text.
  - Unit tests for each analysis rule and for the UCI parser.
- `npm run test:lichess` (slow, about 1.5 s per position): runs our engine on Lichess-analysed games and measures how often our marks agree with Lichess's. Split with `SHARD`, `SHARDS` and `GAMES`. Fails below 85%.
- The speed test page (`#/benchmark`) measures real engine speed on the phone.
