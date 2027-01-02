import { cx, sectionLabelClass } from "@/components/ui/styles";
import { Icon, IconBadge, type IconName } from "@/components/ui/Icon";
import type { Role } from "@/lib/auth/roles";
import { ROLE_LABEL } from "@/lib/auth/roles";

export type Tone = "primary" | "neutral" | "attn" | "danger";

const tones: Record<Tone, string> = {
  primary: "bg-primary-tint text-primary-ink",
  neutral: "bg-divider text-ink-2",
  attn: "bg-attn-tint text-attn-strong",
  danger: "bg-danger-tint text-danger",
};

// Status pill
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        tones[tone]
      )}
    >
      {children}
    </span>
  );
}

export const RoleBadge = ({ role }: { role: Role }) => (
  <Badge tone={role === "super_admin" ? "primary" : "neutral"}>{ROLE_LABEL[role]}</Badge>
);

// Small amber count (navigation, tabs)
export function CountBadge({ n, label }: { n: number; label?: string }) {
  if (n <= 0) return null;
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-attn px-1.5 text-[11px] font-bold leading-none text-white">
      {n > 99 ? "99+" : n}
      {label && <span className="sr-only"> {label}</span>}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-xl bg-divider", className)} />;
}

// Loading list: rows inside one card, like the real list
export function ListSkeleton({ rows = 4 }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/2 rounded-md" />
            <Skeleton className="h-3 w-1/3 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon = "info",
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface px-5 py-9 text-center">
      <IconBadge name={icon} tone="neutral" size={48} />
      <p className="mt-1 text-[15px] font-semibold text-ink">{title}</p>
      {children && <div className="max-w-sm text-sm text-muted">{children}</div>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-sm text-danger">
      <Icon name="alert" size={16} className="mt-0.5" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

type BannerTone = "info" | "attn" | "danger" | "success";
const bannerTones: Record<BannerTone, { box: string; icon: IconName; text: string }> = {
  info: { box: "border-line bg-surface", icon: "info", text: "text-ink-2" },
  success: { box: "border-primary/30 bg-primary-tint", icon: "check", text: "text-primary-ink" },
  attn: { box: "border-attn-line bg-attn-tint", icon: "alert", text: "text-attn-strong" },
  danger: { box: "border-danger-line bg-danger-tint", icon: "alert", text: "text-danger" },
};

// One-line notice with an optional title and action (retry, open...)
export function Banner({
  tone = "info",
  title,
  children,
  action,
  icon,
  className,
}: {
  tone?: BannerTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  icon?: IconName;
  className?: string;
}) {
  const t = bannerTones[tone];
  return (
    <div
      role={tone === "danger" || tone === "attn" ? "alert" : "status"}
      className={cx("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border px-3.5 py-3 text-sm", t.box, t.text, className)}
    >
      <Icon name={icon ?? t.icon} size={18} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "opacity-90" : ""}>{children}</div>}
      </div>
      {action && <div className="ml-auto flex shrink-0 gap-2">{action}</div>}
    </div>
  );
}

export function SectionLabel({ children, action, id }: { children: React.ReactNode; action?: React.ReactNode; id?: string }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 px-1">
      <h2 id={id} className={sectionLabelClass}>
        {children}
      </h2>
      {action}
    </div>
  );
}

// Tinted circle with the first letter
export function Avatar({ name, size = 40, tone = "primary" }: { name: string; size?: 32 | 40 | 44; tone?: "primary" | "neutral" }) {
  const letter = (name.trim()[0] ?? "?").toUpperCase();
  const s = size === 32 ? "h-8 w-8 text-sm" : size === 40 ? "h-10 w-10 text-[15px]" : "h-11 w-11 text-base";
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        s,
        tone === "primary" ? "bg-primary-tint text-primary-ink" : "bg-divider text-ink-2"
      )}
    >
      {letter}
    </span>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("rounded-2xl border border-line bg-surface", className)} {...rest}>
      {children}
    </div>
  );
}
