import type { GameReport } from '../../core/review/report';
import { MARK_COLOR, kindOf } from './Mark';

const W = 600;
const H = 120;

/** White's winning chance over the game: bone for White, dark for Black. Tap to pick a move. */
export function EvalGraph(props: { report: GameReport; selected?: number; onSelect: (ply: number) => void }) {
  const { whiteWin, moves, turningPoints } = props.report;
  const n = Math.max(1, whiteWin.length - 1);
  const x = (ply: number) => (ply / n) * W;
  const y = (win: number) => H - (win / 100) * H;
  const points = whiteWin.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ');
  const area = `0,${H} ${points} ${W},${H}`;

  function pick(event: MouseEvent) {
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const ply = Math.round(((event.clientX - rect.left) / rect.width) * n);
    props.onSelect(Math.max(0, Math.min(n, ply)));
  }

  return (
    <svg class="eval-graph" viewBox={`0 0 ${W} ${H}`} onClick={pick} role="img" aria-label="White's winning chances over the game">
      <rect x="0" y="0" width={W} height={H} fill="#24211c" />
      <polygon points={area} fill="#e6dfd0" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#787063" stroke-width="1" stroke-dasharray="4 4" />
      {turningPoints.map((p) => (
        <line key={`t${p}`} x1={x(p)} x2={x(p)} y1="0" y2={H} stroke="#787063" stroke-width="1" opacity="0.6" />
      ))}
      {props.selected !== undefined && <line x1={x(props.selected)} x2={x(props.selected)} y1="0" y2={H} stroke="var(--brass)" stroke-width="2" />}
      {moves.map((m) => {
        const k = kindOf(m.judgement, m.missedChance);
        if (!k) return null;
        return <circle key={m.ply} cx={x(m.ply)} cy={y(whiteWin[m.ply])} r="6" fill={MARK_COLOR[k]} stroke="#15130f" stroke-width="2" />;
      })}
    </svg>
  );
}
