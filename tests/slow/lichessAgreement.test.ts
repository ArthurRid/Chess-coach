/**
 * How often our engine's marks agree with the marks Lichess gave the same games.
 *
 * This is slow (about 1.5 seconds per position), so it only runs when asked:
 *   LICHESS_AGREEMENT=1 npx vitest run tests/slow
 * Split the work over several processes with SHARD and SHARDS, and choose how
 * many games with GAMES (default 12), e.g. SHARD=0 SHARDS=4 GAMES=24.
 *
 * Lichess analyses with full Stockfish on its servers; the app uses the lighter
 * Stockfish that runs on a phone, so the marks cannot match exactly. This test
 * measures the difference and fails if agreement drops below the level we report.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import fixture from '../fixtures/lichess-analysed-games.json';
import { analyseGame } from '../../src/core/review/analysis';
import { buildReport } from '../../src/core/review/report';
import { nodeStockfish } from '../helpers/nodeEngine';

const RUN = process.env.LICHESS_AGREEMENT === '1';
const SHARD = Number(process.env.SHARD ?? 0);
const SHARDS = Number(process.env.SHARDS ?? 1);
const GAMES = Number(process.env.GAMES ?? 12);
/** Measured 2026-12-16: about 90% of moves get the same mark (or no mark) as on Lichess. */
const MIN_AGREEMENT = 0.85;

interface FixtureGame {
  id: string;
  moves: string;
  analysis: Array<{ judgment?: string }>;
}
const games = (fixture as { games: FixtureGame[] }).games.slice(0, GAMES).filter((_, i) => i % SHARDS === SHARD);

describe.skipIf(!RUN)('agreement with Lichess marks', () => {
  const engine = nodeStockfish();
  afterAll(() => engine.dispose());

  it(
    `games ${SHARD + 1} of every ${SHARDS} (first ${GAMES})`,
    async () => {
      let moves = 0;
      let same = 0;
      let lichessMarks = 0;
      let ourMarks = 0;
      let both = 0;
      for (const game of games) {
        const sans = game.moves.split(' ');
        // The second pass never changes a mark (see twoPass.test.ts), so it is skipped here.
        const analysis = await analyseGame({ engine, moves: sans, settings: { nodes: 1_000_000, multiPv: 1, alternatives: 1 } });
        const report = buildReport(analysis);
        report.moves.forEach((m, i) => {
          const theirs = game.analysis[i]?.judgment ?? null;
          moves++;
          if ((m.judgement ?? null) === theirs) same++;
          if (theirs) lichessMarks++;
          if (m.judgement) ourMarks++;
          if (theirs && m.judgement) both++;
        });
      }
      const result = { shard: SHARD, games: games.length, moves, same, lichessMarks, ourMarks, both, agreement: same / moves };
      // Printed and saved, because a passing test's console output can be hidden.
      process.stdout.write(`${JSON.stringify(result)}\n`);
      writeFileSync(join(tmpdir(), `lichess-agreement-${SHARD}.json`), JSON.stringify(result));
      expect(result.agreement).toBeGreaterThanOrEqual(MIN_AGREEMENT);
    },
    24 * 60 * 60 * 1000,
  );
});
