/**
 * Builds the explanation card for a move: why it was bad, what was missed, what
 * the opponent threatened, why the better move is better, and the principle to
 * learn. Every sentence comes from a fact checked on the board or in the
 * engine's line; when no fact applies, the sentence is left out.
 */
import { Chess } from 'chess.js';
import type { MoveReview } from '../review/report';
import {
  NAME,
  VALUE,
  describeGain,
  forkAfter,
  moveFeatures,
  other,
  passTurn,
  playLine,
  threatsAgainstSideToMove,
  type PieceType,
  type Side,
} from './facts';
import { PRINCIPLES, type PrincipleId } from './principles';

export interface Explanation {
  whyBad?: string;
  missed?: string;
  threat?: string;
  whyBetter?: string;
  /** A short fact about what the best move threatens, e.g. a fork on the next move. */
  bestThreat?: string;
  principle?: { id: PrincipleId; title: string; text: string };
}

export interface Names {
  /** How to refer to the player who made the move, e.g. "You" or "White". */
  mover: string;
  /** Possessive for the mover, e.g. "your" or "White's". */
  moverPossessive: string;
  /** How to refer to the other player, e.g. "your opponent" or "Black". */
  opponent: string;
}

const a = (t: PieceType) => (t === 'p' ? 'a pawn' : `a ${NAME[t]}`);
const the = (t: PieceType) => `the ${NAME[t]}`;
const line = (sans: string[], n = 6) => sans.slice(0, n).join(' ');
/** The line up to and including the move that completes the material gain, so every claim can be checked. */
/** A material gain only counts once the other side had a chance to recapture (the line goes on after the last capture). */
const settled = (o: { plies: number; lastCapture: number }) => o.lastCapture < o.plies - 1;
const proof = (o: { sans: string[]; lastCapture: number }) => o.sans.slice(0, Math.max(o.lastCapture + 1, Math.min(4, o.sans.length))).join(' ');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const was = (who: string) => (who.toLowerCase() === 'you' ? 'were' : 'was');

