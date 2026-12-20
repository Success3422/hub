import type { CSSProperties } from 'react';

const PATHS = {
  home: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z',
  cal: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  give: 'M12 21s-8-5-8-11a4.5 4.5 0 018-3 4.5 4.5 0 018 3c0 6-8 11-8 11z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20a7 7 0 0114 0M17 5a3.5 3.5 0 010 6M19 14a7 7 0 013 6',
  bell: 'M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  check: 'M5 12l5 5 9-10',
  file: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  church: 'M12 2v5M10 4.5h4M6 21V11l6-4 6 4v10zM10 21v-5h4v5',
  flame: 'M8.5 14.5A2.5 2.5 0 0011 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 11-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 002.5 2.5z',
  clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
  x: 'M6 6l12 12M18 6L6 18',
  dial: 'M6 4h.01M12 4h.01M18 4h.01M6 10h.01M12 10h.01M18 10h.01M6 16h.01M12 16h.01M18 16h.01M12 21h.01',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size, strokeWidth, style }: { name: IconName; size?: number; strokeWidth?: number; style?: CSSProperties }) {
  const s: CSSProperties = { ...(size ? { width: size, height: size } : null), ...(strokeWidth ? { strokeWidth } : null), ...style };
  return (
    <svg className="i" viewBox="0 0 24 24" style={s} aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
