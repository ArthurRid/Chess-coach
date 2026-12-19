/** Line icons drawn for Chess Coach (24 x 24 grid, round caps). */
const PATHS = {
  friends: <><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0 1 14 0M16 5a3.5 3.5 0 0 1 0 7m2 2q4 1 4 6" /></>,
  board: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M9 3h6v6H9zM3 9h6v6H3zM15 9h6v6h-6zM9 15h6v6H9z" fill="currentColor" stroke="none" />
    </>
  ),
  camera: (
    <>
      <path d="M5 7h2l2-3h6l2 3h2q3 0 3 3v7q0 3-3 3H5q-3 0-3-3v-7q0-3 3-3Z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  bot: (
    <>
      <rect x="3" y="7" width="18" height="14" rx="4" />
      <path d="M12 7V3M10 3h4M8 12v1m8-1v1m-7 3q3 2 6 0" />
    </>
  ),
  settings: <path d="M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z" />,
  home: <path d="M3.5 10.2 12 3.5l8.5 6.7V20a.5.5 0 0 1-.5.5h-5v-6h-6v6H4a.5.5 0 0 1-.5-.5z" />,
  games: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" />
    </>
  ),
  progress: <path d="M4 20.5h16M7 17v-5M12 17V6.5M17 17v-8" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
  chevron: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  first: <path d="M17.5 5.5 11 12l6.5 6.5M7 5.5v13" />,
  last: <path d="M6.5 5.5 13 12l-6.5 6.5M17 5.5v13" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.3 4.3L19 7" />,
  share: (
    <>
      <path d="M12 3.5v11M8 7.5l4-4 4 4" />
      <path d="M7 10.5H5.5v10h13v-10H17" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14.5 4.5 10 9 5.5" />
      <path d="M4.5 10h10a5 5 0 0 1 0 10H12" />
    </>
  ),
  flip: <path d="M7.5 4v16M4.5 17l3 3 3-3M16.5 20V4M13.5 7l3-3 3 3" />,
  bulb: <path d="M9 18.5h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.1 1 1.9v.7h5v-.7c0-.8.4-1.4 1-1.9A6 6 0 0 0 12 3z" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  alert: <path d="M12 3.5 21 19.5H3zM12 9.5v4.5M12 16.8v.2" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon(props: { name: IconName; size?: number; stroke?: number }) {
  const size = props.size ?? 24;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={props.stroke ?? 1.9}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {PATHS[props.name]}
    </svg>
  );
}
