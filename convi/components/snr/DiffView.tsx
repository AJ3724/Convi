"use client";

import { Badge } from "@/components/ui/Display";
import { Checkbox } from "@/components/ui/Controls";
import { Icon } from "@/components/ui/Icon";
import { cardClass, cx } from "@/components/ui/styles";
import { COLLS, FIELDS, isContainer, type FieldDef, type Kind } from "@/lib/snr/kinds";
import type { Change, Child, Snap } from "@/lib/snr/diff";

// Before/after of a proposal (or of "my changes"), one card per change. Stacked on phones,
// side by side from the sm breakpoint. With threeWay, a conflicting change also shows the base.
// Folders and books: the changes are grouped (places / pages / notes) and each card folds open.

const BUBBLE_LABEL: Record<string, string> = { text: "Note", task: "Task", link: "Link", reminder: "Reminder" };

// Finds a child's title in any of the versions (a note's page)
export type RefTitle = (coll: string, key: unknown) => string;
export const refTitleFrom =
  (snaps: (Snap | null | undefined)[]): RefTitle =>
  (coll, key) => {
    for (const s of snaps) {
      const c = s?.children?.[coll]?.find((x) => x.k === key);
      if (c) return String(c.title ?? "").trim() || "Untitled";
    }
    return "a page";
  };

export function valueText(def: FieldDef | undefined, v: unknown, ref?: RefTitle): string {
  if (v === null || v === undefined || v === "") return "—";
  if (def?.type === "ref" && def.ref) return ref ? ref(def.ref, v) : "—";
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
      return `${BUBBLE_LABEL[String(c.type)] ?? "Note"}: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`;
    }
    case "stops":
      return String(c.label ?? "").trim() || `${Number(c.lat).toFixed(5)}, ${Number(c.lng).toFixed(5)}`;
    case "places": {
      const where = [c.cadaster, c.district].filter((x) => typeof x === "string" && x.trim()).join(", ");
      return `${String(c.name ?? "").trim() || "Unnamed place"}${where ? ` · ${where}` : ""}`;
    }
    case "pages":
      return `${String(c.title ?? "").trim() || "Untitled"}`;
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
        "min-w-0 rounded-lg px-3 py-2 text-sm",
        tone === "new" && "bg-primary-tint text-ink",
        tone === "gone" && "bg-danger-tint text-muted",
        (tone === "old" || tone === "plain") && "bg-ground",
        tone === "old" ? "text-muted" : tone === "plain" && "text-ink-2"
      )}
    >
      <div className="text-xs font-semibold uppercase tracking-[0.04em] text-muted">{label}</div>
      <div className={cx("mt-0.5 whitespace-pre-wrap break-words", (tone === "gone" || tone === "old") && "line-through")}>{children}</div>
    </div>
  );
}

// A child's visible fields (all of them for an added or removed child, the changed ones otherwise)
function ChildFields({
  kind,
  coll,
  ch,
  side,
  refTitle,
}: {
  kind: Kind;
  coll: string;
  ch: Change;
  side: "base" | "mine" | "proposed";
  refTitle: RefTitle;
}) {
  const c = ch[side] as Child | undefined;
  if (!c) return <>{side === "mine" ? "Not in yours" : "—"}</>;
  const defs = collDef(kind, coll)?.fields ?? [];
  const keys =
    ch.type === "changed"
      ? ch.fields ?? []
      : isContainer(kind)
        ? defs.filter((d) => !d.hidden && c[d.key] !== null && c[d.key] !== undefined && c[d.key] !== "").map((d) => d.key)
        : null;
  if (!keys) return <>{childText(coll, c)}</>;
  return (
    <ul className="space-y-0.5">
      {keys.map((f) => {
        const def = defs.find((d) => d.key === f);
        if (def?.hidden) return null;
        return (
          <li key={f}>
            <span className="text-muted">{def?.label ?? f}: </span>
            {valueText(def, c[f], refTitle)}
          </li>
        );
      })}
    </ul>
  );
}

type CardProps = {
  kind: Kind;
  ch: Change;
  selectable: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  threeWay: boolean;
  labels: Labels;
  showMine: boolean;
  refTitle: RefTitle;
  fold: boolean;
};

