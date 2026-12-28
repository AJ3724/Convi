"use client";

import { Badge } from "@/components/ui/Display";
import { cardClass, cx } from "@/components/ui/styles";
import { COLLS, FIELDS, type FieldDef, type Kind } from "@/lib/snr/kinds";
import type { Change, Child, Snap } from "@/lib/snr/diff";

// Before/after of a proposal (or of "my changes"), one card per change. Stacked on phones,
// side by side from the sm breakpoint. With threeWay, a conflicting change also shows the base.

const BUBBLE_ICON: Record<string, string> = { text: "💬", task: "☑️", link: "🔗", reminder: "🔔" };

export function valueText(def: FieldDef | undefined, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (def?.type === "bool") return v ? "Yes" : "No";
  if (def?.type === "datetime" && typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? v : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  }
  if (def?.key === "mode") return v === "origin" ? "From my location" : v === "free" ? "Free order" : "Off";
  return String(v);
}

export function childText(coll: string, c: Child | undefined): string {
  if (!c) return "—";
  const lbl = (v: unknown) => (typeof v === "string" && v.trim() ? ` (${v.trim()})` : "");
  switch (coll) {
    case "addresses":
    case "emails":
      return `${String(c.email ?? "")}${lbl(c.label)}`;
    case "phones":
      return `${String(c.number ?? "")}${lbl(c.label)}`;
    case "bubbles": {
      const text = String(c.content ?? "");
      return `${BUBBLE_ICON[String(c.type)] ?? "💬"} ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`;
    }
    case "stops":
      return String(c.label ?? "").trim() || `${Number(c.lat).toFixed(5)}, ${Number(c.lng).toFixed(5)}`;
    default:
      return c.k;
  }
}

const fieldDef = (kind: Kind, key: string) => FIELDS[kind].find((f) => f.key === key);
const collDef = (kind: Kind, key: string) => COLLS[kind].find((c) => c.key === key);

type Labels = { base: string; mine: string; proposed: string };

function Cell({ label, children, tone }: { label: string; children: React.ReactNode; tone: "old" | "new" | "gone" | "plain" }) {
  return (
    <div
      className={cx(
        "min-w-0 rounded-lg p-2 text-sm",
        tone === "new" && "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100",
        tone === "gone" && "bg-red-50 text-red-950 dark:bg-red-950/40 dark:text-red-100",
        tone === "old" && "bg-gray-50 dark:bg-zinc-800/60",
        tone === "plain" && "bg-gray-50 dark:bg-zinc-800/60"
      )}
    >
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={cx("whitespace-pre-wrap break-words", tone === "gone" && "line-through")}>{children}</div>
    </div>
  );
}

function ChildFields({ kind, coll, ch, side }: { kind: Kind; coll: string; ch: Change; side: "base" | "mine" | "proposed" }) {
  const c = ch[side] as Child | undefined;
  if (!c) return <>{side === "mine" ? "Not in yours" : "—"}</>;
  if (ch.type !== "changed") return <>{childText(coll, c)}</>;
  const defs = collDef(kind, coll)?.fields ?? [];
  return (
    <ul className="space-y-0.5">
      {(ch.fields ?? []).map((f) => {
        const def = defs.find((d) => d.key === f);
        if (def?.hidden) return null;
        return (
          <li key={f}>
            <span className="text-muted">{def?.label ?? f}: </span>
            {valueText(def, c[f])}
          </li>
        );
      })}
    </ul>
  );
}

