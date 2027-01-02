// Pin colours for the map builder, as CSS variables from the design tokens (used in inline styles)
export const PIN = {
  origin: "var(--color-primary-ink)", // you are here
  first: "var(--color-primary)",
  middle: "var(--color-ink-2)",
  last: "var(--color-danger)",
  off: "var(--color-faint)", // not planned yet
} as const;
