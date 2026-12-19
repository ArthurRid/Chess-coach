import { useState } from 'preact/hooks';

const key = 'chess-coach.premoves';
let enabled = true;
try {
  enabled = localStorage.getItem(key) !== 'off';
} catch { /* Storage is optional. */ }

export function usePremoves() {
  const [on, setOn] = useState(enabled);
  return [on, () => {
    enabled = !on;
    setOn(enabled);
    try {
      localStorage.setItem(key, enabled ? 'on' : 'off');
    } catch { /* Keep this session's choice. */ }
  }] as const;
}