export function explainMove(m: MoveReview, names: Names): Explanation {
  if (!m.judgement && !m.missedChance) return {};
  const me: Side = m.color === 'white' ? 'w' : 'b';
  const them = other(me);
  const result: Explanation = {};
  const principleVotes: PrincipleId[] = [];

  // 1. Why the move was bad: follow the engine's expected continuation after it.
  const reply = playLine(m.fenAfter, m.replyLine, 10);
  const playedFacts = moveFeatures(m.fenBefore, m.uci);
  const theyWin = settled(reply) ? describeGain(reply, them) : null;
  if (reply.mateBy === them) {
    result.whyBad = `After ${m.san}, ${names.opponent} can force checkmate: ${line(reply.sans, 8)}.`;
    principleVotes.push('kingSafety');
  } else if (theyWin) {
    result.whyBad = `After ${m.san}, ${names.opponent} can play ${reply.sans[0]} and win ${theyWin}: ${proof(reply)}.`;
    const hung = playedFacts?.leavesHanging.find((h) => reply.captured[them].includes(h.type));
    if (hung) {
      result.whyBad += ` ${cap(the(hung.type))} on ${hung.square} was left ${hung.defended ? 'attacked by a cheaper piece' : 'undefended'}.`;
      principleVotes.push('blunderCheck');
    }
    const fork = m.replyUci[0] ? forkAfter(m.fenAfter, m.replyUci[0]) : null;
    if (fork) {
      result.whyBad += ` ${reply.sans[0]} is a fork: it attacks ${fork.targets.map((t) => `${the(t.type)} on ${t.square}`).join(' and ')} at once.`;
      principleVotes.unshift('forks');
    }
  } else if ((m.chanceBefore - m.chanceAfter >= 5 || m.v2.pawnsLost >= 1) && reply.sans[0]) {
    // No material is lost at once: say what the opponent's best reply does, in board facts.
    const replyFacts = m.replyUci[0] ? moveFeatures(m.fenAfter, m.replyUci[0]) : null;
    const target = replyFacts?.fork
      ? ` and attack ${replyFacts.fork.targets.map((t) => `${the(t.type)} on ${t.square}`).join(' and ')} at once`
      : replyFacts?.attacks[0]
        ? ` and attack ${the(replyFacts.attacks[0].type)} on ${replyFacts.attacks[0].square}`
        : replyFacts?.check
          ? ' with check'
          : '';
    result.whyBad = target
      ? `After ${m.san}, ${names.opponent} can play ${reply.sans[0]}${target}.`
      : `The engine can't point to one simple reason, such as lost material or a direct threat. Its main line after ${m.san} is ${line(reply.sans, 4)}.`;
  }

  // 2. What the opponent was threatening before the move, and whether the move dealt with it.
  const threats = threatsAgainstSideToMove(m.fenBefore);
  const mainThreat = threats[0];
  if (mainThreat) {
    const executed = reply.sans[0] === mainThreat.san;
    if (mainThreat.kind === 'mate') {
      result.threat = `${cap(names.opponent)} ${was(names.opponent)} threatening checkmate with ${mainThreat.san}.${executed ? ` ${m.san} didn't stop it.` : ''}`;
      if (executed) principleVotes.unshift('opponentThreat');
    } else if (mainThreat.target) {
      result.threat = `${cap(names.opponent)} ${was(names.opponent)} threatening to take ${the(mainThreat.target.type)} on ${mainThreat.target.square} with ${mainThreat.san}.${executed ? ` ${m.san} didn't deal with that threat.` : ''}`;
      if (executed) principleVotes.unshift('opponentThreat');
    }
  }

  // 3. What was missed: follow the engine's best line instead.
  const best = m.best;
  if (best && !m.playedWasBest) {
    const bestLine = playLine(m.fenBefore, best.line, 10);
    const weWin = settled(bestLine) ? describeGain(bestLine, me) : null;
    const bestFacts = moveFeatures(m.fenBefore, best.uci);
    if (bestLine.mateBy === me) {
      result.missed = `${best.san} would have forced checkmate: ${line(bestLine.sans, 8)}.`;
      principleVotes.push('checksCapturesThreats');
    } else if (weWin && bestLine.net(me) - Math.max(0, reply.net(me)) >= 1) {
      result.missed = `${best.san} would have won ${weWin}: ${proof(bestLine)}.`;
      principleVotes.push(bestFacts?.fork ? 'forks' : 'checksCapturesThreats');
    } else {
      result.missed = `The engine preferred ${best.san}: ${line(bestLine.sans)}.`;
    }

    // 4. Why the better move is better.
    const reasons: string[] = [];
    const threat = forkThreatAfter(m.fenBefore, best.uci);
    if (threat && !bestFacts?.fork) {
      result.bestThreat = `${best.san} threatens ${threat.san}, attacking ${threat.fork.targets.map((t) => `${the(t.type)} on ${t.square}`).join(' and ')} at the same time.`;
      reasons.push(`it threatens ${threat.san}, a fork of ${threat.fork.targets.map((t) => the(t.type)).join(' and ')}`);
    }
    if (bestFacts) {
      if (bestFacts.fork) {
        reasons.push(
          `it attacks ${bestFacts.fork.targets.map((t) => `${the(t.type)} on ${t.square}`).join(' and ')} at the same time (a fork)`,
        );
      }
      if (bestFacts.capture && !bestFacts.fork) {
        const recaptured = /x/.test(bestLine.sans[1] ?? '') && bestLine.sans[1]?.replace(/[+#]/g, '').slice(-2) === best.uci.slice(2, 4);
        reasons.push(recaptured ? `it exchanges pieces on ${best.uci.slice(2, 4)}` : `it takes ${a(bestFacts.capture)}`);
      }
      if (bestFacts.check) reasons.push('it gives check, so the reply is forced');
      if (bestFacts.saves.length) reasons.push(`it saves ${the(bestFacts.saves[0])} that was under attack`);
      if (mainThreat && reply.sans[0] === mainThreat.san && !result.missed?.includes('checkmate')) {
        reasons.push('it deals with the threat');
      }
      if (bestFacts.attacks.length && !bestFacts.fork) {
        reasons.push(`it attacks ${the(bestFacts.attacks[0].type)} on ${bestFacts.attacks[0].square}`);
      }
      if (bestFacts.castles) reasons.push('it gets the king to safety by castling');
      if (bestFacts.develops) reasons.push('it develops a piece towards the centre');
    }
    if (reasons.length) {
      result.whyBetter = `${best.san} is better because ${reasons.slice(0, 2).join(', and ')}.`;
    }
  }

  // 5. Principle, chosen by the strongest fact; general patterns come last.
  if (playedFacts?.earlyQueen) principleVotes.push('developFirst');
  if (playedFacts && !playedFacts.develops && m.phase === 'opening' && best && moveFeatures(m.fenBefore, best.uci)?.develops) {
    principleVotes.push('developFirst');
  }
  if (m.missedChance) principleVotes.unshift('punishMistakes');
  if (principleVotes.length === 0) principleVotes.push(m.chanceBefore > 60 ? 'keepAdvantage' : 'blunderCheck');
  const id = principleVotes[0];
  result.principle = { id, ...PRINCIPLES[id] };
  return result;
}

/**
 * After `uci`, could the same side play a fork on its next move if the opponent
 * did nothing? Only forks that hit the king or a piece worth more than the
 * forking piece count, and only on a square the opponent does not defend.
 */
export function forkThreatAfter(fen: string, uci: string): { san: string; fork: NonNullable<ReturnType<typeof forkAfter>> } | null {
  const chess = new Chess(fen);
  try {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  const again = passTurn(chess.fen());
  if (!again) return null;
  const board = new Chess(again);
  const side = board.turn();
  for (const move of board.moves({ verbose: true })) {
    if (board.attackers(move.to, side === 'w' ? 'b' : 'w').length > 0) continue;
    const fork = forkAfter(again, move.from + move.to + (move.promotion ?? ''));
    if (fork && fork.targets.some((t) => t.type === 'k' || pieceValue(t.type) > pieceValue(fork.piece))) return { san: move.san, fork };
  }
  return null;
}

/** Value in pawns of a piece type, exported for tests. */
export const pieceValue = (t: PieceType) => VALUE[t];
