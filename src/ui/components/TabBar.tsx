import { Icon, type IconName } from './Icon';

export type Tab = 'home' | 'games' | 'progress' | 'more';

const TABS: Array<[Tab, IconName, string, string]> = [
  ['home', 'home', 'Home', '#/'],
  ['games', 'games', 'Games', '#/games'],
  ['progress', 'progress', 'Progress', '#/progress'],
  ['more', 'more', 'More', '#/more'],
];

export function TabBar(props: { active: Tab; showPlay?: boolean }) {
  return (
    <nav class="tabbar" aria-label="Main">
      {props.showPlay && (
        <div class="home-play">
          <a class="btn primary large play-action" href="#/new">Play</a>
        </div>
      )}
      <div class="inner">
        {TABS.map(([tab, icon, label, href]) => (
          <a key={tab} href={href} class={tab === props.active ? 'on' : ''} aria-current={tab === props.active ? 'page' : undefined}>
            <Icon name={icon} size={25} stroke={tab === props.active ? 2.1 : 1.7} />
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}
