/** A small line of values in time order; the latest value is the brass dot. */
export function Sparkline(props: { values: number[] }) {
  const v = props.values;
  if (v.length < 2) return null;
  const W = 400;
  const H = 44;
  const lo = Math.min(...v) - 2;
  const hi = Math.max(...v) + 2;
  const x = (i: number) => 4 + (i * (W - 8)) / (v.length - 1);
  const y = (a: number) => H - 4 - ((a - lo) / (hi - lo)) * (H - 8);
  const last = v.length - 1;
  return (
    <svg class="sparkline" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline fill="none" stroke="var(--brass)" stroke-width="2" stroke-linejoin="round" points={v.map((a, i) => `${x(i)},${y(a)}`).join(' ')} />
      {v.map((a, i) =>
        i === last ? null : <circle key={i} cx={x(i)} cy={y(a)} r="2.4" fill="currentColor" />,
      )}
      <circle cx={x(last)} cy={y(v[last])} r="4" fill="var(--brass)" />
    </svg>
  );
}
