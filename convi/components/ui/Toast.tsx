"use client";

import { Icon } from "@/components/ui/Icon";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { cx } from "@/components/ui/styles";

type Tone = "success" | "error" | "info";
type Item = { id: number; tone: Tone; text: string };
type Api = { success: (t: string) => void; error: (t: string) => void; info: (t: string) => void };

const Ctx = createContext<Api | null>(null);

export function useToast(): Api {
  const api = useContext(Ctx);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}

let next = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);

  const push = useCallback((tone: Tone, text: string) => {
    const id = next++;
    setItems((l) => [...l.slice(-2), { id, tone, text }]);
    setTimeout(() => setItems((l) => l.filter((i) => i.id !== id)), tone === "error" ? 6000 : 3000);
  }, []);

  const api = useMemo<Api>(
    () => ({
      success: (t) => push("success", t),
      error: (t) => push("error", t),
      info: (t) => push("info", t),
    }),
    [push]
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[var(--nav-h)] z-[1200] flex flex-col items-center gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:pl-[var(--spacing-sidebar)]"
      >
        {items.map((i) => (
          <div
            key={i.id}
            role={i.tone === "error" ? "alert" : "status"}
            className={cx(
              "pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl bg-ink px-4 py-2 text-sm font-medium text-white",
              i.tone === "error" && "bg-danger-strong"
            )}
          >
            <Icon name={i.tone === "success" ? "check" : i.tone === "error" ? "alert" : "info"} size={18} className={i.tone === "success" ? "text-primary-tint" : ""} />
            <span className="min-w-0 flex-1 break-words">{i.text}</span>
            <button
              type="button"
              onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}
              className="-mr-3 inline-flex min-h-11 min-w-11 items-center justify-center opacity-80 hover:opacity-100"
              aria-label="Dismiss"
            >
              <Icon name="x" size={18} />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
