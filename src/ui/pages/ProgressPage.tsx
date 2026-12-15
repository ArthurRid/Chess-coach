import { useEffect, useState } from 'preact/hooks';
import { Mark, type MarkKind } from '../components/Mark';
import { TabBar } from '../components/TabBar';
import { getStore } from '../store';
import { analysedOldestFirst, fmt1, formOf, loadSummaries, type GameSummary } from '../summaries';

type Range = 'last10' | 'months3' | 'all';
const RANGES: Array<[Range, string]> = [
  ['last10', 'Last 10'],
  ['months3', '3 months'],
  ['all', 'All'],
];
const PHASES = [
  ['opening', 'Opening'],
  ['middlegame', 'Middlegame'],
  ['endgame', 'Endgame'],
] as const;

function pick(analysed: GameSummary[], range: Range): { games: GameSummary[]; previous: GameSummary[] } {
  if (range === 'last10') return { games: analysed.slice(-10), previous: analysed.slice(-20, -10) };
  if (range === 'all') return { games: analysed, previous: [] };
  const from = Date.now() - 91 * 86_400_000;
  const games = analysed.filter((s) => s.game.createdAt >= from);
  const before = analysed.filter((s) => s.game.createdAt < from);
  return { games, previous: before.slice(-games.length) };
}

/** Accuracy per game as dots, with the average of the last 5 games as a brass line. */
function Chart(props: { games: GameSummary[] }) {
  const acc = props.games.map((s) => s.accuracy!);
  const W = 360;
  const H = 190;
  const L = 28;
  const T = 8;
  const B = 160;
  const lo = Math.max(0, Math.floor((Math.min(...acc) - 3) / 10) * 10);
  const hi = Math.min(100, Math.ceil((Math.max(...acc) + 3) / 10) * 10);
  const x = (i: number) => L + 8 + (acc.length === 1 ? (W - L - 16) / 2 : (i * (W - L - 16)) / (acc.length - 1));
  const y = (a: number) => T + ((hi - a) / (hi - lo || 1)) * (B - T);
  const rolling = acc.map((_, i) => {
    const w = acc.slice(Math.max(0, i - 4), i + 1);
    return w.reduce((t, v) => t + v, 0) / w.length;
  });
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += 10) ticks.push(t);
  const fmt = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Accuracy per game">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="#2e2b25" />
          <text class="ax" x="0" y={y(t) + 4}>
            {t}
          </text>
        </g>
      ))}
      {acc.length > 1 && <polyline fill="none" stroke="var(--brass)" stroke-width="2.5" stroke-linejoin="round" points={rolling.map((a, i) => `${x(i)},${y(a)}`).join(' ')} />}
      {acc.map((a, i) => (
        <circle key={i} cx={x(i)} cy={y(a)} r="3.6" fill="#a8a091" />
      ))}
      <text class="ax" x={x(0)} y={H - 6}>
        {fmt(props.games[0].game.createdAt)}
      </text>
      {acc.length > 1 && (
        <text class="ax" x={W} y={H - 6} text-anchor="end">
          {fmt(props.games[props.games.length - 1].game.createdAt)}
        </text>
      )}
    </svg>
  );
}

export function ProgressPage() {
  const [all, setAll] = useState<GameSummary[] | null>(null);
  const [range, setRange] = useState<Range>('last10');
  useEffect(() => {
    void getStore().then(loadSummaries).then(setAll);
  }, []);

  const analysed = all ? analysedOldestFirst(all) : [];
  const { games, previous } = pick(analysed, range);
  const form = formOf(games, previous);

  const phase = PHASES.map(([key, label]) => {
    const vals = games.map((s) => s.report!.phaseAccuracy[s.side][key]).filter((v): v is number => v !== undefined);
    return { key, label, value: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null };
  }).filter((p) => p.value !== null);
  const lowest = phase.length > 1 ? phase.reduce((a, b) => (b.value! < a.value! ? b : a)).key : null;

  const perGame: Array<[MarkKind, string, number | null]> = [
    ['inaccuracy', 'Inaccuracies', form.inaccuracies],
    ['mistake', 'Mistakes', form.mistakes],
    ['blunder', 'Blunders', form.blunders],
    ['missed', 'Missed chances', form.missed],
  ];

  return (
    <div class="screen with-tabs">
      <div class="title-row" style={{ paddingTop: '14px' }}>
        <h1 class="large-title">Progress</h1>
      </div>
      <div class="pad">
        {all !== null && analysed.length === 0 ? (
          <div class="empty-state">
            <h3>Nothing to show yet</h3>
            <p>Analyse a finished game and your accuracy, mistakes and phases appear here.</p>
          </div>
        ) : (
          <>
            <div class="segmented" style={{ marginTop: '16px' }}>
              {RANGES.map(([r, label]) => (
                <button key={r} class={range === r ? 'on' : ''} onClick={() => setRange(r)}>
                  {label}
                </button>
              ))}
            </div>
            {games.length === 0 ? (
              <p class="muted" style={{ marginTop: '20px' }}>
                No analysed games in this period.
              </p>
            ) : (
              <>
                <div class="form" style={{ marginTop: '20px' }}>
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
                    <b>{games.length}</b>
                    <span>games analysed</span>
                  </div>
                </div>
                <Chart games={games} />
                <div class="legend">
                  <span>
                    <span class="dot" />
                    each game
                  </span>
                  <span>
                    <span class="line" />
                    5-game average
                  </span>
                </div>

                {phase.length > 0 && (
                  <>
                    <div class="section-head">
                      <h2>Where you lose points</h2>
                    </div>
                    {phase.map((p) => (
                      <div key={p.key} class="phase">
                        <span>{p.label}</span>
                        <div class="bar">
                          <div class={p.key === lowest ? 'low' : ''} style={{ width: `${p.value}%` }} />
                        </div>
                        <span class="n">{Math.round(p.value!)}</span>
                      </div>
                    ))}
                    <p class="muted small" style={{ marginTop: '6px' }}>
                      Average accuracy in each phase of the game. The lowest is highlighted.
                    </p>
                  </>
                )}

                <div class="section-head">
                  <h2>Per game</h2>
                </div>
                {perGame.map(([k, label, v]) => (
                  <div key={k} class="row" style={{ cursor: 'default' }}>
                    <Mark kind={k} size={26} />
                    <span class="main">
                      <div class="t">{label}</div>
                    </span>
                    <span style={{ fontWeight: 800, fontSize: '17px' }}>{fmt1(v)}</span>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
      <TabBar active="progress" />
    </div>
  );
}
