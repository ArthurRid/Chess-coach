import type { ComponentChildren } from 'preact';

/** iOS-style navigation bar: a control on each side and a centred title with an optional subtitle. */
export function NavBar(props: { left?: ComponentChildren; title?: ComponentChildren; subtitle?: ComponentChildren; right?: ComponentChildren }) {
  return (
    <header class="navbar">
      <div class="side">{props.left}</div>
      <div class="center">
        {props.title && <div class="t">{props.title}</div>}
        {props.subtitle && <div class="s">{props.subtitle}</div>}
      </div>
      <div class="side right">{props.right}</div>
    </header>
  );
}
