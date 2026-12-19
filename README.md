# Chess Coach

A free chess training companion for iPhone. Record the games you play on a real board, then get a coaching-style review afterwards: best moves, inaccuracies, mistakes and blunders, turning points, accuracy, and plain-language explanations of *why*.

Offline play and analysis run locally in Safari. Play a friend is optional and uses a WebSocket room server for names, moves and clocks. No account is required. See [private matches](docs/PRIVATE_MATCHES.md) for setup and testing.

**Live app:** https://arthurrid.github.io/Chess-coach/

## Status

Built in stages (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

1. **Stage 1, in progress:** enter moves by tapping, save games, post-game review.
2. **Stage 2:** the phone's camera reads the moves from the physical board.
3. **Stage 3:** a personal coach that finds recurring weaknesses across games.

Done so far:

- Lichess's exact accuracy, inaccuracy/mistake/blunder and game-phase maths, verified against 148 games analysed by Lichess ([tests/core/lichessParity.test.ts](tests/core/lichessParity.test.ts)).
- Stockfish 19 (lite, single-threaded) running in a Web Worker.
- An engine speed test page (`#/benchmark`) to measure real performance on the phone.
- Recording games by tapping on the board, saved after every move, with replay, PGN export/import, backup/restore and a 30-day bin.
- Post-game review: Lichess-exact marks and accuracy, winning-chance graph, turning points, missed chances, top 3 engine moves per position, opening name.
- Fact-based explanation cards: why a move was a problem, the opponent's threat, what was missed, why the better move is better, and a lesson.

## Development

Requires Node.js 22 or newer.

```bash
npm install
npm run dev        # local development server
npm test           # unit and Lichess parity tests
npm run typecheck
npm run build      # production build in dist/
```

Every push to `main` is tested and deployed to GitHub Pages by [.github/workflows/deploy.yml](.github/workflows/deploy.yml).

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE). Third-party components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and on the app's About screen.
