"use client";

import { useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import { ErrorText, ListSkeleton } from "@/components/ui/Display";
import { cx } from "@/components/ui/styles";
import { EDIT_KINDS, KIND_ICON, SENSITIVE_KINDS, type Permission, type ShareKind } from "@/lib/sharing/kinds";

export type PickedItem = { kind: ShareKind; refId: string | null; refKey: string | null; title: string; permission: Permission };

export const pickKey = (i: { kind: ShareKind; refId: string | null; refKey: string | null }) =>
  `${i.kind}:${i.refId ?? ""}:${i.refKey ?? ""}`;

type Option = Omit<PickedItem, "permission">;

// Everything of mine that can be shared, as a checklist (books, folders, districts, maps, lists)
export default function MyItemsPicker({
  value,
  onChange,
  exclude = [],
}: {
  value: PickedItem[];
  onChange: (v: PickedItem[]) => void;
  exclude?: string[]; // pickKey()s already shared, shown as such
}) {
  const supabase = useMemo(() => createClient(), []);
  const owner = useOwnerId();

  const q = useCachedQuery<Option[]>(owner ? "sharing:my-items" : null, async () => {
    const [b, f, m, d] = await Promise.all([
      supabase.from("books").select("id, title").eq("user_id", owner!).order("position").order("created_at"),
      supabase.from("folders").select("id, name").eq("user_id", owner!).order("position").order("created_at"),
      supabase.from("saved_maps").select("id, name").eq("user_id", owner!).order("updated_at", { ascending: false }),
      supabase.from("places").select("district").eq("user_id", owner!).not("district", "is", null).limit(5000),
    ]);
    const error = b.error ?? f.error ?? m.error ?? d.error;
    if (error) return { data: null, error: error.message };
    const districts = [...new Set((d.data ?? []).map((r) => r.district as string))].sort();
    const out: Option[] = [
      ...(b.data ?? []).map((r) => ({ kind: "book" as const, refId: r.id as string, refKey: null, title: r.title as string })),
      ...(f.data ?? []).map((r) => ({ kind: "folder" as const, refId: r.id as string, refKey: null, title: r.name as string })),
      { kind: "single_locations", refId: null, refKey: null, title: "Single locations" },
      ...districts.map((x) => ({ kind: "district" as const, refId: null, refKey: x, title: `District: ${x}` })),
      ...(m.data ?? []).map((r) => ({ kind: "saved_map" as const, refId: r.id as string, refKey: null, title: r.name as string })),
      { kind: "hot_locations", refId: null, refKey: null, title: "Hot locations" },
      { kind: "contacts", refId: null, refKey: null, title: "Contacts" },
      { kind: "emails", refId: null, refKey: null, title: "Emails" },
    ];
    return { data: out, error: null };
  });

  const picked = new Map(value.map((v) => [pickKey(v), v]));
  const toggle = (o: Option) => {
    const k = pickKey(o);
    if (picked.has(k)) onChange(value.filter((v) => pickKey(v) !== k));
    else onChange([...value, { ...o, permission: "view" }]);
  };
  const setPerm = (o: Option, permission: Permission) =>
    onChange(value.map((v) => (pickKey(v) === pickKey(o) ? { ...v, permission } : v)));

  if (q.loading) return <ListSkeleton rows={4} className="h-11" />;
  if (q.error) return <ErrorText>{q.error}</ErrorText>;

  return (
    <ul className="max-h-[45dvh] space-y-1 overflow-y-auto rounded-xl border border-gray-300 p-1 dark:border-gray-700">
      {(q.data ?? []).map((o) => {
        const k = pickKey(o);
        const sel = picked.get(k);
        const already = exclude.includes(k);
        return (
          <li key={k} className={cx("rounded-lg px-2", sel && "bg-indigo-50 dark:bg-indigo-950")}>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="h-6 w-6 shrink-0" checked={!!sel} disabled={already} onChange={() => toggle(o)} />
              <span className="min-w-0 flex-1 truncate">
                {KIND_ICON[o.kind]} {o.title}
                {SENSITIVE_KINDS.includes(o.kind) && <span className="text-amber-700 dark:text-amber-400"> · other people&apos;s details</span>}
                {already && <span className="text-muted"> · already shared</span>}
              </span>
            </label>
            {sel && EDIT_KINDS.includes(o.kind) && (
              <div className="flex gap-2 pb-2 pl-9" role="group" aria-label={`Permission for ${o.title}`}>
                {(["view", "edit"] as Permission[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={sel.permission === p}
                    onClick={() => setPerm(o, p)}
                    className={cx(
                      "min-h-11 rounded-lg border px-3 text-sm",
                      sel.permission === p ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-400"
                    )}
                  >
                    {p === "view" ? "View only" : "Can edit"}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