function ChangeCard({ kind, ch, selectable, selected, onToggle, threeWay, labels, showMine, refTitle, fold }: CardProps) {
  const coll = ch.coll ?? "";
  const cdef = ch.coll ? collDef(kind, ch.coll) : undefined;
  const fdef = ch.field ? fieldDef(kind, ch.field) : undefined;
  if (fdef?.hidden) return null;
  const child = (ch.proposed ?? ch.base) as Child | undefined;
  const what =
    ch.type === "field"
      ? fdef?.label ?? ch.field
      : isContainer(kind)
        ? childText(coll, child)
        : `${cdef?.one ? cdef.one[0].toUpperCase() + cdef.one.slice(1) : "Item"} ${ch.type}`;
  // where a note is (and whether it moved)
  const refField = cdef?.fields.find((f) => f.type === "ref");
  const where = refField && child ? refTitle(refField.ref!, child[refField.key]) : null;
  const moved =
    refField && ch.type === "changed" && (ch.fields ?? []).includes(refField.key)
      ? `moved from “${refTitle(refField.ref!, (ch.base as Child)[refField.key])}”`
      : null;
  const tone = ch.type === "added" ? "primary" : ch.type === "removed" ? "danger" : "neutral";
  const mark = ch.type === "added" ? "Added" : ch.type === "removed" ? "Removed" : "Changed";
  const left = showMine && ch.mine !== undefined ? "mine" : "base";
  const showBase = threeWay && ch.conflict;
  const id = `chg-${ch.id.replace(/[^a-z0-9]/gi, "-")}`;
  const disabled = ch.already;
  const value = (side: "base" | "mine" | "proposed") =>
    ch.type === "field" ? valueText(fdef, ch[side], refTitle) : <ChildFields kind={kind} coll={coll} ch={ch} side={side} refTitle={refTitle} />;

  const head = (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{mark}</Badge>
        <span className="min-w-0 break-words text-[15px] font-semibold text-ink">{what}</span>
      </span>
      {where && (
        <span className="mt-0.5 block text-[13px] text-muted">
          On “{where}”{moved ? ` · ${moved}` : ""}
        </span>
      )}
      {selectable && ch.type === "removed" && !ch.already && (
        <span className="mt-1 flex items-center gap-1 text-[13px] text-danger">
          <Icon name="alert" size={14} />
          Accepting deletes this from yours.
        </span>
      )}
      {ch.conflict && (
        <span className="mt-1 flex items-center gap-1 text-[13px] text-attn-strong">
          <Icon name="alert" size={14} />
          You changed this too since the proposal was made.
        </span>
      )}
      {ch.already && <span className="mt-1 block text-[13px] text-muted">Yours already has this.</span>}
    </span>
  );
  const cells = (
    <div className={cx("grid gap-2", showBase ? "sm:grid-cols-3" : ch.type === "added" ? "" : "sm:grid-cols-2")}>
      {showBase && (
        <Cell label={labels.base} tone="plain">
          {value("base")}
        </Cell>
      )}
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
  );

  return (
    <li
      className={cx(
        cardClass,
        "space-y-3 p-4",
        ch.conflict && "border-attn-line",
        selectable && selected?.has(ch.id) && "border-primary"
      )}
    >
      <div className="flex items-start gap-2">
        {selectable && (
          <Checkbox
            id={id}
            aria-label={`Take: ${mark} ${what}`}
            className="-ml-2 -mt-1.5 shrink-0"
            checked={!disabled && !!selected?.has(ch.id)}
            disabled={disabled}
            onChange={() => onToggle?.(ch.id)}
          />
        )}
        {fold ? (
          <details className="group min-w-0 flex-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
              {head}
              <Icon name="chevronDown" size={18} className="text-faint transition-transform group-open:rotate-180" />
            </summary>
            <div className="pt-2">{cells}</div>
          </details>
        ) : (
          <label htmlFor={selectable ? id : undefined} className={cx("flex min-w-0 flex-1 items-center", selectable && "min-h-8 cursor-pointer")}>
            {head}
          </label>
        )}
      </div>
      {!fold && cells}
    </li>
  );
}

const ORDER = { field: 0, added: 1, changed: 2, removed: 3 } as const;

