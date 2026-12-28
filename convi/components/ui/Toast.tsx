"use client";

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
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[1200] flex flex-col items-center gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {items.map((i) => (
          <div
            key={i.id}
            role={i.tone === "error" ? "alert" : "status"}
            className={cx(
              "pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm text-white shadow-lg",
              i.tone === "success" && "bg-emerald-700",
              i.tone === "error" && "bg-red-700",
              i.tone === "info" && "bg-zinc-800"
            )}
          >
            <span aria-hidden>{i.tone === "success" ? "✓" : i.tone === "error" ? "⚠" : "ℹ"}</span>
            <span className="min-w-0 flex-1 break-words">{i.text}</span>
            <button
              type="button"
              onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}
              className="-my-2 -mr-2 inline-flex min-h-11 min-w-11 items-center justify-center"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
