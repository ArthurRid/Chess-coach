import { Recovery } from '../components/Recovery';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Chess } from 'chess.js';
import { ChessBoard } from '../../board/ChessBoard';
import { boardStateFor } from '../../board/legal';
import type { BoardState } from '../../board/types';
import { replay } from '../../core/game/model';
import { needsBackup } from '../backup';
import { HomeScreenTip } from '../components/HomeScreenTip';
import { GameRow } from '../components/GameRow';
import { Icon } from '../components/Icon';
import { Mark, kindOf } from '../components/Mark';
import { Sparkline } from '../components/Sparkline';
import { TabBar } from '../components/TabBar';
import { getStore } from '../store';
import { analysedOldestFirst, fmt1, formOf, loadSummaries, opponentOf, type GameSummary } from '../summaries';

function greeting(hour = new Date().getHours()) {
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

interface UpNext {
  label: string;
  title: string;
  text: string;
  button: string;
  href: string;
  board?: BoardState;
  marker?: { square: string; node: ComponentChildren };
}

/** What to do next, in order: finish a game, analyse a game, review the latest analysed game. */
function upNextOf(all: GameSummary[]): UpNext {
  const playing = all.find((s) => !s.game.finished);
  if (playing) {
    const g = playing.game;
    const chess = replay(g);
    return {
      label: 'Up next',
      title: g.moves.length ? `Move ${Math.floor(g.moves.length / 2) + 1} against ${opponentOf(g)}` : `Your game against ${opponentOf(g)}`,
      text: 'This game is still being recorded. Every move so far is saved.',
      button: 'Continue',
      href: `#/game/${g.id}`,
      board: boardStateFor(chess, g.myColor === 'black' ? 'black' : 'white', false),
    };
  }
  const unanalysed = all.find((s) => s.game.finished && !s.report && s.game.moves.length > 0);
  if (unanalysed) {
    const g = unanalysed.game;
    return {
      label: 'Up next',
      title: `Analyse your game against ${opponentOf(g)}`,
      text: `${Math.ceil(g.moves.length / 2)} moves, not reviewed yet. Stockfish checks every move on this phone.`,
      button: 'Analyse',
      href: `#/review/${g.id}`,
      board: boardStateFor(replay(g), g.myColor === 'black' ? 'black' : 'white', false),
    };
  }
  const latest = all.find((s) => s.report);
  if (latest) {
    const g = latest.game;
    const k = latest.keyMove;
    const others = Math.max(0, latest.moments - (k ? 1 : 0));
    const more = others === 0 ? '' : ` ${others === 1 ? 'One more moment' : `${others} more moments`} to review.`;
    const kind = k ? kindOf(k.judgement, k.missedChance, k.playedWasBest) : null;
    return {
      label: 'Up next',
      title: k ? `Move ${k.moveNumber} against ${opponentOf(g)}` : `Your game against ${opponentOf(g)}`,
      text: k
        ? `${k.san} dropped your winning chances from ${Math.round(k.chanceBefore)}% to ${Math.round(k.chanceAfter)}%.${more}`
        : 'No mistakes found in this game. Have a look at the best moves anyway.',
      button: 'Review',
      href: `#/review/${g.id}${k ? `/${k.ply}` : ''}`,
      board: k
        ? {
            fen: k.fenAfter,
            orientation: g.myColor === 'black' ? 'black' : 'white',
            movableColor: null,
            dests: new Map(),
            lastMove: [k.uci.slice(0, 2), k.uci.slice(2, 4)],
            check: new Chess(k.fenAfter).inCheck(),
          }
        : boardStateFor(replay(g), g.myColor === 'black' ? 'black' : 'white', false),
      marker: k && kind ? { square: k.uci.slice(2, 4), node: <Mark kind={kind} size={18} /> } : undefined,
    };
  }
  return {
    label: 'Get started',
    title: 'Record your first game',
    text: 'Tap the moves on the board as you play. After the game, Stockfish shows where it turned and why.',
    button: 'New game',
    href: '#/new',
  };
}

export function HomePage() {
  const [all, setAll] = useState<GameSummary[] | null>(null);

  useEffect(() => {
    void getStore().then(loadSummaries).then(setAll);
  }, []);

  const analysed = all ? analysedOldestFirst(all) : [];
  const last10 = analysed.slice(-10);
  const form = formOf(last10, analysed.slice(-20, -10));
  const next = all ? upNextOf(all) : null;
  const backupDue = all ? needsBackup(all.length) : false;

  return (
    <div class="screen with-cta">
      <div class="title-row" style={{ paddingTop: '14px' }}>
        <h1 class="large-title">{greeting()}</h1>
        {all && all.length > 0 && (
          <a href="#/more" class={`backup-state${backupDue ? ' warn' : ''}`}>
            {backupDue ? <><Icon name="alert" size={14} /> Back up</> : <><Icon name="check" size={14} /> Backed up</>}
          </a>
        )}
      </div>

      <div class="pad">
        <Recovery />
        {all && <HomeScreenTip hasGames={all.length > 0} />}
        {next && (
          <div class={`upnext${next.board ? '' : ' no-thumb'}`}>
            {next.board && (
              <a class="thumb" href={next.href} aria-hidden="true" tabIndex={-1}>
                <ChessBoard state={next.board} coordinates={false} thumb marker={next.marker} />
              </a>
            )}
            <div class="text">
              <div class="label brass">{next.label}</div>
              <h3>{next.title}</h3>
              <p class="p">{next.text}</p>
              <a class="btn primary" href={next.href}>
                {next.button}
              </a>
            </div>
          </div>
        )}

        {last10.length > 0 && (
          <>
            <div class="section-head">
              <h2>Your form</h2>
              <a href="#/progress">
                Progress <Icon name="chevron" size={15} stroke={2.2} />
              </a>
            </div>
            <div class="form">
              <div>
                <b>{fmt1(form.accuracy)}</b>
                <span>
                  accuracy{' '}
                  {form.change !== null && (
                    <span class={form.change >= 0 ? 'up' : 'down'}>
                      {form.change >= 0 ? '+' : '−'}
                      {Math.abs(form.change).toFixed(1)}
                    </span>
                  )}
                </span>
              </div>
              <div>
                <b>{fmt1(form.blunders)}</b>
                <span>blunders / game</span>
              </div>
              <div>
                <b>{analysed.length}</b>
                <span>{analysed.length === 1 ? 'game' : 'games'}</span>
              </div>
            </div>
            <Sparkline values={last10.map((s) => s.accuracy!)} />
          </>
        )}

        {all && all.length > 0 && (
          <>
            <div class="section-head">
              <h2>Recent games</h2>
              <a href="#/games">
                All <Icon name="chevron" size={15} stroke={2.2} />
              </a>
            </div>
            {all.slice(0, 3).map((s) => (
              <GameRow key={s.game.id} s={s} />
            ))}
          </>
        )}
        {all === null && <p class="muted" style={{ marginTop: '24px' }}>Loading…</p>}
      </div>

      <div class="sticky-cta">
        <a class="btn primary large" href="#/new">
          <Icon name="plus" size={20} stroke={2.2} /> New game
        </a>
      </div>
      <TabBar active="home" />
    </div>
  );
}
