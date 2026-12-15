import type { ComponentChildren } from 'preact';
import { Icon } from './Icon';
import { NavBar } from './NavBar';

/** A screen reached from More, with a back button and a large title. */
export function SubPage(props: { title: string; back?: string; backLabel?: string; children: ComponentChildren }) {
  return (
    <div class="screen" style={{ paddingBottom: 'calc(40px + var(--safe-bottom))' }}>
      <NavBar
        left={
          <a class="icon-btn brass" href={props.back ?? '#/more'}>
            <Icon name="back" size={22} stroke={2.2} />
            {props.backLabel ?? 'More'}
          </a>
        }
      />
      <div class="card">
        <h1>{props.title}</h1>
        {props.children}
      </div>
    </div>
  );
}
