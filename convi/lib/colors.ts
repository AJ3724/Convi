// Colours a person can give a folder or a notes book. These are data (saved with the item), not UI styles.
export const ITEM_COLORS = ["#0f766e", "#0ea5e9", "#6366f1", "#a855f7", "#e11d48", "#ea580c", "#ca8a04", "#16a34a", "#475569"] as const;

export const DEFAULT_ITEM_COLOR = ITEM_COLORS[0];

// A light tint of a #rrggbb colour for icon backgrounds
export const tintOf = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}1f` : "transparent");
