import { Sheet } from './Sheet';

/** Piece symbols used on buttons and in material counts. */
export const GLYPH: Record<string, string> = { p: '♟︎', n: '♞︎', b: '♝︎', r: '♜︎', q: '♛︎' };

const CHOICES = [
  ['q', 'Queen'],
  ['r', 'Rook'],
  ['b', 'Bishop'],
  ['n', 'Knight'],
] as const;

/** Asks which piece a pawn promotes to. Used when recording a game and in Retry. */
export function PromotionSheet(props: { onChoose: (piece: 'q' | 'r' | 'b' | 'n') => void; onCancel: () => void }) {
  return (
    <Sheet label="Promote to" onClose={props.onCancel}>
      <div class="head">
        <span class="ttl">Promote to</span>
      </div>
      <div class="stack">
        {CHOICES.map(([p, label]) => (
          <button key={p} class="btn" onClick={() => props.onChoose(p)}>
            {GLYPH[p]} {label}
          </button>
        ))}
        <button class="btn" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
