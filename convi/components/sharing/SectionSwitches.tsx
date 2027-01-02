"use client";

import { cx } from "@/components/ui/styles";
import { Icon } from "@/components/ui/Icon";
import { SECTION_ICON_NAME } from "@/components/ui/sectionIcons";
import { SECTIONS, SECTION_LABEL, SENSITIVE_SECTIONS, type Section } from "@/lib/sharing/kinds";

// Six on/off switch rows, one per section. Contacts and Emails carry a one-line amber warning.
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
    <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface" aria-label={label}>
      {SECTIONS.map((s) => {
        const on = value.includes(s);
        const sensitive = SENSITIVE_SECTIONS.includes(s);
        return (
          <li key={s}>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              disabled={disabled || busy === s}
              onClick={() => onToggle(s, !on)}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-ground disabled:opacity-60"
            >
              <span aria-hidden className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-divider text-ink-2">
                <Icon name={SECTION_ICON_NAME[s]} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink">{SECTION_LABEL[s]}</span>
                {sensitive && (
                  <span className="mt-0.5 flex items-center gap-1 text-[13px] text-attn">
                    <Icon name="alert" size={14} />
                    Shows other people&apos;s details
                  </span>
                )}
              </span>
              <Switch on={on} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// The visual track of a switch (the row itself is the role="switch" button)
export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cx("relative inline-block h-[26px] w-[46px] shrink-0 rounded-full transition-colors", on ? "bg-primary" : "bg-switch-off")}>
      <span className={cx("absolute top-[3px] left-[3px] h-5 w-5 rounded-full bg-white transition-transform", on && "translate-x-5")} />
    </span>
  );
}
