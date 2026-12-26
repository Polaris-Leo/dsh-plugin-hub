import * as React from 'react'
const paths = {
  todo: 'M3 6l2 2 4-5M12 6h9M3 13l2 2 4-5M12 13h9M4 20h3M12 20h9',
  tool: 'M14 6a5 5 0 0 0-5 7L3 19a2 2 0 0 0 3 3l6-6a6 6 0 0 0 8-8l-4 4-4-4 4-4Z',
  skill: 'M12 6C8 3 5 3 2 4v15c3-1 6-1 10 1 4-2 7-2 10-1V4c-3-1-6-1-10 2Zm0 0v14',

  grid: 'M4 3h5v7H3V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v6h-7V3ZM3 14h6v7H4a1 1 0 0 1-1-1ZM14 14h7v6a1 1 0 0 1-1 1h-6Z',
  store:
    'M4 10v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10M4 3h16l2 6a3.34 3.34 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.34 3.34 0 0 1 2 9ZM10 21v-6h4v6',
  pin: 'M15 3l6 6-2 1-4 4-1 5-9-9 5-1 4-4ZM9.5 14.5 3 21',
  back: 'M19 12H5m6-6-6 6 6 6',

  timer: 'M10 2h4M12 6a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm0 4v4l3 1m3-7 2-2',
  refresh: 'M20 11a8 8 0 0 0-14-4L3 10m0-6v6h6m-5 3a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  folder: 'M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18',
  branch: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 0c0 7-9 2-10 7',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  check: 'm4 12 5 5L20 6',
  close: 'm6 6 12 12M6 18 18 6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  out: 'M7 17 17 7M7 7h10v10',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  box: 'm12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12M3 7l9 5 9-5M7.5 4.5l9 5',
  type: 'M3 8V5h12v3M9 5v14m-3 0h6m3-6h6m-6 3h5m-5 3h4',
  braces:
    'M9 3H8a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h1m6 0h1a2 2 0 0 0 2-2v-4a3 3 0 0 1 3-3 3 3 0 0 1-3-3V5a2 2 0 0 0-2-2h-1M12 9v.1m0 5.8v.1',
  warning: 'M12 9v4m0 3v.1M10 4a2.3 2.3 0 0 1 4 0l8 14a1.6 1.6 0 0 1-1.4 2.4H3.4A1.6 1.6 0 0 1 2 18Z',
  layers: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  pause: 'M8 5v14m8-14v14',
}
export function Icon({ name, size = 16, spin = false }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spin ? 'ph-spin' : ''}
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function Artwork({ id, icon }) {
  const kind = icon || 'box'
  const hue =
    kind === 'todo'
      ? 164
      : kind === 'timer'
        ? 28
        : kind === 'braces'
          ? 159
          : kind === 'type'
            ? 240
            : Array.from(id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0)
  return (
    <span className="ph-art" style={{ '--hue': hue }}>
      <Icon name={kind} size={24} />
    </span>
  )
}
