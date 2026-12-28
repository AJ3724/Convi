"use client";

import Link from "next/link";
import AppLink from "@/components/AppLink";
import { buttonClass, cx, type ButtonSize, type ButtonVariant } from "@/components/ui/styles";

type Common = { variant?: ButtonVariant; size?: ButtonSize; className?: string };

type ButtonProps = Common &
  React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; loadingText?: string };

export function Button({
  variant = "secondary",
  size = "md",
  className,
  loading = false,
  loadingText,
  disabled,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(buttonClass(variant, size), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}

type LinkProps = Common & React.ComponentProps<typeof Link>;

export function ButtonLink({ variant = "secondary", size = "md", className, ...rest }: LinkProps) {
  return <AppLink className={cx(buttonClass(variant, size), className)} {...rest} />;
}
