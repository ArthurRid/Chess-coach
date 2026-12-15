import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

/** Bottom sheet that slides up over the screen. Tapping outside closes it. */
export function Sheet(props: { onClose: () => void; children: ComponentChildren; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]);
  return (
    <>
      <div class="sheet-backdrop" onClick={props.onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={props.label}>
        <div class="grab" />
        {props.children}
      </div>
    </>
  );
}
