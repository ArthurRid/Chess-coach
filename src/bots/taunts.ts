import type { Chess, Move } from 'chess.js';
import type { GameResult, PlayerColor } from '../core/game/model';

export const events = [
  'lostQueen', 'tookQueen', 'checked', 'check', 'castle', 'theyCastle',
  'promote', 'theyPromote', 'tookRook', 'lostRook', 'freePiece', 'gavePiece',
  'passant', 'theyPassant', 'fork', 'forked', 'win', 'loss', 'draw', 'slow',
] as const;
export type Taunt = typeof events[number];
type Lines = Record<Taunt, string>;

export const taunts = new Map<string, Lines>([
  ['pip', {
    lostQueen: 'BRO WHAT THE FUCK THAT WAS MY WHOLE STRATEGY.',
    tookQueen: 'My queen just got verified. Yours got deleted.',
    checked: 'MY KING? Bro, talk to my queen.',
    check: 'CHECK. Why am I standing up?',
    castle: 'King’s in bed. Queen’s going clubbing.',
    theyCastle: 'Bro changed addresses. My queen has maps.',
    promote: 'I CAN PICK A PIECE? I’m actually shaking.',
    theyPromote: 'You got an upgrade? MY QUEEN WANTS ONE.',
    tookRook: 'Yoink. My queen needed a parking spot.',
    lostRook: 'That was her emotional support tower.',
    freePiece: 'FREE PIECE. Chat, I’m seeing the matrix.',
    gavePiece: 'My hand moved before I finished the thought.',
    passant: 'I JUST DID THE FRENCH THING. I’M GEEKING.',
    theyPassant: 'BRO HE WAS NEXT TO YOU. NEXT TO YOU.',
    fork: 'KING AND QUEEN. MY HORSE IS TWEAKING TOO.',
    forked: 'GET THAT HORSE AWAY FROM MY GIRL.',
    win: 'I WON. Hold on, I need to sit down.',
    loss: 'Best of three. Best of five. DON’T LEAVE.',
    draw: 'Half a point? I burned 900 calories.',
    slow: 'I’ve played this out 12 times. Different ending every time.',
  }],
  ['ladder-600', {
    lostQueen: 'ChatGPT apologizes for the confusion.',
    tookQueen: 'It said take your queen. I asked twice.',
    checked: 'ChatGPT, urgent. The little man is red.',
    check: 'It said “check.” I thought it meant my spelling.',
    castle: 'I followed the tutorial and two pieces moved.',
    theyCastle: 'Wait. I need to upload a new screenshot.',
    promote: 'It gave me four options. I hate options.',
    theyPromote: 'ChatGPT, update the piece count. Again.',
    tookRook: 'Your rook was first on the bulleted list.',
    lostRook: 'It assumed I still had that rook.',
    freePiece: 'I copied the move. Even the little x.',
    gavePiece: 'Oh. That was an example of what NOT to do.',
    passant: 'I pasted the French bit and it worked.',
    theyPassant: 'I reported a bug. Apparently it’s French.',
    fork: 'I asked for one target. It gave me two.',
    forked: 'ChatGPT, save both. Don’t tell me it depends.',
    win: 'We did it. I’m in charge of the screenshots.',
    loss: 'It wants to know if the answer was helpful.',
    draw: 'We split the point. Do I have to split mine with ChatGPT?',
    slow: 'Even the free version would’ve replied by now.',
  }],
  ['benny', {
    lostQueen: 'I said you COULD take her. See? Right again.',
    tookQueen: 'I’d ask for a second opinion, but she’s gone.',
    checked: 'Yes, I see it. I saw it before you did.',
    check: 'Your king and I agree. You should move.',
    castle: 'I like my king where I like my opinions. Safe.',
    theyCastle: 'Good. You finally took my advice.',
    promote: 'My pawn just got promoted for agreeing with me.',
    theyPromote: 'New piece, same person making the decisions.',
    tookRook: 'You left a rook there. I corrected it.',
    lostRook: 'That rook and I had a difference of opinion.',
    freePiece: 'You can call it a sacrifice if that helps.',
    gavePiece: 'That was a test. You barely passed.',
    passant: 'Yes, it’s legal. Go ahead and look it up.',
    theyPassant: 'I know the rule. I was checking if you did.',
    fork: 'Two problems. I’m right about both.',
    forked: 'I’ll admit the horse has a point. One.',
    win: 'I hate to say I told you so. Actually, I love it.',
    loss: 'Fine. You won. I was right that you could.',
    draw: 'We’re equally right. This is new for me.',
    slow: 'Take your time. I’ve already rehearsed your apology.',
  }],
  ['rosa', {
    lostQueen: 'I LOOK DOWN FOR ONE BITE AND SHE’S GONE?',
    tookQueen: 'Your queen came with fries. Lovely.',
    checked: 'CAN I CHEW IN PEACE FOR TEN SECONDS?',
    check: 'Check. Now let me finish the damn burger.',
    castle: 'King’s tucked away. Where’s my sauce?',
    theyCastle: 'OI. COME OUT. I’VE GOT FOOD GETTING COLD.',
    promote: 'My pawn made it. I’m ordering dessert.',
    theyPromote: 'YOU CAN’T JUST GET REFILLS.',
    tookRook: 'Crunchy outside. Bit dry in the middle.',
    lostRook: 'That rook was holding my drink, you prick.',
    freePiece: 'If you leave it on my plate, I’m eating it.',
    gavePiece: 'GREASE ON THE SCREEN. That’s a misclick.',
    passant: 'Stole a chip off your plate on the way past.',
    theyPassant: 'WHO THE HELL TAKES A PAWN SIDEWAYS?',
    fork: 'Finally, a fork. I’ve been eating with my hands.',
    forked: 'PUT THE FORK DOWN. THAT’S MY QUEEN.',
    win: 'GG. I’m still pissed about the fries.',
    loss: 'I’M DONE. Rematch after dinner.',
    draw: 'Half each? I ordered a whole bloody pizza.',
    slow: 'My delivery driver has made more moves than you.',
  }],
  ['ladder-1200', {
    lostQueen: 'She wanted a quiet life. I respect that.',
    tookQueen: 'I’ve escorted your queen off the premises.',
    checked: 'Heard. Turning the heat down a little.',
    check: 'Just a gentle simmer. Mind your king.',
    castle: 'King’s safe. Back to the kitchen.',
    theyCastle: 'A little shelter. Good for you.',
    promote: 'Started as a pawn. Now we’re cooking.',
    theyPromote: 'Nice work. I let that one rise too long.',
    tookRook: 'Sorry about the rook. Recipe called for one.',
    lostRook: 'Fair enough. I left it on the heat too long.',
    freePiece: 'I gave it a minute. Nobody came to collect it.',
    gavePiece: 'A little offering to keep the peace.',
    passant: 'Just a pinch of French technique.',
    theyPassant: 'Ah, the French method. Respect.',
    fork: 'Two at once. I was hoping to avoid a scene.',
    forked: 'That fork was meant for the salad.',
    win: 'Dinner’s ready. Sorry it had to be you.',
    loss: 'You cooked. I’ll do the dishes.',
    draw: 'Peace at last. Grab a plate.',
    slow: 'Low and slow. I can respect that.',
  }],
  ['marguerite', {
    lostQueen: 'Awooooo… *looks under the sofa*',
    tookQueen: 'WOOF! *buries your queen in the garden*',
    checked: 'Grrr… *stands in front of the king*',
    check: 'WOOF! *herds your king*',
    castle: 'Ruff. *curls up beside the rook*',
    theyCastle: 'Arf? *sniffs the corner*',
    promote: 'WOOF WOOF! *big paws now*',
    theyPromote: 'Hrrr? *sniffs the newcomer*',
    tookRook: 'Cronch. *spits out a tiny brick*',
    lostRook: 'Whine… *brings back a stick instead*',
    freePiece: 'Yip! *catches it midair*',
    gavePiece: 'Woof? *waits for you to throw it back*',
    passant: 'Arf! *snatches it on the run*',
    theyPassant: 'Huh? *checks behind both paws*',
    fork: 'WOOF! *chases two squirrels at once*',
    forked: 'GRRR. *barks at the horse*',
    win: 'A-WOOOO! *victory zoomies*',
    loss: '…woof. *puts chin on your knee*',
    draw: 'Boop. *offers a paw*',
    slow: 'Woof. *drops a wet tennis ball in your lap*',
  }],
  ['ladder-2400', {
    lostQueen: 'Now you’ll have to beat me without that excuse.',
    tookQueen: 'She was the only one giving me trouble.',
    checked: 'Your king must be proud. Mine barely noticed.',
    check: 'I’ll narrow down your choices for you.',
    castle: 'That concludes my concessions to caution.',
    theyCastle: 'Thank you. I was wondering which side to attack.',
    promote: 'Even my pawns have career plans.',
    theyPromote: 'An impressive journey. Enjoy the arrival.',
    tookRook: 'You can stop calculating that file now.',
    lostRook: 'You’ve won a rook. Try winning the game.',
    freePiece: 'I prefer opponents who make me work for those.',
    gavePiece: 'Keep it. Let’s see what you can do with it.',
    passant: 'You skipped a square. I didn’t.',
    theyPassant: 'You know the rules. That’s a start.',
    fork: 'Your royal family has a scheduling conflict.',
    forked: 'A fine fork. Can you play the position after it?',
    win: 'Exactly as advertised.',
    loss: 'Save the game. Nobody will believe you.',
    draw: 'Half a point against me. Frame it.',
    slow: 'I’ve had time to prepare for our next game.',
  }],
]);

