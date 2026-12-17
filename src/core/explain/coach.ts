/**
 * The one-line "coach" card shown for every move in the review, in the style of
 * a move-by-move walkthrough: a class ("Bb4 is a blunder") and one or two short
 * sentences. Classes are only ones we can compute honestly:
 * - book: still in a named opening (Lichess chess-openings) and not judged;
 * - inaccuracy / mistake / blunder / excellent / good: the coach classes
 *   (docs/ACCURACY_V2.md), from the expected points lost at the player's level;
 * - missed: our own missed-chance rule;
 * - best: the engine's top choice (or as good as it).
 */
import { pov } from '../lichess/score';
import type { MoveReview } from '../review/report';
import { explainMove, type Explanation, type Names } from './explain';
import { moveFeatures, NAME, type PieceType } from './facts';

export type MoveClass = 'book' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'missed' | 'blunder';

export const CLASS_WORD: Record<MoveClass, string> = {
  book: 'Book',
  best: 'Best',
  excellent: 'Excellent',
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
  if (m.playedWasBest || m.quality === 'best' || m.quality === 'forced') return 'best';
  if (m.quality === 'excellent') return 'excellent';
  return 'good';
}

/** A line of moves the card's text mentions, so each move can be shown on the board. */
export interface CardLine {
  /** Position the line starts from. */
  fen: string;
  /** The moves in SAN, starting from `fen`. */
  sans: string[];
}

export interface CoachCard {
  title: string;
  text: string;
  /** Lines quoted in `text`; their moves become tappable. */
  lines?: CardLine[];
}

/** A piece of card text: plain words, or a move from one of the card's lines. */
export type TextPart = { text: string } | { text: string; line: number; index: number };

const strip = (t: string) => t.replace(/[.,:;)]+$/, '');

/**
 * Splits card text so the moves of its lines can be tapped. A move counts only
 * where the text quotes the line from its first move on, and a single move
 * only when it cannot be a square name (so "the bishop on d6" stays plain).
 */
export function splitMoves(text: string, lines: ReadonlyArray<CardLine> = []): TextPart[] {
  const words = text.split(/(\s+)/);
  const parts: TextPart[] = [];
  let i = 0;
  while (i < words.length) {
    let matched = /^\s*$/.test(words[i]);
    if (matched) parts.push({ text: words[i++] });
    for (let l = 0; l < lines.length && !matched; l++) {
      const sans = lines[l].sans;
      let j = 0;
      const run: number[] = [];
      for (let k = i; k < words.length && j < sans.length; k++) {
        if (/^\s+$/.test(words[k])) continue;
        if (strip(words[k]) !== sans[j]) break;
        run.push(k);
        j++;
      }
      const single = run.length === 1 && !/[KQRBNx+#=O]/.test(sans[0]);
      if (run.length >= 1 && !single) {
        run.forEach((k, index) => {
          if (k > i) parts.push({ text: words.slice(k === run[0] ? i : run[index - 1] + 1, k).join('') });
          const word = words[k];
          const move = strip(word);
          parts.push({ text: move, line: l, index });
          if (word.length > move.length) parts.push({ text: word.slice(move.length) });
        });
        i = run[run.length - 1] + 1;
        matched = true;
      }
    }
    if (!matched) {
      parts.push({ text: words[i] });
      i++;
    }
  }
  // Merge neighbouring plain parts.
  const merged: TextPart[] = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && !('line' in last) && !('line' in p)) last.text += p.text;
    else merged.push({ ...p });
  }
  return merged.filter((p) => p.text.length > 0);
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
  const before = pov(m.scoreBefore, m.color);
  const after = pov(m.scoreAfter, m.color);
  if (before.kind === 'mate' && before.mate > 0) {
    const n = before.mate;
    const mateIn = (n === 1 ? 'mate in one' : `a forced mate in ${n}`) + (m.best && !m.playedWasBest ? ` (${m.best.san})` : '');
    if (after.kind === 'mate' && after.mate > n) return `There was ${mateIn}; after this move it takes ${after.mate}.`;
    if (after.kind !== 'mate' && after.kind !== 'mateGiven') return `There was ${mateIn}. This lets it slip, although the game is still won.`;
  }
  const pawnsLost = Math.round(m.v2.pawnsLost);
  // In a position that was already won or lost the winning chance hardly moves, so say what was given away.
  const decided = m.chanceBefore >= 85 ? 'already won' : m.chanceBefore <= 15 ? 'already lost' : null;
  if (decided && m.v2.objective > m.v2.practical && pawnsLost >= 1) {
    return `The game was ${decided}, but this gave away about ${pawnsLost} pawn${pawnsLost === 1 ? '' : 's'} of value.`;
  }
  return `${cap(names.moverPossessive)} winning chance went from ${Math.round(m.chanceBefore)}% to ${Math.round(m.chanceAfter)}%.`;
}

/** The lines a card about `m` can quote: the opponent's reply line, then the best line. */
export function linesOf(m: MoveReview): CardLine[] {
  const lines: CardLine[] = [];
  if (m.replyLine.length) lines.push({ fen: m.fenAfter, sans: m.replyLine });
  if (m.best && m.best.line.length && !m.playedWasBest) lines.push({ fen: m.fenBefore, sans: m.best.line });
  return lines;
}

/** The card for the move as played. */
export function coachCard(m: MoveReview, cls: MoveClass, names: Names, card: Explanation = explainMove(m, names)): CoachCard {
  return { ...coachCardText(m, cls, names, card), lines: linesOf(m) };
}

function coachCardText(m: MoveReview, cls: MoveClass, names: Names, card: Explanation): CoachCard {
  const best = m.best;
  switch (cls) {
    case 'book':
      return { title: `${m.san} is a book move`, text: 'A known opening move.' };
    case 'best':
      return { title: `${m.san} is the best move`, text: whatItDoes(m.fenBefore, m.uci) ?? 'The engine’s top choice here.' };
    case 'excellent':
      return {
        title: `${m.san} is an excellent move`,
        text: best ? `Almost as strong as the best move, ${best.san}.` : 'Almost as strong as the best move.',
      };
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
  const text = bestCardText(m, card);
  return text && { ...text, lines: m.best ? [{ fen: m.fenBefore, sans: m.best.line }] : [] };
}

function bestCardText(m: MoveReview, card: Explanation): CoachCard | null {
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
