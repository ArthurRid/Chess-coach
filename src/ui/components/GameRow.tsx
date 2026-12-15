import { OUTCOME_WORD, dayLabel, fmt1, moveCount, versus, type GameSummary } from '../summaries';
import { Icon } from './Icon';

/** One game in a list: result chip, opponent, day and length, and accuracy when analysed. */
export function GameRow(props: { s: GameSummary }) {
  const { game, outcome, accuracy } = props.s;
  const href = game.finished ? (props.s.report ? `#/review/${game.id}` : `#/game/${game.id}`) : `#/game/${game.id}`;
  return (
    <a class="row" href={href}>
      <span class={`chip ${outcome}`}>{OUTCOME_WORD[outcome]}</span>
      <span class="main">
        <div class="t">{versus(game)}</div>
        <div class="s">
          {dayLabel(game.createdAt)} · {moveCount(game)}
          {game.finished && !props.s.report ? ' · not analysed' : ''}
        </div>
      </span>
      {accuracy !== null ? <span class="num">{fmt1(accuracy)}</span> : <span class="chev"><Icon name="chevron" size={18} /></span>}
    </a>
  );
}
