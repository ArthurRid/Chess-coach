/**
 * A small, hand-written library of chess principles. Each is linked to a
 * pattern the app can detect; the library will grow in later stages.
 */
export type PrincipleId =
  | 'blunderCheck'
  | 'opponentThreat'
  | 'checksCapturesThreats'
  | 'forks'
  | 'kingSafety'
  | 'developFirst'
  | 'punishMistakes'
  | 'keepAdvantage';

export const PRINCIPLES: Record<PrincipleId, { title: string; text: string }> = {
  blunderCheck: {
    title: 'Do a blunder check before every move',
    text: 'Before you let go of the piece, look at the square it lands on and at every piece you leave behind: is anything attacked and not defended, or attacked by a cheaper piece?',
  },
  opponentThreat: {
    title: "Ask what your opponent wants",
    text: "After every move of your opponent, ask: what does that move attack, and what would they play next if it were their turn again? Deal with the threat before carrying on with your own plan.",
  },
  checksCapturesThreats: {
    title: 'Look at checks, captures and threats first',
    text: 'In every position, list your forcing moves first: every check, every capture, and every move that makes a threat. Tactics are found there, and strong players check them every move.',
  },
  forks: {
    title: 'Watch for forks',
    text: 'A fork is one piece attacking two targets at once, so only one can be saved. Knights are the classic forking piece. Be careful when your king, queen and rooks stand a knight jump apart.',
  },
  kingSafety: {
    title: 'Keep your king safe',
    text: 'Castle early and be careful about moving the pawns in front of your king. When the opponent brings pieces towards your king, count attackers and defenders before doing anything else.',
  },
  developFirst: {
    title: 'Develop your pieces before going on adventures',
    text: 'In the opening, bring out knights and bishops, castle, and connect your rooks. Moving the same piece twice or bringing the queen out early gives your opponent free time.',
  },
  punishMistakes: {
    title: 'When your opponent errs, look for the punishment',
    text: "A surprising or loose move from your opponent is a signal: stop and check whether something can now be won. Most games are decided by who punishes the other's mistakes.",
  },
  keepAdvantage: {
    title: 'When you are winning, keep it simple',
    text: 'When ahead, trade pieces (not pawns), remove your opponent\'s counterplay, and choose safe moves over spectacular ones. Check your opponent\'s threats before every move.',
  },
};
