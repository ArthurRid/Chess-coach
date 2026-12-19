# Private matches

Choose Play, open the mode list and select Play a friend. Choose a display name, time control and colour. Share the generated link with one person. Opening the link previews the challenge. Joining takes the second seat and starts White’s clock. Anyone with the link can claim an open seat.

The static frontend and the Cloudflare Worker deploy separately. The Vite build reads VITE_ROOM_URL, a public WebSocket origin without a trailing slash. If unset, the Play a friend option stays hidden.

## Local development

Run npm ci at the repository root. Start the room server and app in separate terminals from that directory.

```sh
npx wrangler@4.176.0 dev --config wrangler.jsonc --ip 127.0.0.1 --port 8787 --var APP_ORIGIN:http://127.0.0.1:5173
```

```sh
VITE_ROOM_URL=ws://127.0.0.1:8787 npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Use http://127.0.0.1:5173/ in two separate browser profiles. Two tabs in one profile will both control the same seat. Run npm test for match logic and the existing app suite.

## State and recovery

- One SQLite-backed Durable Object serializes each room. A command carries the last seen version. Stale or illegal actions get the current state and an error. Reconnects restore snapshots without resending moves.
- The invite contains a random room ID. Each browser independently generates a seat key kept in local storage. Seat keys are sent in the socket handshake message and excluded from game snapshots. Clearing site data or using a different browser loses the seat.
- The server measures elapsed time and adds increment after a legal move. Disconnecting does not pause a clock. A server alarm settles timeouts with both players away. Clock displays are estimates and include network delay. There is no lag compensation.
- The server removes unused invitations after 15 minutes. A game room expires after 24 hours without a game action. Each player saves the result locally when their browser receives it. An absent player must reopen the room before expiry. Rematches reuse the room with a new round ID and swapped seats.
- Stockfish starts after the result if background analysis is enabled. Leaving the board stops analysis. Review can resume from saved progress.
- This is casual invite play. No identity verification, public matchmaking, ratings or anti-cheat service is included.

## Release

Deploy the Worker with the configured Pages origin using an authorized Cloudflare account. The first deployment creates the SQLite Durable Object namespace from wrangler.jsonc.

```sh
npx wrangler@4.176.0 deploy --config wrangler.jsonc
```

Set the repository Actions variable VITE_ROOM_URL to the deployed wss:// hostname. The next Pages build includes that origin. Keep the Worker compatible with older clients while games are active.

## Two-browser release checks

1. Create a 5-minute White challenge, preview it in another profile, join and verify opposite board orientations. A third profile must be refused.
2. Reload the guest. Queue e7–e5 as Black, play e2–e4 as White and verify the reply on both devices. Continue Nf3 Nc6.
3. Decline a draw, resign and verify opposite results and a saved review on both devices. Request and accept a rematch, verify swapped colours and play f3 e5 g4 Qh4#. Confirm two distinct history entries.
4. Cancel a custom challenge and open the old link. Check that joining fails. Start an untimed game and accept a draw.
5. Check native sharing in iOS Safari and a real mobile network change before broad release.
