const PATHS = {
  undo: "M9 7L4 12l5 5 M4 12h10a6 6 0 0 1 6 6",
  redo: "M15 7l5 5-5 5 M20 12H10a6 6 0 0 0-6 6",
  media: "M3 5h18v14H3z M10 9l5 3-5 3z",
  text: "M5 6h14 M12 6v13",
  caption: "M3 5h18v14H3z M7 13h4 M13 13h4 M7 16h10",
  voice: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M5 11a7 7 0 0 0 14 0 M12 18v3",
  audio: "M3 12h2 M7 8v8 M11 4v16 M15 7v10 M19 10v4",
  asset: "M12 3l8 5-8 5-8-5z M4 13l8 5 8-5",
  settings:
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2",
  play: "M7 4l13 8-13 8z",
  pause: "M8 5v14 M16 5v14",
  back: "M15 5l-7 7 7 7",
  plus: "M12 5v14 M5 12h14",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  sound: "M4 9v6h4l5 4V5L8 9z M17 9a4 4 0 0 1 0 6",
  lock: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3",
  split: "M6 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M6 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M8.5 8.5L20 19 M8.5 15.5L20 5",
  copy: "M9 9h11v11H9z M5 15H4V4h11v1",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  magnet: "M6 4v8a6 6 0 0 0 12 0V4 M6 8h4 M14 8h4",
  freeze: "M12 3v18 M4 7.5l16 9 M4 16.5l16-9",
  flip: "M12 3v18 M8 7l-5 5 5 5z M16 7l5 5-5 5z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
