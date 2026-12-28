"use client";

import { useId, useState } from "react";
import { cx, inputClass } from "@/components/ui/styles";

type Props = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: "current-password" | "new-password";
  error?: string | null;
  hint?: React.ReactNode;
};

// Password input with a Show / Hide toggle
export default function PasswordField({ label, value, onChange, autoComplete, error, hint }: Props) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={show ? "text" : "password"}
          className={cx(inputClass, "min-w-0 flex-1 font-mono")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-pressed={show}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="inline-flex min-h-11 min-w-16 shrink-0 items-center justify-center rounded-lg border border-gray-400 px-2 text-sm dark:border-gray-600"
        >
          {show ? "Hide" : "Show"}
        </button>
      </div>
      {error ? (
        <p id={`${id}-msg`} role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-msg`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
