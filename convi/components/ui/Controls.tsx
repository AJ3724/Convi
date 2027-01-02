"use client";

import { useId, useRef, useState } from "react";
import { chipClass, cx } from "@/components/ui/styles";
import { Icon, IconBadge, type IconName } from "@/components/ui/Icon";
import { CountBadge } from "@/components/ui/Display";
import { Sheet } from "@/components/ui/Sheet";
import AppLink from "@/components/AppLink";

// On/off switch: 46x26 track inside a 44px tap area
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  id,
  describedBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
  describedBy?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-11 min-w-14 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden
        className={cx(
          "relative inline-block h-[26px] w-[46px] rounded-full transition-colors",
          checked ? "bg-primary" : "bg-switch-off"
        )}
      >
        <span
          className={cx(
            "absolute top-[3px] left-[3px] h-5 w-5 rounded-full bg-white transition-transform",
            checked && "translate-x-5"
          )}
        />
      </span>
    </button>
  );
}

// A row with a title, a muted line and a switch at the end
export function SwitchRow({
  icon,
  title,
  sub,
  warning,
  checked,
  onChange,
  disabled,
  as = "li",
}: {
  icon?: IconName;
  title: string;
  sub?: React.ReactNode;
  warning?: React.ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  as?: "li" | "div";
}) {
  const subId = useId();
  const Tag = as;
  return (
    <Tag className="flex min-h-14 items-center gap-3 px-4 py-2">
      {icon && <IconBadge name={icon} tone="neutral" size={32} />}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-ink">{title}</p>
        {sub && (
          <p id={subId} className="text-[13px] text-muted">
            {sub}
          </p>
        )}
        {warning && (
          <p id={sub ? undefined : subId} className="mt-0.5 flex items-start gap-1 text-[13px] text-attn">
            <Icon name="alert" size={14} className="mt-0.5" />
            <span>{warning}</span>
          </p>
        )}
      </div>
      <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} describedBy={sub || warning ? subId : undefined} />
    </Tag>
  );
}

type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label?: React.ReactNode; // visible label; use aria-label otherwise
  sub?: React.ReactNode;
  boxClassName?: string;
};

// Custom-drawn checkbox over a real input
export function Checkbox({ label, sub, className, boxClassName, ...input }: CheckboxProps) {
  return (
    <label className={cx("inline-flex min-h-11 cursor-pointer items-center gap-3", !label && "min-w-11 justify-center", className)}>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" {...input} />
        <span
          aria-hidden
          className={cx(
            "inline-flex h-[22px] w-[22px] items-center justify-center rounded-md border-2 border-check-off bg-surface text-transparent transition-colors",
            "peer-checked:border-primary peer-checked:bg-primary peer-checked:text-white",
            "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary",
            "peer-disabled:opacity-50",
            boxClassName
          )}
        >
          <Icon name="check" size={16} strokeWidth={2.6} />
        </span>
      </span>
      {(label || sub) && (
        <span className="min-w-0">
          {label && <span className="block text-[15px] text-ink">{label}</span>}
          {sub && <span className="block text-[13px] text-muted">{sub}</span>}
        </span>
      )}
    </label>
  );
}

// Toggle pill (filters) or plain pill
export function Chip({
  on = false,
  onClick,
  children,
  icon,
  className,
  ...rest
}: { on?: boolean; icon?: IconName } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-pressed={onClick ? on : undefined} onClick={onClick} className={cx(chipClass(on), className)} {...rest}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

export type TabItem<T extends string> = { id: T; label: string; count?: number; countLabel?: string };

// Underline tabs (teal active). Scrolls sideways inside itself on narrow screens.
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  idPrefix?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function key(e: React.KeyboardEvent, i: number) {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + items.length) % items.length;
    onChange(items[n].id);
    refs.current[n]?.focus();
  }
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      <div role="tablist" aria-label={label} className="flex min-w-max gap-1 border-b border-line">
        {items.map((t, i) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={idPrefix ? `${idPrefix}-tab-${t.id}` : undefined}
              aria-controls={idPrefix ? `${idPrefix}-panel` : undefined}
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onKeyDown={(e) => key(e, i)}
              onClick={() => onChange(t.id)}
              className={cx(
                "-mb-px inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors",
                on ? "border-primary text-primary-ink" : "border-transparent text-muted hover:text-ink"
              )}
            >
              {t.label}
              {!!t.count && <CountBadge n={t.count} label={t.countLabel} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Grey track, white active segment. mode "tabs" switches panels, "radio" picks a setting.
export function SegmentedControl<T extends string>({
  items,
  value,
  onChange,
  label,
  mode = "tabs",
  className,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  mode?: "tabs" | "radio";
  className?: string;
}) {
  return (
    <div
      role={mode === "tabs" ? "tablist" : "radiogroup"}
      aria-label={label}
      className={cx("grid gap-1 rounded-xl bg-divider p-1", className)}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role={mode === "tabs" ? "tab" : "radio"}
            aria-selected={mode === "tabs" ? on : undefined}
            aria-checked={mode === "radio" ? on : undefined}
            onClick={() => onChange(t.id)}
            className={cx(
              "inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold transition-colors",
              on ? "border border-line bg-surface text-ink" : "border border-transparent text-muted hover:text-ink"
            )}
          >
            <span className="truncate">{t.label}</span>
            {!!t.count && <CountBadge n={t.count} label={t.countLabel} />}
          </button>
        );
      })}
    </div>
  );
}

export type MenuItem = {
  label: string;
  icon?: IconName;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
};

// "More" button: rarely used actions in a small sheet
export function OverflowMenu({ items, label = "More actions", title }: { items: MenuItem[]; label?: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const shown = items.filter((i) => !i.hidden);
  if (shown.length === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-divider"
      >
        <Icon name="more" size={20} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title ?? label}>
        <ul role="list" className="-mx-1 divide-y divide-divider overflow-hidden rounded-2xl border border-line">
          {shown.map((i) => {
            const cls = cx(
              "flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left text-[15px] font-medium hover:bg-ground disabled:opacity-50",
              i.danger ? "text-danger" : "text-ink"
            );
            const inner = (
              <>
                {i.icon && <Icon name={i.icon} size={20} className={i.danger ? "text-danger" : "text-ink-2"} />}
                <span className="min-w-0 flex-1">{i.label}</span>
              </>
            );
            return (
              <li key={i.label}>
                {i.href ? (
                  <AppLink href={i.href} className={cls} onClick={() => setOpen(false)}>
                    {inner}
                  </AppLink>
                ) : (
                  <button
                    type="button"
                    className={cls}
                    disabled={i.disabled}
                    onClick={() => {
                      setOpen(false);
                      i.onClick?.();
                    }}
                  >
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
