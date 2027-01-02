"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/components/ui/styles";
import { Icon } from "@/components/ui/Icon";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  role?: "dialog" | "alertdialog";
  dismissable?: boolean; // tap outside / Escape closes
  className?: string;
};

// Bottom sheet on phones, centered card on larger screens. Traps focus, closes on
// Escape, restores focus when closed, and keeps the page behind from scrolling.
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  role = "dialog",
  dismissable = true,
  className,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const el = panel.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissable) {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (items.length === 0) return;
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [open, dismissable]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[1100] flex items-end justify-center sm:items-center sm:p-4">
      <div
        aria-hidden
        className="absolute inset-0 bg-ink/40"
        onClick={() => dismissable && closeRef.current()}
      />
      <div
        ref={panel}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cx(
          "relative flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-surface outline-none sm:rounded-2xl",
          className
        )}
      >
        <span aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-line sm:hidden" />
        <div className="flex items-start gap-3 px-5 pt-3 sm:pt-5">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="break-words text-[17px] font-semibold text-ink">
              {title}
            </h2>
            {description && (
              <div id={descId} className="mt-1 text-sm text-muted">
                {description}
              </div>
            )}
          </div>
          {dismissable && (
            <button
              type="button"
              onClick={() => closeRef.current()}
              aria-label="Close"
              className="-mr-3 -mt-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted hover:bg-divider hover:text-ink"
            >
              <Icon name="x" size={20} />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap gap-2 border-t border-divider px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
        {!footer && <div className="pb-[max(0.5rem,env(safe-area-inset-bottom))]" />}
      </div>
    </div>,
    document.body
  );
}
