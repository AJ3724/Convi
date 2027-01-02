"use client";

import { useId } from "react";
import { cx, inputClass } from "@/components/ui/styles";
import { Icon } from "@/components/ui/Icon";

type FieldProps = {
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  hideLabel?: boolean;
  className?: string;
};

function Wrap({
  id,
  label,
  hint,
  error,
  hideLabel,
  className,
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className={cx("space-y-1", className)}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "block text-sm font-semibold text-ink-2"}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-msg`} className="flex items-start gap-1.5 text-sm text-danger" role="alert">
          <Icon name="alert" size={16} className="mt-0.5" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-msg`} className="text-[13px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  hideLabel,
  className,
  inputClassName,
  ...input
}: FieldProps & React.InputHTMLAttributes<HTMLInputElement> & { inputClassName?: string }) {
  const auto = useId();
  const id = input.id ?? auto;
  return (
    <Wrap id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <input
        id={id}
        className={cx(inputClass, inputClassName)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        {...input}
      />
    </Wrap>
  );
}

export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  className,
  ...input
}: FieldProps & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const id = input.id ?? auto;
  return (
    <Wrap id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <textarea
        id={id}
        className={cx(inputClass, "resize-none")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        {...input}
      />
    </Wrap>
  );
}

export function SelectField({
  label,
  hint,
  error,
  hideLabel,
  className,
  children,
  ...input
}: FieldProps & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const id = input.id ?? auto;
  return (
    <Wrap id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} className={className}>
      <select
        id={id}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        {...input}
      >
        {children}
      </select>
    </Wrap>
  );
}

// Search input with an icon and a clear button
export function SearchField({
  value,
  onChange,
  label = "Search",
  placeholder = "Search",
  className,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className={cx("relative", className)} role="search">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        enterKeyHint="search"
        className={cx(inputClass, "pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden")}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute top-1/2 right-0.5 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-ink"
        >
          <Icon name="x" size={18} />
        </button>
      )}
    </div>
  );
}
