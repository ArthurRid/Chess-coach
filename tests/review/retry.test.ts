/**
 * Retry: every tried move is scored by the engine and judged with the same
 * Lichess rule as the review, including moves outside the top 3 and
 * promotions to any piece.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { cp, mate, pov, whiteScoreFromEngine } from '../../src/core/lichess/score';
import { winPercentFromScore } from '../../src/core/lichess/winPercent';
import { analyseGame } from '../../src/core/review/analysis';
import { buildReport, type MoveReview } from '../../src/core/review/report';
import { classifyTry, judgeTry, playTry } from '../../src/core/review/retry';
import { nodeStockfish } from '../helpers/nodeEngine';

const engine = nodeStockfish();
afterAll(() => engine.dispose());
const NODES = 300_000;

/** A review entry for a position that is not from a game: scores come from the engine. */
async function reviewOf(fen: string, played: string): Promise<MoveReview> {
  const stm = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const result = await engine.analyse(fen, { nodes: NODES, multiPv: 1 });
  const scoreBefore = whiteScoreFromEngine(result.lines[0].score, stm);
  const best = result.lines[0].pv[0];
  const after = playTry({ fenBefore: fen } as MoveReview, played)!;
  return {
    ply: stm === 'white' ? 1 : 2,
    color: stm,
    san: after.san,
    uci: played,
    fenBefore: fen,
    fenAfter: after.fenAfter,
    scoreBefore,
    scoreAfter: scoreBefore,
    winBefore: winPercentFromScore(pov(scoreBefore, stm)),
    winAfter: 50,
    best: { uci: best, san: best, line: [], score: scoreBefore },
    alternatives: [],
  } as unknown as MoveReview;
}

describe('classifyTry (no engine)', () => {
  const move = {
    ply: 5,
    color: 'white',
    uci: 'd2d4',
    fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    scoreBefore: cp(30),
    scoreAfter: cp(20),
    rating: 1500,
    winBefore: winPercentFromScore(cp(30)),
    winAfter: winPercentFromScore(cp(20)),
    best: { uci: 'g1f3', san: 'Nf3', line: [], score: cp(30) },
  } as unknown as MoveReview;

  it('marks the engine’s first choice as best', () => {
    expect(classifyTry(move, 'g1f3', 'Nf3', '', cp(30)).cls).toBe('best');
  });
  it('marks a move that loses little as excellent or good, even outside the top 3', () => {
    expect(classifyTry(move, 'h2h3', 'h3', '', cp(10)).cls).toBe('excellent');
    expect(classifyTry(move, 'h2h3', 'h3', '', cp(10)).judgement).toBeNull();
  });
  it('uses the coach thresholds for worse moves', () => {
    expect(classifyTry(move, 'a2a3', 'a3', '', cp(-50)).cls).toBe('inaccuracy');
    expect(classifyTry(move, 'a2a3', 'a3', '', cp(-100)).cls).toBe('mistake');
    expect(classifyTry(move, 'a2a3', 'a3', '', cp(-250)).cls).toBe('blunder');
    expect(classifyTry(move, 'a2a3', 'a3', '', mate(-3)).cls).toBe('blunder');
  });
});

describe('judgeTry with the real engine', () => {
  it('judges tried moves in a real game the same way the review judged the game move', async () => {
    const moves = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'];
    const report = buildReport(await analyseGame({ engine, moves, settings: { nodes: NODES, multiPv: 1, alternatives: 3 } }));
    const nf6 = report.moves[5];
    expect(nf6.judgement).toBe('Blunder');

    const same = await judgeTry(engine, nf6, nf6.uci, NODES);
    expect(same?.isPlayed).toBe(true);
    expect(same?.cls).toBe('blunder');

    const defends = await judgeTry(engine, nf6, 'g7g6', NODES); // stops the mate
    expect(['best', 'good']).toContain(defends?.cls);

    const ignores = await judgeTry(engine, nf6, 'a7a6', NODES); // not in the top 3, allows Qxf7#
    expect(ignores?.cls).toBe('blunder');
  }, 60_000);

  it('handles promotion to a queen and every underpromotion', async () => {
    // e8=N+ forks king and queen and holds the draw; e8=R and e8=B lose.
    const fen = '8/4P1k1/3q4/8/8/8/8/K7 w - - 0 1';
    const move = await reviewOf(fen, 'e7e8q');
    const knight = await judgeTry(engine, move, 'e7e8n', NODES);
    expect(knight?.san).toBe('e8=N+');
    expect(['best', 'good']).toContain(knight?.cls);
    expect((await judgeTry(engine, move, 'e7e8r', NODES))?.cls).toBe('blunder');
    expect((await judgeTry(engine, move, 'e7e8b', NODES))?.cls).toBe('blunder');
  }, 60_000);

  it('marks a wrong underpromotion as a blunder when the queen wins', async () => {
    const fen = '2q5/1P4k1/8/8/8/8/8/K7 w - - 0 1';
    const move = await reviewOf(fen, 'b7c8q');
    expect((await judgeTry(engine, move, 'b7c8q', NODES))?.cls).toMatch(/best|good/);
    expect((await judgeTry(engine, move, 'b7c8n', NODES))?.cls).toBe('blunder');
  }, 60_000);

  it('refuses an illegal move', async () => {
    const move = await reviewOf('8/4P1k1/3q4/8/8/8/8/K7 w - - 0 1', 'e7e8q');
    expect(await judgeTry(engine, move, 'a1a3', NODES)).toBeNull();
  });
});
