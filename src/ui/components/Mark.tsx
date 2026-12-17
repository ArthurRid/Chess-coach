import type { JSX } from 'preact';
import type { Judgement } from '../../core/lichess/advice';

export type MarkKind = 'book' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed';

export const MARK_COLOR: Record<MarkKind, string> = {
  book: 'var(--book)',
  good: 'var(--good)',
  best: 'var(--best)',
  excellent: 'var(--excellent)',
  inaccuracy: 'var(--inaccuracy)',
  mistake: 'var(--mistake)',
  blunder: 'var(--blunder)',
  missed: 'var(--missed)',
};

export const MARK_WORD: Record<MarkKind, string> = {
  book: 'Book move',
  good: 'Good move',
  best: 'Best move',
  excellent: 'Excellent move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  missed: 'Missed chance',
};

const GLYPH: Partial<Record<MarkKind, string>> = { inaccuracy: '?!', mistake: '?', blunder: '??', missed: '!' };

const ICON: Partial<Record<MarkKind, JSX.Element>> = {
  best: <path d="M6 12.5l4 4L18 8" />,
  excellent: <path d="M6.5 12.5l3.8 3.8L17.5 8.5" />,
  good: <path d="M7 12.5l3.5 3.5L17 9" />,
  book: <path d="M4 5.5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5.5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z" />,
};

export function kindOf(judgement: Judgement | null, missedChance = false, playedWasBest = false): MarkKind | null {
  if (judgement === 'Blunder') return 'blunder';
  if (judgement === 'Mistake') return 'mistake';
  if (judgement === 'Inaccuracy') return 'inaccuracy';
  if (missedChance) return 'missed';
  if (playedWasBest) return 'best';
  return null;
}

/** Solid round move-quality symbol: colour + chess mark, readable without colour too. */
export function Mark(props: { kind: MarkKind; size?: number }) {
  const s = props.size ?? 24;
  const label = MARK_WORD[props.kind];
  return (
    <span class="mark" role="img" aria-label={label} title={label} style={{ width: `${s}px`, height: `${s}px`, background: MARK_COLOR[props.kind] }}>
      {ICON[props.kind] ? (
        <svg width={s * 0.62} height={s * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={props.kind === 'book' ? 2.4 : 3.2} stroke-linecap="round" stroke-linejoin="round">
          {ICON[props.kind]}
        </svg>
      ) : (
        <span style={{ fontSize: `${s * (GLYPH[props.kind]!.length > 1 ? 0.42 : 0.56)}px` }}>{GLYPH[props.kind]}</span>
      )}
    </span>
  );
}
