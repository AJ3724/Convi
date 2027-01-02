"use client";

import AppLink from "@/components/AppLink";
import { cx } from "@/components/ui/styles";
import { Icon, IconBadge, type IconName } from "@/components/ui/Icon";
import { SectionLabel } from "@/components/ui/Display";

type Tint = "primary" | "neutral" | "attn" | "danger";

// Grouped rows in one bordered card (optionally under a section label)
export function ListGroup({
  label,
  action,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  label?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <section className={cx("space-y-2", className)} aria-label={ariaLabel}>
      {label && <SectionLabel action={action}>{label}</SectionLabel>}
      <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
        {children}
      </ul>
    </section>
  );
}

type RowProps = {
  icon?: IconName | React.ReactNode;
  iconTone?: Tint;
  title: React.ReactNode;
  sub?: React.ReactNode;
  value?: React.ReactNode;
  href?: string;
  external?: boolean;
  download?: boolean; // plain link the browser downloads
  onClick?: () => void;
  chevron?: boolean;
  trailing?: React.ReactNode; // actions outside the tap area (buttons, switches)
  danger?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  as?: "li" | "div";
};

// Icon, title, muted sub line, right value, chevron. One obvious action: the whole row.
export function ListRow({
  icon,
  iconTone = "primary",
  title,
  sub,
  value,
  href,
  external,
  download,
  onClick,
  chevron,
  trailing,
  danger,
  disabled,
  className,
  id,
  as = "li",
}: RowProps) {
  const showChevron = chevron ?? !!(href || onClick);
  // with href, onClick runs on tap as well (e.g. close a menu)
  const inner = (
    <>
      {icon &&
        (typeof icon === "string" ? (
          <IconBadge name={icon as IconName} tone={danger ? "danger" : iconTone} size={40} />
        ) : (
          icon
        ))}
      <span className="min-w-0 flex-1">
        <span className={cx("block break-words text-[15px] font-semibold leading-snug", danger ? "text-danger" : "text-ink")}>
          {title}
        </span>
        {sub && <span className="mt-0.5 block break-words text-[13px] leading-snug text-muted">{sub}</span>}
      </span>
      {value !== undefined && value !== null && value !== false && (
        <span className="shrink-0 text-sm text-muted">{value}</span>
      )}
      {showChevron && <Icon name={download ? "download" : external ? "external" : "chevronRight"} size={18} className="text-faint" />}
    </>
  );
  const main = "flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left";
  const tap = "transition-colors hover:bg-ground active:bg-divider disabled:opacity-50";
  const Tag = as;
  return (
    <Tag id={id} className={cx("flex items-center", className)}>
      {href ? (
        download ? (
          <a href={href} download className={cx(main, tap)}>
            {inner}
          </a>
        ) : external ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className={cx(main, tap)}>
            {inner}
          </a>
        ) : (
          <AppLink href={href} onClick={onClick} className={cx(main, tap)}>
            {inner}
          </AppLink>
        )
      ) : onClick ? (
        <button type="button" onClick={onClick} disabled={disabled} className={cx(main, tap)}>
          {inner}
        </button>
      ) : (
        <div className={main}>{inner}</div>
      )}
      {trailing && <div className="flex shrink-0 items-center gap-1 pr-2">{trailing}</div>}
    </Tag>
  );
}

// Section tile: icon, name, count
export function Tile({
  href,
  icon,
  name,
  count,
  tone = "primary",
  sub,
}: {
  href: string;
  icon: IconName;
  name: string;
  count?: number | string | null;
  tone?: Tint;
  sub?: React.ReactNode;
}) {
  return (
    <AppLink
      href={href}
      className="flex min-h-24 flex-col justify-between gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-field hover:bg-ground"
    >
      <IconBadge name={icon} tone={tone} size={40} />
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold text-ink">{name}</span>
        {(count !== undefined && count !== null) || sub ? (
          <span className="block truncate text-[13px] text-muted">{sub ?? count}</span>
        ) : null}
      </span>
    </AppLink>
  );
}
