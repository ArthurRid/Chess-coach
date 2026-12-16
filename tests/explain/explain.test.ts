import { afterAll, describe, expect, it } from 'vitest';
import { analyseGame } from '../../src/core/review/analysis';
import { buildReport } from '../../src/core/review/report';
import { explainMove } from '../../src/core/explain/explain';
import { nodeStockfish } from '../helpers/nodeEngine';

const engine = nodeStockfish();
afterAll(() => engine.dispose());
const SETTINGS = { nodes: 300_000, multiPv: 1, alternatives: 3 };
const names = { mover: 'You', moverPossessive: 'your', opponent: 'your opponent' };

async function review(moves: string) {
  return buildReport(await analyseGame({ engine, moves: moves.split(' '), settings: SETTINGS }));
}

describe('explanation cards', () => {
  it('explains a move that allows checkmate, and the threat that was missed', async () => {
    const report = await review('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
    const card = explainMove(report.moves[5], names);
    if (process.env.SHOW_CARDS) console.log(card);
    expect(card.whyBad).toMatch(/force checkmate: Qxf7#/);
    expect(card.threat).toMatch(/threatening checkmate with Qxf7#. Nf6 didn't stop it/);
    expect(card.missed).toMatch(/engine preferred (g6|Qe7|Qf6)/);
    expect(card.whyBetter).toMatch(/deals with the threat/);
    expect(card.principle?.id).toBe('opponentThreat');
  }, 60_000);

  it('explains a move that loses material to a known trap', async () => {
    // 4.Nxe5? falls for 4...Qg5, attacking the knight and g2 at once.
    const report = await review('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5');
    const card = explainMove(report.moves[6], names);
    if (process.env.SHOW_CARDS) console.log(card);
    expect(report.moves[6].judgement).not.toBeNull();
    expect(card.whyBad).toMatch(/Qg5/);
    expect(card.principle).toBeDefined();
  }, 60_000);

  it('says nothing about good moves', async () => {
    const report = await review('e4 e5 Nf3');
    expect(explainMove(report.moves[0], names)).toEqual({});
  }, 60_000);
});
