import type { GameReport } from '../../core/review/report';

const W = 600;
const H = 140;

const COLORS: Record<string, string> = {
  Inaccuracy: '#56b4e9',
  Mistake: '#e69f00',
  Blunder: '#d55e00',
};

/** White's winning chance over the game. Tap anywhere to jump to that move. */
export function EvalGraph(props: { report: GameReport; selected: number; onSelect: (ply: number) => void }) {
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
      <rect x="0" y="0" width={W} height={H} class="graph-black" />
      <polygon points={area} class="graph-white" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} class="graph-mid" />
      {turningPoints.map((p) => (
        <line key={`t${p}`} x1={x(p)} x2={x(p)} y1="0" y2={H} class="graph-turning" />
      ))}
      <polyline points={points} class="graph-line" />
      {moves
        .filter((m) => m.judgement)
        .map((m) => (
          <circle key={m.ply} cx={x(m.ply)} cy={y(whiteWin[m.ply])} r="5" fill={COLORS[m.judgement!]} />
        ))}
      <line x1={x(props.selected)} x2={x(props.selected)} y1="0" y2={H} class="graph-cursor" />
    </svg>
  );
}
