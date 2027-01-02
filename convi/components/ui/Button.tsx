"use client";

import Link from "next/link";
import AppLink from "@/components/AppLink";
import { buttonClass, cx, type ButtonSize, type ButtonVariant } from "@/components/ui/styles";
import { Icon, type IconName } from "@/components/ui/Icon";

type Common = { variant?: ButtonVariant; size?: ButtonSize; className?: string; icon?: IconName };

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
  icon,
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
      {!loading && icon && <Icon name={icon} size={18} />}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}

type LinkProps = Common & React.ComponentProps<typeof Link>;

export function ButtonLink({ variant = "secondary", size = "md", className, icon, children, ...rest }: LinkProps) {
  return (
    <AppLink className={cx(buttonClass(variant, size), className)} {...rest}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </AppLink>
  );
}

// Icon-only button: the label is required and becomes the accessible name
export function IconButton({
  icon,
  label,
  variant = "ghost",
  className,
  type = "button",
  ...rest
}: { icon: IconName; label: string; variant?: ButtonVariant } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  return (
    <button type={type} aria-label={label} title={label} className={cx(buttonClass(variant, "icon"), className)} {...rest}>
      <Icon name={icon} size={20} />
    </button>
  );
}
