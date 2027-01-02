"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { TextField } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/styles";
import { DEFAULT_ITEM_COLOR, ITEM_COLORS } from "@/lib/colors";

// "New folder" / "New book": a name and a colour
export default function NameColorSheet({
  open,
  onClose,
  title,
  label,
  placeholder,
  submitLabel = "Create",
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  placeholder?: string;
  submitLabel?: string;
  onSubmit: (name: string, color: string) => Promise<boolean>; // true: done, close
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(DEFAULT_ITEM_COLOR);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const ok = await onSubmit(name.trim(), color);
    setBusy(false);
    if (ok) {
      setName("");
      onClose();
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="name-color-form" variant="primary" className="flex-1" loading={busy} disabled={!name.trim()}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id="name-color-form" onSubmit={submit} className="space-y-4">
        <TextField data-autofocus label={label} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink-2">Colour</legend>
          <div className="flex flex-wrap gap-1">
            {ITEM_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full"
              >
                <span
                  className={cx("inline-flex h-8 w-8 items-center justify-center rounded-full text-white", color === c && "ring-2 ring-ink ring-offset-2")}
                  style={{ backgroundColor: c }}
                >
                  {color === c && <Icon name="check" size={16} strokeWidth={2.6} />}
                </span>
              </button>
            ))}
            <label className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full" title="Custom colour">
              <span className="sr-only">Custom colour</span>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-8 cursor-pointer rounded-full border border-field bg-surface p-0.5" />
            </label>
          </div>
        </fieldset>
      </form>
    </Sheet>
  );
}
