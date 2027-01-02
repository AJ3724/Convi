"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";

// In-app replacements for window.confirm / window.prompt (those misbehave in installed PWAs).

type ConfirmOpts = {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  // optional third choice, e.g. "Disable instead"; resolves to "alt"
  altLabel?: string;
};
type PromptOpts = {
  title: string;
  message?: React.ReactNode;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  validate?: (v: string) => string | null;
};
type TypedOpts = ConfirmOpts & { expected: string; label?: string };

type Api = {
  confirm: (o: ConfirmOpts) => Promise<boolean>;
  choose: (o: ConfirmOpts & { altLabel: string }) => Promise<"ok" | "alt" | "cancel">;
  prompt: (o: PromptOpts) => Promise<string | null>;
  typedConfirm: (o: TypedOpts) => Promise<boolean>;
};

type State =
  | { kind: "confirm"; o: ConfirmOpts; resolve: (v: "ok" | "alt" | "cancel") => void }
  | { kind: "prompt"; o: PromptOpts; resolve: (v: string | null) => void }
  | { kind: "typed"; o: TypedOpts; resolve: (v: boolean) => void }
  | null;

const Ctx = createContext<Api | null>(null);

export function useDialogs(): Api {
  const api = useContext(Ctx);
  if (!api) throw new Error("useDialogs must be used inside <DialogProvider>");
  return api;
}

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>(null);
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const busy = useRef(false);

  const open = useCallback((s: NonNullable<State>) => {
    // a second dialog while one is open cancels the first
    setState((prev) => {
      if (prev) {
        if (prev.kind === "confirm") prev.resolve("cancel");
        else if (prev.kind === "prompt") prev.resolve(null);
        else prev.resolve(false);
      }
      return s;
    });
  }, []);

  const api = useMemo<Api>(
    () => ({
      confirm: (o) =>
        new Promise<boolean>((resolve) => open({ kind: "confirm", o, resolve: (v) => resolve(v === "ok") })),
      choose: (o) => new Promise((resolve) => open({ kind: "confirm", o, resolve })),
      prompt: (o) =>
        new Promise((resolve) => {
          setValue(o.defaultValue ?? "");
          setErr(null);
          open({ kind: "prompt", o, resolve });
        }),
      typedConfirm: (o) =>
        new Promise((resolve) => {
          setValue("");
          setErr(null);
          open({ kind: "typed", o, resolve });
        }),
    }),
    [open]
  );

  function close(result: "ok" | "alt" | "cancel") {
    if (!state || busy.current) return;
    if (state.kind === "confirm") state.resolve(result);
    else if (state.kind === "prompt") {
      if (result === "ok") {
        const e = state.o.validate?.(value) ?? null;
        if (e) return setErr(e);
        state.resolve(value);
      } else state.resolve(null);
    } else {
      if (result === "ok" && value.trim().toLowerCase() !== state.o.expected.trim().toLowerCase()) {
        return setErr(`Type ${state.o.expected} exactly to confirm.`);
      }
      state.resolve(result === "ok");
    }
    setState(null);
  }

  const o = state?.o;
  const danger = !!o && "danger" in o && o.danger;
  const confirmLabel = o?.confirmLabel ?? (state?.kind === "prompt" ? "Save" : "OK");
  const cancelLabel = (o && "cancelLabel" in o && o.cancelLabel) || "Cancel";
  const altLabel = o && "altLabel" in o ? o.altLabel : undefined;

  return (
    <Ctx.Provider value={api}>
      {children}
      <Sheet
        open={!!state}
        onClose={() => close("cancel")}
        title={o?.title ?? ""}
        role="alertdialog"
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={() => close("cancel")}>
              {cancelLabel}
            </Button>
            {altLabel && (
              <Button className="flex-1" onClick={() => close("alt")}>
                {altLabel}
              </Button>
            )}
            <Button
              variant={danger ? "dangerSolid" : "primary"}
              className="flex-1"
              onClick={() => close("ok")}
              disabled={state?.kind === "typed" && !value.trim()}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        {o?.message && <div className="whitespace-pre-line break-words text-[15px] text-ink-2">{o.message}</div>}
        {state?.kind === "prompt" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close("ok");
            }}
          >
            <TextField
              data-autofocus
              label={state.o.label}
              value={value}
              placeholder={state.o.placeholder}
              inputMode={state.o.inputMode}
              onChange={(e) => {
                setValue(e.target.value);
                setErr(null);
              }}
              error={err}
            />
          </form>
        )}
        {state?.kind === "typed" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close("ok");
            }}
          >
            <TextField
              data-autofocus
              label={state.o.label ?? `Type ${state.o.expected} to confirm`}
              value={value}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setValue(e.target.value);
                setErr(null);
              }}
              error={err}
            />
          </form>
        )}
      </Sheet>
    </Ctx.Provider>
  );
}
