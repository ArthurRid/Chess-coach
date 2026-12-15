import { describe, expect, it } from 'vitest';
import { describeGain, forkAfter, hangingPieces, moveFeatures, playLine, threatsAgainstSideToMove } from '../../src/core/explain/facts';

describe('position facts', () => {
  it('finds an undefended piece that can be taken', () => {
    // 1.e4 e5 2.Nf3, Black to move: the e5 pawn is attacked and not defended.
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
    expect(hangingPieces(fen, 'b').map((h) => [h.square, h.type, h.attacker.square])).toEqual([['e5', 'p', 'f3']]);
    expect(threatsAgainstSideToMove(fen)).toEqual([{ kind: 'capture', san: 'Nxe5', target: { square: 'e5', type: 'p' } }]);
  });

  it('sees a mate threat (Scholar’s mate)', () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Bc4, Black to move: White threatens Qxf7#.
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    expect(threatsAgainstSideToMove(fen)[0]).toEqual({ kind: 'mate', san: 'Qxf7#' });
  });

  it('a piece defended by a pawn and attacked by a pawn is not hanging', () => {
    const fen = 'rnbqkbnr/ppp2ppp/3p4/4p3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3';
    expect(hangingPieces(fen, 'w')).toEqual([]);
  });

  it('detects a knight fork of king and rook', () => {
    const fork = forkAfter('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7');
    expect(fork?.targets.map((t) => t.type).sort()).toEqual(['k', 'r']);
  });

  it('counts material along a line and describes the gain', () => {
    // After 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4? 4.Nxe5 Qg5 5.Nxf7 Qxg2 6.Rf1 Qxe4+ 7.Be2 Nf3#.
    const start = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const out = playLine(start, ['Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#']);
    expect(out.mateBy).toBe('b');
    expect(out.captured.w).toEqual(['p', 'p']);
    expect(out.captured.b).toEqual(['p', 'p']);
    const simple = playLine('4k3/8/8/8/8/8/3q4/3RK3 w - - 0 1', ['Rxd2']);
    expect(describeGain(simple, 'w')).toBe('a queen');
    const trade = playLine('4k3/8/8/3p4/4N3/8/8/4K3 b - - 0 1', ['dxe4']);
    expect(describeGain(trade, 'b')).toBe('a knight');
  });

  it('notices castling, development and saving an attacked piece', () => {
    const castle = moveFeatures('r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'e1g1');
    expect(castle?.castles).toBe(true);
    const develop = moveFeatures('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'g1f3');
    expect(develop?.develops).toBe(true);
    // The knight on e5 is attacked by the d6 pawn; Nf3 saves it.
    const save = moveFeatures('rnbqkbnr/ppp2ppp/3p4/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 3', 'e5f3');
    expect(save?.saves).toEqual(['n']);
  });
});
