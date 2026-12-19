import { useEffect, useRef, useState } from 'preact/hooks';
import type { Chess, Move } from 'chess.js';
import type { SavedGame } from '../core/game/model';
import { endEvent, moveEvent, taunts, type Taunt } from '../bots/taunts';
import { openingLines } from '../bots/profiles';

export function useBotSpeech(game: SavedGame | null | undefined, paused: boolean) {
  const id = game?.id;
  const lines = game?.bot && taunts.get(game.bot.id);
  const player = game?.myColor;
  const ply = game?.moves.length ?? 0;
  const seen = useRef(new Set<Taunt>());
  const [speech, setSpeech] = useState<{event: Taunt; ply: number; time: number} | null>(null);

  useEffect(() => {
    seen.current.clear();
    setSpeech(null);
  }, [id]);

  function speak(event: Taunt, at: number) {
    if (seen.current.has(event)) return;
    if (speech && Date.now() - speech.time < 3500) {
      // A quick reply should not immediately erase a punchline.
      if (speech.event === 'lostQueen' || speech.event === 'tookQueen') return;
      if (event !== 'lostQueen' && event !== 'tookQueen' && speech.event !== 'slow') return;
    }
    seen.current.add(event);
    setSpeech({ event, ply: at, time: Date.now() });
  }

  function onMove(board: Chess, move: Move) {
    if (!lines || !player) return;
    const event = moveEvent(board, move, player);
    if (event) speak(event, ply + 1);
    else if (speech?.event === 'slow') setSpeech(null);
  }

  useEffect(() => {
    if (!speech) return;
    if (ply < speech.ply || game?.finished) {
      setSpeech(null);
      return;
    }
    const timer = setTimeout(() => setSpeech(null), Math.max(0, speech.time + 6000 - Date.now()));
    return () => clearTimeout(timer);
  }, [speech, ply, game?.finished]);

  const myTurn = player === (ply % 2 ? 'black' : 'white');
  useEffect(() => {
    if (!lines || paused || !myTurn || game?.finished || seen.current.has('slow')) return;
    const timer = setTimeout(() => {
      if (!document.hidden) speak('slow', ply);
    }, 45000);
    return () => clearTimeout(timer);
  }, [id, ply, paused, myTurn, game?.finished, lines]);

  const ending = game?.finished && player ? endEvent(game.result, player) : undefined;
  const opening = game?.bot && !game.finished && ply < 2 ? openingLines.get(game.bot.id) : undefined;
  const event = game?.finished ? ending : speech && ply >= speech.ply ? speech.event : undefined;
  return { onMove, line: event && lines ? lines[event] : opening, custom: !!lines };
}
