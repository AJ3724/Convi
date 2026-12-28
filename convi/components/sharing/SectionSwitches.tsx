"use client";

import { cx } from "@/components/ui/styles";
import { SECTIONS, SECTION_ICON, SECTION_LABEL, SENSITIVE_SECTIONS, type Section } from "@/lib/sharing/kinds";

// Six on/off switches, one per section. Big rows (44px+), work in dark and light mode.
export function SectionSwitches({
  value,
  onToggle,
  busy = null,
  disabled = false,
  label,
}: {
  value: readonly Section[];
  onToggle: (s: Section, on: boolean) => void;
  busy?: Section | null;
  disabled?: boolean;
  label: string;
}) {
  return (
    <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800" aria-label={label}>
      {SECTIONS.map((s) => {
        const on = value.includes(s);
        return (
          <li key={s}>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              disabled={disabled || busy === s}
              onClick={() => onToggle(s, !on)}
              className="flex min-h-12 w-full items-center gap-3 px-3 text-left disabled:opacity-60"
            >
              <span aria-hidden className="text-xl">
                {SECTION_ICON[s]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{SECTION_LABEL[s]}</span>
                {SENSITIVE_SECTIONS.includes(s) && <span className="block text-xs text-muted">Other people&apos;s details</span>}
              </span>
              <Switch on={on} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
        on ? "bg-teal-600" : "bg-gray-300 dark:bg-zinc-700"
      )}
    >
      <span
        className={cx(
          "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
          on ? "translate-x-6" : "translate-x-1"
        )}
      />
      <span className="sr-only">{on ? "On" : "Off"}</span>
    </span>
  );
}

// Small on/off chips for one member in "different per member" mode (wrap, never scroll sideways)
export function SectionChips({
  value,
  onToggle,
  busy = null,
  who,
}: {
  value: readonly Section[];
  onToggle: (s: Section, on: boolean) => void;
  busy?: Section | null;
  who: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {SECTIONS.map((s) => {
        const on = value.includes(s);
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            aria-label={`${SECTION_LABEL[s]} for ${who}: ${on ? "on, tap to turn off" : "off, tap to turn on"}`}
            disabled={busy === s}
            onClick={() => onToggle(s, !on)}
            className={cx(
              "inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm disabled:opacity-50",
              on
                ? "border-teal-600 bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-100"
                : "border-gray-300 text-muted dark:border-gray-700"
            )}
          >
            <span aria-hidden>{on ? "✓" : SECTION_ICON[s]}</span>
            {SECTION_LABEL[s]}
          </button>
        );
      })}
    </div>
  );
}
