/**
 * The one-line "coach" card shown for every move in the review, in the style of
 * a move-by-move walkthrough: a class ("Bb4 is a blunder") and one or two short
 * sentences. Classes are only ones we can compute honestly:
 * - book: still in a named opening (Lichess chess-openings) and not judged;
 * - inaccuracy / mistake / blunder: Lichess's exact judgement;
 * - missed: our own missed-chance rule;
 * - best: the engine's top choice;
 * - good: everything else (lost less than Lichess's inaccuracy threshold).
 */
import type { MoveReview } from '../review/report';
import { explainMove, type Explanation, type Names } from './explain';
import { moveFeatures, NAME, type PieceType } from './facts';

export type MoveClass = 'book' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'missed' | 'blunder';

export const CLASS_WORD: Record<MoveClass, string> = {
  book: 'Book',
  best: 'Best',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  missed: 'Missed chance',
  blunder: 'Blunder',
};

export function classOf(m: MoveReview, bookPlies: number): MoveClass {
  if (m.judgement === 'Blunder') return 'blunder';
  if (m.judgement === 'Mistake') return 'mistake';
  if (m.judgement === 'Inaccuracy') return 'inaccuracy';
  if (m.ply <= bookPlies) return 'book';
  if (m.missedChance) return 'missed';
  if (m.playedWasBest) return 'best';
  return 'good';
}

export interface CoachCard {
  title: string;
  text: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const article = (t: PieceType) => (t === 'p' ? 'a pawn' : `a ${NAME[t]}`);

/** What a move does on the board, in a few words, or null. */
function whatItDoes(fen: string, uci: string): string | null {
  const f = moveFeatures(fen, uci);
  if (!f) return null;
  if (f.fork) return `It attacks ${f.fork.targets.map((t) => `the ${NAME[t.type]} on ${t.square}`).join(' and ')} at once.`;
  if (f.capture) return `It takes ${article(f.capture)}.`;
  if (f.castles) return 'It gets the king to safety.';
  if (f.saves.length) return `It saves the ${NAME[f.saves[0]]} that was under attack.`;
  if (f.attacks[0]) return `It attacks the ${NAME[f.attacks[0].type]} on ${f.attacks[0].square}.`;
  if (f.check) return 'It gives check.';
  if (f.develops) return 'It brings a piece into the game.';
  return null;
}

function chanceLine(m: MoveReview, names: Names): string {
  return `${cap(names.moverPossessive)} winning chance went from ${Math.round(m.winBefore)}% to ${Math.round(m.winAfter)}%.`;
}

/** The card for the move as played. */
export function coachCard(m: MoveReview, cls: MoveClass, names: Names, card: Explanation = explainMove(m, names)): CoachCard {
  const best = m.best;
  switch (cls) {
    case 'book':
      return { title: `${m.san} is a book move`, text: 'A known opening move.' };
    case 'best':
      return { title: `${m.san} is the best move`, text: whatItDoes(m.fenBefore, m.uci) ?? 'The engine’s top choice here.' };
    case 'good':
      return {
        title: `${m.san} is a good move`,
        text: best ? `Close to the best move. The engine slightly preferred ${best.san}.` : 'Close to the best move.',
      };
    case 'missed':
      return {
        title: `${m.san} misses a chance`,
        text: card.missed?.startsWith('The engine preferred')
          ? `${cap(names.opponent)} had just made a mistake, and ${best?.san ?? 'a stronger move'} would have made the most of it. ${chanceLine(m, names)}`
          : `${card.missed ?? ''} ${chanceLine(m, names)}`.trim(),
      };
    default: {
      const word = cls === 'inaccuracy' ? 'an inaccuracy' : `a ${cls}`;
      return { title: `${m.san} is ${word}`, text: [card.whyBad, chanceLine(m, names)].filter(Boolean).join(' ') };
    }
  }
}

/** The card shown after tapping "Best". */
export function bestCard(m: MoveReview, card: Explanation): CoachCard | null {
  const best = m.best;
  if (!best) return null;
  if (m.playedWasBest) return { title: `${m.san} was the best move`, text: whatItDoes(m.fenBefore, m.uci) ?? 'The engine’s top choice here.' };
  const text =
    card.bestThreat ??
    (card.missed && !card.missed.startsWith('The engine preferred') ? card.missed : null) ??
    card.whyBetter ??
    whatItDoes(m.fenBefore, best.uci) ??
    `The engine’s top choice. It expects ${best.line.slice(0, 4).join(' ')}.`;
  return { title: `${best.san} was best`, text };
}
