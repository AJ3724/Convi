// Shared class names: one place for the look of buttons, inputs, cards, chips and pages.
// Colours come only from the design tokens in app/globals.css.

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "dangerSolid";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex select-none items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary-ink active:bg-primary-ink",
  secondary: "border border-field bg-surface text-ink hover:bg-ground active:bg-divider",
  danger: "border border-danger-line bg-surface text-danger hover:bg-danger-tint",
  dangerSolid: "bg-danger text-white hover:bg-danger-strong",
  ghost: "text-ink-2 hover:bg-divider active:bg-divider",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-11 px-3 text-sm",
  md: "min-h-11 px-4",
  lg: "min-h-12 px-5 text-base",
  icon: "min-h-11 min-w-11 px-2",
};

export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md") =>
  cx(base, variants[variant], sizes[size]);

export const inputClass =
  "w-full min-h-12 rounded-lg border border-field bg-surface px-3.5 py-2.5 text-base text-ink placeholder:text-muted focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/20 aria-[invalid=true]:border-danger";

export const cardClass = "rounded-2xl border border-line bg-surface";

export const chipClass = (on: boolean) =>
  cx(
    "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors",
    on ? "border-primary bg-primary-tint text-primary-ink" : "border-field bg-surface text-ink-2 hover:bg-ground"
  );

// Content column: comfortable on phones, a wider reading column beside the desktop sidebar.
export const pageClass =
  "mx-auto w-full max-w-3xl space-y-5 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 lg:px-10 lg:pt-6";

// Small uppercase section label
export const sectionLabelClass = "text-[13px] font-semibold uppercase tracking-[0.06em] text-muted";

// Grey helper line
export const helperClass = "text-sm text-muted";
