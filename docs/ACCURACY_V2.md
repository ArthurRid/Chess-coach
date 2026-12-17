# Coach accuracy (v2) — experimental

Code: `src/core/accuracy2/index.ts`. Not shown in the app yet; the Lichess-exact accuracy in
`src/core/lichess/` is unchanged and still used everywhere.

## Why

Lichess's accuracy measures how much a move lowers the mover's winning chance on one fixed curve.
Once a game is lost the winning chance is near 0, so further bad moves cost almost nothing: random
moves against Stockfish scored 70–78%, more than real 600–900 rated players (median 64%).

## Formula

All scores are from the mover's point of view, in pawns, from the same Stockfish analysis as the
rest of the review (full Stockfish 19, 1M nodes per position).

1. **Pawns.** Centipawns / 100, capped at ±20. Mate in N is worth 20 + 0.5·(26 − min(N, 25)), so a
   shorter mate is always worth more.
2. **Expected points** for a player rated R in a position worth s pawns:
   `EP(s, R) = 1 / (1 + e^-(a(R)·c(R)·tanh(s / c(R))))`. a and c were fitted per rating band on
   2.1 million positions (every third position from ply 6) of about 96,000 analysed Lichess rated
   blitz and rapid games (one part of the June 2025 database, CC0; each position counted from both
   sides), and are interpolated between band centres. Predicted and actual scores agree within about
   3 points (in-sample). The fit also had a side-to-move term (about 0.03–0.05 EP) and an
   opponent-rating term; both are left out (see Limits). Scores in the fit were capped at ±15.
3. **Two losses per move.** If the move played is the engine's best move, the loss is 0 (any change
   in score is search noise). Otherwise, with s0 the score before (best play) and s1 after:
   - practical `P = max(0, EP(s0, R) − EP(s1, R))`;
   - objective `O = f(s0) · (EP(0, 2100) − EP(−min(d, 9), 2100))`, with `d = max(0, s0 − s1)`. When
     the mover is not ahead (s0 ≤ 0) both scores are first capped at ±20, so being mated faster in a
     lost position is not an extra loss; when ahead, mates keep their value, so a missed mate counts.
     This is what the same pawns would cost a strong club player in a level game. `f` is 1 up to
     +2 pawns for the mover and falls to 0.5 at +6 and beyond: giving back part of a winning lead
     still counts, at half weight.
   - the move's loss is `L = max(P, O)`, but at most 0.20 (a Mistake, never a Blunder) when the
     mover is still at least +5 after the move: that is a slower win.
   - (Changed 2026-12-17 after a real game scored too high: before, `f` fell to 0 at +6 and mates
     were always capped, so missing a mate in one in a won position scored 100%. Held-out gap to
     Chess.com 4.6 points instead of 4.8; masters 95.3, engine 97.8, random vs random 20.5.)
4. **Class**, on L, with Chess.com's published expected-points thresholds: Best (engine's move, or
   L ≤ 0.001 with at most 0.1 pawn given up), Excellent ≤ 0.02, Good ≤ 0.05, Inaccuracy ≤ 0.10, Mistake ≤ 0.20, Blunder above.
   Moves with one legal option are "forced" and left out.
5. **Move accuracy** `A = 100 · e^(−k·L)`, k = 8. Mated / has mated count as ±33 pawns.
6. **Game accuracy**: power mean of move accuracies, `(mean(A^p))^(1/p)`, p = 0.5.

k and p were fitted on half of 160 reviewed Chess.com games (20 per rating level) and tested on the
other half; five random splits chose p = 0.5 and k = 8 (k = 9 once). Held-out mean gap to Chess.com:
about 4.8 points, against 8.2 for the Lichess accuracy (7.0 after a fair linear rescaling).

## Limits

- Chess.com's CAPS2 accuracy is closed; this does not reproduce it, it is only calibrated against it.
- The rating curves come from online Lichess games (blitz and rapid), not over-the-board play.
- Chess.com ratings are converted to the Lichess scale with a published polynomial
  (lichess.org/@/lucb3, "Converting Chess.com to Lichess ratings").
- The opponent's rating is not used: in the Lichess data, its effect at equal engine score was not
  consistent within ±400 points. The side-to-move term is also left out, so that a move is not
  charged for handing over the move.
- Online games include time trouble: even masters with a forced mate on the board scored only about
  0.9. The curves above +15 are extrapolated. Over-the-board games may convert differently.
- The curves come from Lichess's own stored evaluations; the app uses Stockfish 19 at 1M nodes.
- Group tests on random and engine play use 32, 32 and 16 player-games.

## In the app: one fixed scale

The app scores every game at one fixed level (rating 1500 on the Lichess scale, `DEFAULT_V2`). Nobody is asked
for their rating. Measured on the 320 Chess.com player-games: scoring at levels from 900 to 2300 changes game
accuracy by 0.25 points on average (at most 3.5), and scoring at each player's real rating matched Chess.com no
better (mean gap 4.9 points either way). A fixed scale also keeps the progress chart comparable over time.
`buildReport` still accepts a `rating` option for tests and research.
