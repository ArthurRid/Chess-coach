import type { Judgement } from '../../core/lichess/advice';

export type MarkKind = 'best' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed';

export const MARK_COLOR: Record<MarkKind, string> = {
  best: 'var(--best)',
  inaccuracy: 'var(--inaccuracy)',
  mistake: 'var(--mistake)',
  blunder: 'var(--blunder)',
  missed: 'var(--missed)',
};

export const MARK_WORD: Record<MarkKind, string> = {
  best: 'Best move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  missed: 'Missed chance',
};

const GLYPH: Record<Exclude<MarkKind, 'best'>, string> = { inaccuracy: '?!', mistake: '?', blunder: '??', missed: '!' };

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
      {props.kind === 'best' ? (
        <svg width={s * 0.62} height={s * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 12.5l4 4L18 8" />
        </svg>
      ) : (
        <span style={{ fontSize: `${s * (GLYPH[props.kind].length > 1 ? 0.42 : 0.56)}px` }}>{GLYPH[props.kind]}</span>
      )}
    </span>
  );
}