export default function DiffView({
  kind,
  changes,
  selectable = false,
  selected,
  onToggle,
  onSelectMany,
  threeWay = false,
  labels = { base: "Before", mine: "Yours now", proposed: "Proposed" },
  showMine = true,
  snaps = [],
}: {
  kind: Kind;
  changes: Change[];
  selectable?: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  onSelectMany?: (ids: string[], on: boolean) => void; // "select all in this group"
  threeWay?: boolean;
  labels?: Labels;
  showMine?: boolean; // false: compare base and proposed only ("my changes")
  snaps?: (Snap | null | undefined)[]; // the versions, to show a note's page title
}) {
  if (changes.length === 0) return <p className="text-sm text-muted">No differences.</p>;
  const refTitle = refTitleFrom(snaps);
  const card = (ch: Change, fold: boolean) => (
    <ChangeCard
      key={ch.id}
      kind={kind}
      ch={ch}
      selectable={selectable}
      selected={selected}
      onToggle={onToggle}
      threeWay={threeWay}
      labels={labels}
      showMine={showMine}
      refTitle={refTitle}
      fold={fold}
    />
  );

  if (!isContainer(kind)) return <ul className="space-y-2">{changes.map((ch) => card(ch, false))}</ul>;

  const fields = changes.filter((c) => c.type === "field");
  return (
    <div className="space-y-4">
      {fields.length > 0 && <ul className="space-y-2">{fields.map((ch) => card(ch, false))}</ul>}
      {COLLS[kind].map((c) => {
        const list = changes.filter((x) => x.coll === c.key).sort((a, b) => ORDER[a.type] - ORDER[b.type]);
        if (list.length === 0) return null;
        const open = list.filter((x) => !x.already).map((x) => x.id);
        const all = open.length > 0 && open.every((id) => selected?.has(id));
        return (
          <section key={c.key} className="space-y-2" aria-label={c.label}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 flex-1 text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">
                {c.label} · {list.length}
              </h3>
              {selectable && onSelectMany && open.length > 1 && (
                <button
                  type="button"
                  className="min-h-11 rounded-lg px-2 text-sm font-semibold text-primary-ink hover:bg-primary-tint"
                  onClick={() => onSelectMany(open, !all)}
                >
                  {all ? `Untick all ${c.label.toLowerCase()}` : `Tick all ${c.label.toLowerCase()}`}
                </button>
              )}
            </div>
            <ul className="space-y-2">{list.map((ch) => card(ch, true))}</ul>
          </section>
        );
      })}
    </div>
  );
}

// A readable summary of a whole version (for previews and history). A book lists its pages
// with their notes under each one.
export function SnapView({ kind, snap }: { kind: Kind; snap: Snap }) {
  const byPos = (a: Child, b: Child) => Number(a.position ?? 0) - Number(b.position ?? 0);
  const byName = (a: Child, b: Child) => String(a.name ?? "").localeCompare(String(b.name ?? ""));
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
      {kind === "book" ? (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Pages ({snap.children?.pages?.length ?? 0})</h4>
          {[...(snap.children?.pages ?? [])].sort(byPos).map((pg) => {
            const notes = (snap.children?.bubbles ?? []).filter((b) => b.page === pg.k).sort(byPos);
            return (
              <details key={pg.k} className="rounded-lg bg-ground px-3 py-1">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
                  {childText("pages", pg)} <span className="ml-1 font-normal text-muted">({notes.length})</span>
                </summary>
                <ul className="space-y-1 pb-2 text-sm">
                  {notes.map((n) => (
                    <li key={n.k} className="break-words">
                      {childText("bubbles", n)}
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      ) : (
        COLLS[kind].map((c) => {
          const list = [...(snap.children?.[c.key] ?? [])].sort(c.key === "places" ? byName : byPos);
          if (list.length === 0) return null;
          return (
            <div key={c.key} className="space-y-1">
              <h4 className="text-sm font-semibold">
                {c.label} ({list.length})
              </h4>
              <ul className="max-h-[50dvh] space-y-1 overflow-y-auto text-sm">
                {list.map((x) => (
                  <li key={x.k} className="break-words rounded-lg bg-ground px-3 py-1.5">
                    {childText(c.key, x)}
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
    </div>
  );
}