export default function DiffView({
  kind,
  changes,
  selectable = false,
  selected,
  onToggle,
  threeWay = false,
  labels = { base: "Before", mine: "Yours now", proposed: "Proposed" },
  showMine = true,
}: {
  kind: Kind;
  changes: Change[];
  selectable?: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  threeWay?: boolean;
  labels?: Labels;
  showMine?: boolean; // false: compare base and proposed only ("my changes")
}) {
  if (changes.length === 0) return <p className="text-sm text-muted">No differences.</p>;
  return (
    <ul className="space-y-2">
      {changes.map((ch) => {
        const coll = ch.coll ?? "";
        const cdef = ch.coll ? collDef(kind, ch.coll) : undefined;
        const fdef = ch.field ? fieldDef(kind, ch.field) : undefined;
        if (fdef?.hidden) return null;
        const what =
          ch.type === "field"
            ? fdef?.label ?? ch.field
            : `${cdef?.one ? cdef.one[0].toUpperCase() + cdef.one.slice(1) : "Item"} ${ch.type}`;
        const tone = ch.type === "added" ? "green" : ch.type === "removed" ? "red" : "amber";
        const mark = ch.type === "added" ? "Added" : ch.type === "removed" ? "Removed" : "Changed";
        const left = showMine && ch.mine !== undefined ? "mine" : "base";
        const showBase = threeWay && ch.conflict;
        const id = `chg-${ch.id.replace(/[^a-z0-9]/gi, "-")}`;
        const disabled = ch.already;
        const value = (side: "base" | "mine" | "proposed") =>
          ch.type === "field" ? valueText(fdef, ch[side]) : <ChildFields kind={kind} coll={coll} ch={ch} side={side} />;

        return (
          <li
            key={ch.id}
            className={cx(
              cardClass,
              "space-y-2 p-3",
              ch.conflict && "border-amber-500 dark:border-amber-500",
              selectable && selected?.has(ch.id) && "ring-2 ring-indigo-500"
            )}
          >
            <div className="flex items-start gap-2">
              {selectable && (
                <input
                  id={id}
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0 accent-indigo-600"
                  checked={!disabled && !!selected?.has(ch.id)}
                  disabled={disabled}
                  onChange={() => onToggle?.(ch.id)}
                />
              )}
              <label htmlFor={selectable ? id : undefined} className="min-w-0 flex-1 cursor-pointer">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={tone}>{mark}</Badge>
                  <span className="font-medium">{what}</span>
                </span>
                {ch.conflict && (
                  <span className="mt-1 block text-xs text-amber-800 dark:text-amber-300">
                    ⚠️ You changed this too since the proposal was made.
                  </span>
                )}
                {ch.already && <span className="mt-1 block text-xs text-muted">Yours already has this.</span>}
              </label>
            </div>
            <div className={cx("grid gap-2", showBase ? "sm:grid-cols-3" : ch.type === "added" ? "" : "sm:grid-cols-2")}>
              {showBase && <Cell label={labels.base} tone="plain">{value("base")}</Cell>}
              {ch.type !== "added" && (
                <Cell label={left === "mine" ? labels.mine : labels.base} tone={ch.type === "removed" ? "gone" : "old"}>
                  {value(left)}
                </Cell>
              )}
              {ch.type !== "removed" && (
                <Cell label={labels.proposed} tone="new">
                  {value("proposed")}
                </Cell>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// A readable summary of a whole version (for previews and history)
export function SnapView({ kind, snap }: { kind: Kind; snap: Snap }) {
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {FIELDS[kind]
          .filter((f) => !f.hidden && snap.fields?.[f.key] !== null && snap.fields?.[f.key] !== undefined && snap.fields?.[f.key] !== "")
          .map((f) => (
            <div key={f.key} className="contents">
              <dt className="text-muted">{f.label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words">{valueText(f, snap.fields[f.key])}</dd>
            </div>
          ))}
      </dl>
      {COLLS[kind].map((c) => {
        const list = [...(snap.children?.[c.key] ?? [])].sort(
          (a, b) => Number(a.position ?? 0) - Number(b.position ?? 0)
        );
        if (list.length === 0) return null;
        return (
          <div key={c.key} className="space-y-1">
            <h4 className="text-sm font-semibold">
              {c.label} ({list.length})
            </h4>
            <ul className="space-y-1 text-sm">
              {list.map((x) => (
                <li key={x.k} className="break-words rounded-lg bg-gray-50 px-2 py-1 dark:bg-zinc-800/60">
                  {childText(c.key, x)}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
