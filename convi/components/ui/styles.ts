// Shared class names: one place for the look of buttons, inputs, cards and chips.

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "dangerSolid";
export type ButtonSize = "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700 active:bg-indigo-800",
  secondary:
    "border border-gray-400 text-gray-900 hover:bg-gray-100 active:bg-gray-200 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-zinc-800",
  danger:
    "border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40",
  dangerSolid: "bg-red-600 text-white hover:bg-red-700 active:bg-red-800",
  ghost: "text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-zinc-800",
};

const sizes: Record<ButtonSize, string> = {
  md: "min-h-11 px-3",
  lg: "min-h-12 px-4 text-base",
  icon: "min-h-11 min-w-11 px-2",
};

export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md") =>
  cx(base, variants[variant], sizes[size]);

export const inputClass =
  "w-full min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 placeholder:text-gray-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-gray-600 dark:bg-zinc-900 dark:text-gray-100 dark:placeholder:text-gray-400 aria-[invalid=true]:border-red-500";

export const cardClass = "rounded-2xl border border-gray-300 dark:border-gray-700";

export const chipClass = (on: boolean) =>
  cx(
    "inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-3 text-sm",
    on ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-400 dark:border-gray-600"
  );

export const pageClass = "mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 sm:px-6";
