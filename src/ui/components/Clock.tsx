import { useEffect, useState } from 'preact/hooks';
import { digits, controlLabel, type Control } from '../../core/game/clock';
import { Sheet } from './Sheet';
import { Icon } from './Icon';

function Dial() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2"/>
  </svg>;
}

export function ClockFace({active, ms, since, base}: {active: boolean; ms: number; since: number; base: number}) {
  const [, tick] = useState(0);
  const left = Math.max(0, ms - (active ? Math.max(0, Date.now() - since) : 0));
  const fast = left <= 11000;
  useEffect(() => {
    if (!active || !base) return;
    const refresh = () => tick(n => n + 1);
    const id = setInterval(refresh, fast ? 50 : 200);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', refresh); };
  }, [active, base, fast]);
  const low = base && left <= Math.min(60000, Math.max(10000, base * 100));
  return <span role="timer" class={'clock-face' + (active ? ' running' : '') + (low ? ' low' : '')}>
    {active && <Dial/>}{base ? digits(left) : '∞'}
  </span>;
}

const groups = [
  ['Bullet', [[60,0],[60,1],[120,1]]],
  ['Blitz', [[180,0],[180,2],[300,0]]],
  ['Rapid', [[600,0],[900,10],[1800,0]]],
] as const;

export function TimePicker({value, choose}: {value: Control; choose: (v: Control) => void}) {
  const [open, show] = useState(false);
  const [custom, expand] = useState(false);
  const [fields, edit] = useState(['10','0','0']);
  const [min, sec, increment] = fields.map(Number);
  const base = min * 60 + sec;
  const valid = fields.every(s => /^\d+$/.test(s)) && sec < 60 && base > 0 && base <= 10800 && increment <= 60;
  function select(v: Control) { choose(v); show(false); }
  return <>
    <button type="button" class="btn time-trigger" aria-haspopup="dialog" onClick={() => {
      edit([Math.floor((value.base || 600)/60), value.base % 60, value.increment].map(String));
      expand(false);
      show(true);
    }}><Dial/>Time control <strong>{controlLabel(value)}</strong><Icon name="chevron" size={16}/></button>
    {open && <Sheet label="Time control" onClose={() => show(false)}>
      <div class="head"><span class="ttl">Time control</span>
        <button type="button" class="icon-btn" style={{marginLeft:'auto'}} aria-label="Close" onClick={() => show(false)}><Icon name="close"/></button>
      </div>
      <div class="time-options">
        {groups.map(([name, options]) => <section key={name}>
          <h3>{name}</h3>
          <div>{options.map(([base, increment]) => <button type="button" class="btn" key={base+'-'+increment}
            aria-pressed={value.base === base && value.increment === increment} onClick={() => select({base,increment})}>
            {controlLabel({base,increment})}</button>)}</div>
        </section>)}
        <div>
          <button type="button" class="btn" aria-pressed={!value.base} onClick={() => select({base:0,increment:0})}>Unlimited</button>
          <button type="button" class="btn" aria-expanded={custom} onClick={() => expand(!custom)}>Custom</button>
        </div>
        {custom && <>
          <div>{['Minutes','Seconds','Bonus (sec)'].map((label,i) => <label key={label}>{label}
            <input inputMode="numeric" maxLength={3} value={fields[i]} onInput={e => {
              const next = [...fields]; next[i] = e.currentTarget.value; edit(next);
            }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (valid) select({base,increment}); } }}/>
          </label>)}</div>
          <button class="btn primary" type="button" disabled={!valid} onClick={() => select({base,increment})}>
            {valid ? 'Use ' + controlLabel({base, increment}) : '1s–180 min · 0–60s bonus'}</button>
        </>}
        <small>3 + 2 gives each player 3 minutes, plus 2 seconds after every move.</small>
      </div>
    </Sheet>}
  </>;
}