// Events are named from the bot's perspective. The board is just after the move.
export function moveEvent(board: Chess, move: Move, player: PlayerColor): Taunt | undefined {
  const bot = move.color !== player[0];
  if (move.captured === 'q') return bot ? 'tookQueen' : 'lostQueen';
  if (move.promotion) return bot ? 'promote' : 'theyPromote';
  if (move.isEnPassant()) return bot ? 'passant' : 'theyPassant';
  if (move.isKingsideCastle() || move.isQueensideCastle()) return bot ? 'castle' : 'theyCastle';
  if (move.piece === 'n' && board.isCheck()) {
    const attacks = (type: 'k' | 'q') => board.findPiece({ type, color: board.turn() })
      .some(square => board.attackers(square, move.color).includes(move.to));
    if (attacks('k') && attacks('q')) return bot ? 'fork' : 'forked';
  }
  if (move.captured === 'r') return bot ? 'tookRook' : 'lostRook';
  if (board.isCheck()) return bot ? 'check' : 'checked';
  if ((move.captured === 'n' || move.captured === 'b') && !board.isAttacked(move.to, board.turn())) {
    return bot ? 'freePiece' : 'gavePiece';
  }
  return undefined;
}

export function endEvent(result: GameResult, player: PlayerColor): Taunt | undefined {
  if (result === '*') return undefined;
  if (result === '1/2-1/2') return 'draw';
  return (result === '1-0') === (player === 'white') ? 'loss' : 'win';
}
