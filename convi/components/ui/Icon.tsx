// One inline stroke icon set for the whole app: 24px grid, 1.8px stroke, round caps and joins.
// Decorative by default (aria-hidden); pass `label` when the icon is the only content.

type Shape = string | { c: [number, number, number] } | { r: [number, number, number, number, number] };

const ICONS = {
  home: ["M3 10.5 12 3l9 7.5", "M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9"],
  folder: ["M3.5 7a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"],
  notes: ["M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z", "M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3", "M9 7.5h6"],
  contacts: [{ c: [12, 8, 4] }, "M4.5 20.5a7.5 7.5 0 0 1 15 0"],
  sharing: [{ c: [9, 8, 3.5] }, "M2.5 20a6.5 6.5 0 0 1 13 0", "M15.5 4.6a3.5 3.5 0 0 1 0 6.8", "M17.5 14a6.5 6.5 0 0 1 4 6"],
  map: ["M9 4 3.5 6.2v13.3L9 17.3l6 2.7 5.5-2.2V4.5L15 6.7z", "M9 4v13.3", "M15 6.7V20"],
  emails: [{ r: [3, 5, 18, 14, 2] }, "m3.8 7.2 8.2 5.8 8.2-5.8"],
  flame: [
    "M12 21a6.5 6.5 0 0 0 6.5-6.5c0-3.8-2.7-6.2-4.3-8.9-.5 2.2-1.6 3.5-2.9 4.2.1-2.7-.7-5.2-2.5-6.8-.3 3.4-4.3 6.2-4.3 11.5A6.5 6.5 0 0 0 12 21z",
  ],
  search: [{ c: [11, 11, 7] }, "m20 20-4-4"],
  plus: ["M12 5v14", "M5 12h14"],
  minus: ["M5 12h14"],
  chevronRight: ["m9 6 6 6-6 6"],
  chevronLeft: ["m15 6-6 6 6 6"],
  chevronDown: ["m6 9 6 6 6-6"],
  chevronUp: ["m6 15 6-6 6 6"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  check: ["m5 12.5 4.5 4.5L19 7"],
  more: [{ c: [5, 12, 1.2] }, { c: [12, 12, 1.2] }, { c: [19, 12, 1.2] }],
  pin: ["M12 21s-7-6.1-7-11.4a7 7 0 0 1 14 0C19 14.9 12 21 12 21z", { c: [12, 9.6, 2.5] }],
  phone: [
    "M5.2 3.5h3l1.8 4.6-2.3 1.4a11 11 0 0 0 6.8 6.8l1.4-2.3 4.6 1.8v3A1.7 1.7 0 0 1 18.8 20.5 16 16 0 0 1 3.5 5.2a1.7 1.7 0 0 1 1.7-1.7z",
  ],
  message: ["M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.4A8.5 8.5 0 1 1 20.5 11.5z"],
  copy: [{ r: [9, 9, 11.5, 11.5, 2] }, "M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 5 3.5h8.5A1.5 1.5 0 0 1 15 5v.5"],
  link: ["M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1", "M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"],
  unlink: ["M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1", "M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1", "M4 4l16 16"],
  trash: ["M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 12.2A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.8L18 7", "M9 7V4h6v3"],
  edit: ["M4 20h4L19 9l-4-4L4 16z", "m13.5 6.5 4 4"],
  eye: ["M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z", { c: [12, 12, 3] }],
  lock: [{ r: [5, 11, 14, 10, 2] }, "M8 11V7.5a4 4 0 0 1 8 0V11"],
  bell: ["M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z", "M10 21h4"],
  bellOff: ["M6 16.5V11a6 6 0 0 1 9.3-5", "M18 11v5.5l1.5 1.5H8", "M10 21h4", "M4 4l16 16"],
  clock: [{ c: [12, 12, 9] }, "M12 7v5l3.2 2"],
  calendar: [{ r: [3.5, 5, 17, 15.5, 2] }, "M3.5 10h17", "M8 3v4", "M16 3v4"],
  alert: ["M10.3 4.2 2.7 17.5A2 2 0 0 0 4.4 20.5h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z", "M12 9.5v4", "M12 17h.01"],
  info: [{ c: [12, 12, 9] }, "M12 11v5", "M12 8h.01"],
  logout: ["M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3", "M10 17l5-5-5-5", "M15 12H4"],
  shield: ["M12 3 4.5 6v5.8c0 4.6 3.2 7.8 7.5 9.2 4.3-1.4 7.5-4.6 7.5-9.2V6z"],
  send: ["M20.5 3.5 10 14", "M20.5 3.5 14 20.5l-4-6.5-6.5-4z"],
  inbox: ["M3.5 13h4.8l1.6 3h4.2l1.6-3h4.8", "M5.5 5h13l2 8v4.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V13z"],
  history: ["M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5", "M3.5 3.5v5h5", "M12 8v4l3 2"],
  refresh: ["M20 11a8 8 0 0 0-14.6-4.4L4 8", "M4 4v4h4", "M4 13a8 8 0 0 0 14.6 4.4L20 16", "M20 20v-4h-4"],
  download: ["M12 4v11", "m7 10 5 5 5-5", "M5 20h14"],
  upload: ["M12 15V4", "m7 9 5-5 5 5", "M5 20h14"],
  key: [{ c: [8, 15, 4] }, "m10.9 12.1 9.1-9.1", "m17 6 3 3", "m14.5 8.5 2 2"],
  route: [{ c: [6, 19, 2] }, { c: [18, 5, 2] }, "M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"],
  text: ["M4 6h16", "M4 12h16", "M4 18h10"],
  task: [{ r: [3.5, 3.5, 17, 17, 3] }, "m8 12 3 3 5-6"],
  external: ["M14 4h6v6", "M20 4 11 13", "M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"],
  arrowUp: ["M12 19V5", "m6 11 6-6 6 6"],
  arrowDown: ["M12 5v14", "m6 13 6 6 6-6"],
  globe: [{ c: [12, 12, 9] }, "M3 12h18", "M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"],
  sliders: ["M4 7h9", "M17 7h3", { c: [15, 7, 2] }, "M4 17h3", "M11 17h9", { c: [9, 17, 2] }],
  userPlus: [{ c: [9, 8, 4] }, "M2.5 20.5a6.5 6.5 0 0 1 13 0", "M19 8v6", "M16 11h6"],
  locate: [{ c: [12, 12, 7] }, { c: [12, 12, 2] }, "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3"],
  grid: [{ r: [4, 4, 6.5, 6.5, 1.5] }, { r: [13.5, 4, 6.5, 6.5, 1.5] }, { r: [4, 13.5, 6.5, 6.5, 1.5] }, { r: [13.5, 13.5, 6.5, 6.5, 1.5] }],
  list: ["M9 6h11", "M9 12h11", "M9 18h11", "M4.5 6h.01", "M4.5 12h.01", "M4.5 18h.01"],
  ban: [{ c: [12, 12, 9] }, "M5.6 5.6l12.8 12.8"],
  filter: ["M4 5h16l-6 7.5V19l-4 2v-8.5z"],
  layers: ["m12 3 9 5-9 5-9-5z", "m3 13 9 5 9-5"],
  power: ["M12 3v9", "M6.3 6.3a8 8 0 1 0 11.4 0"],
  user: [{ c: [12, 8, 4] }, "M4.5 20.5a7.5 7.5 0 0 1 15 0"],
  file: ["M6 3h8l5 5v13H6z", "M14 3v5h5"],
  star: ["m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 20,
  className,
  label,
  strokeWidth = 1.8,
  filled = false,
}: {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
  strokeWidth?: number;
  filled?: boolean; // solid shape (a set favourite star)
}) {
  const shapes: Shape[] = ICONS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      focusable="false"
    >
      {shapes.map((s, i) =>
        typeof s === "string" ? (
          <path key={i} d={s} />
        ) : "c" in s ? (
          <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.c[2]} />
        ) : (
          <rect key={i} x={s.r[0]} y={s.r[1]} width={s.r[2]} height={s.r[3]} rx={s.r[4]} />
        )
      )}
    </svg>
  );
}

// Tinted rounded square holding an icon (row and tile icons)
export function IconBadge({
  name,
  tone = "primary",
  size = 40,
}: {
  name: IconName;
  tone?: "primary" | "neutral" | "attn" | "danger";
  size?: 32 | 40 | 48;
}) {
  const tones = {
    primary: "bg-primary-tint text-primary-ink",
    neutral: "bg-divider text-ink-2",
    attn: "bg-attn-tint text-attn-strong",
    danger: "bg-danger-tint text-danger",
  } as const;
  const box = size === 32 ? "h-8 w-8 rounded-lg" : size === 40 ? "h-10 w-10 rounded-xl" : "h-12 w-12 rounded-xl";
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center ${box} ${tones[tone]}`}>
      <Icon name={name} size={size === 32 ? 18 : size === 40 ? 20 : 24} />
    </span>
  );
}
