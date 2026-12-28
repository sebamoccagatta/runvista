import type { ComponentPropsWithoutRef } from 'react';

const paths = {
  home: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  library: 'M4 4h6v7H4zM14 4h6v7h-6zM4 15h6v5H4zM14 15h6v5h-6z',
  plus: 'M12 5v14M5 12h14',
  'arrow-right': 'M4 12h16m-6-6 6 6-6 6',
  'arrow-left': 'M20 12H4m6-6-6 6 6 6',
  'chevron-down': 'm6 9 6 6 6-6',
  'chevron-right': 'm9 6 6 6-6 6',
  settings: 'M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1Zm0 9a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  monitor: 'M3 4h18v13H3zM8 21h8M12 17v4',
  gamepad:
    'M6 7h12a3 3 0 0 1 3 2.5l1 7a2.5 2.5 0 0 1-4 2.4L15 16H9l-3 2.9a2.5 2.5 0 0 1-4-2.4l1-7A3 3 0 0 1 6 7ZM7 10v5M4.5 12.5h5M16 11h.01M19 14h.01',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M6 18 18 6',
  fullscreen: 'M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5',
  layout: 'M3 4h18v16H3zM3 9h18M9 9v11',
  palette:
    'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3.2A9 9 0 0 0 12 3ZM7 10h.01M10 6.5h.01M15 7h.01M17.5 11h.01',
  'external-link': 'M14 3h7v7M10 14 21 3M10 3H4a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-6',
  play: 'm9 5 11 7-11 7Z',
  signal: 'M4 17v3M9 12v8M14 7v13M19 3v17',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
  route:
    'M6 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM18 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM8.5 18.5H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5',
  award: 'M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM8.5 14 7 21l5-2.5 5 2.5-1.5-7',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h6M15 12h6M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  sidebar: 'M3 4h18v16H3zM9 4v16',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
} as const;

export type IconName = keyof typeof paths;
export type IconProps = ComponentPropsWithoutRef<'svg'> & { name: IconName };

export function Icon({ name, className = '', ...props }: IconProps) {
  return (
    <svg
      {...props}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <path d={paths[name]} />
    </svg>
  );
}
