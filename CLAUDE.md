# Working on Chess Coach

- The owner, Arthur, is not a programmer. Explain changes in plain language; he tests on an iPhone 13 Pro Max in Safari.
- Everything must stay free and run on the device. Do not add servers, paid APIs, analytics or tracking.
- Privacy: games, PGNs and personal data stay on the device. Never commit real games of the owner.
- Licence is GPL-3.0-or-later. When adding a dependency, check its licence and add it to THIRD_PARTY_NOTICES.md and the About page (`src/ui/pages/AboutPage.tsx`).
- `src/core/lichess/` must keep matching Lichess exactly; `npm test` runs the parity tests against real Lichess analyses. Do not "improve" those formulas.
- Keep the boundaries in docs/ARCHITECTURE.md: screens talk to interfaces (`Engine`, `GameStore`, `BoardView`, `MoveSource`), not implementations.
- Never lose a game: save on every move, keep export and backup working, confirm before deleting.
- Run `npm run typecheck` and `npm test` before pushing.
