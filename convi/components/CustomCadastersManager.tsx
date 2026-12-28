"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOwnerId } from "@/lib/me";
import { cleanName, findCadaster, nearestCadaster, type CustomCadaster } from "@/lib/areaSearch";
import {
  deleteCustomCadaster,
  refreshCustomCadasters,
  renameCustomCadaster,
  useCustomCadasters,
} from "@/lib/customCadasters";
import { dbError } from "@/lib/places";
import { useDialogs } from "@/components/ui/Dialogs";

const smallBtn =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-400 px-2 text-sm";

// List, rename and delete the cadasters you added yourself. Deleting never touches places.
export default function CustomCadastersManager() {
  const supabase = useMemo(() => createClient(), []);
  const { list, error, loaded } = useCustomCadasters();
  const dialogs = useDialogs();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // only my own rows: RLS also lets rows shared with me through, and those have their own screens
  const owner = useOwnerId();

  useEffect(() => {
    refreshCustomCadasters(); // pick up cadasters added on another device
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, CustomCadaster[]>();
    for (const c of list) m.set(c.district, [...(m.get(c.district) ?? []), c]);
    return [...m.entries()];
  }, [list]);

  // Moves every place of this district from one cadaster name to another
  async function movePlaces(district: string, from: string, to: string) {
    // the Map builder city follows the cadaster unless it was changed by hand
    const a = await supabase
      .from("places")
      .update({ cadaster: to, city: to })
      .eq("user_id", owner!)
      .eq("district", district)
      .eq("cadaster", from)
      .eq("city", from);
    if (a.error) return dbError(a.error.message);
    const b = await supabase
      .from("places")
      .update({ cadaster: to })
      .eq("user_id", owner!)
      .eq("district", district)
      .eq("cadaster", from);
    return b.error ? dbError(b.error.message) : null;
  }

  async function countPlaces(district: string, cadaster: string) {
    const { count } = await supabase
      .from("places")
      .select("id", { count: "exact", head: true })
      .eq("user_id", owner!)
      .eq("district", district)
      .eq("cadaster", cadaster);
    return count ?? 0;
  }

  async function rename(c: CustomCadaster) {
    const v = await dialogs.prompt({
      title: `Rename "${c.name}"`,
      message: `In ${c.district}.`,
      label: "New name",
      defaultValue: c.name,
      validate: (x) => (cleanName(x) ? null : "Enter a name."),
    });
    if (v === null) return;
    let name = cleanName(v);
    if (!name || name === c.name) return;
    setMsg("");

    const others = list.filter((x) => x.id !== c.id);
    let existing = findCadaster(c.district, name, others);
    if (!existing) {
      const near = nearestCadaster(c.district, name, others);
      if (near) {
        const pick = await dialogs.choose({
          title: `Did you mean "${near}"?`,
          confirmLabel: `Use "${near}"`,
          altLabel: `Keep "${name}"`,
        });
        if (pick === "cancel") return;
        if (pick === "ok") existing = near;
      }
    }

    setBusy(true);
    try {
      const n = await countPlaces(c.district, c.name);

      if (existing) {
        // Same name as another cadaster (only case or spaces differ is fine for itself)
        if (existing.toLowerCase() === c.name.toLowerCase()) {
          name = existing;
        } else {
          const ok = await dialogs.confirm({
            title: `Merge into "${existing}"?`,
            message: `"${existing}" already exists in ${c.district}. Move ${n} place${n === 1 ? "" : "s"} from "${c.name}" to "${existing}" and remove "${c.name}" from your cadasters?`,
            confirmLabel: "Merge",
          });
          if (!ok) return;
          const err = (await movePlaces(c.district, c.name, existing)) ?? (await deleteCustomCadaster(c.id));
          setMsg(err ?? `Merged into "${existing}".`);
          return;
        }
      }

      const err = await renameCustomCadaster(c.id, name);
      if (err) return setMsg(err);
      if (
        n > 0 &&
        (await dialogs.confirm({
          title: "Update places too?",
          message: `Also change the ${n} place${n === 1 ? "" : "s"} that use "${c.name}" to "${name}"?`,
          confirmLabel: "Update places",
          cancelLabel: "Only rename",
        }))
      ) {
        const e2 = await movePlaces(c.district, c.name, name);
        setMsg(e2 ?? `Renamed and updated ${n} place${n === 1 ? "" : "s"}.`);
      } else {
        setMsg(n > 0 ? `Renamed. ${n} place${n === 1 ? " still uses" : "s still use"} "${c.name}".` : "Renamed.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: CustomCadaster) {
    const ok = await dialogs.confirm({
      title: `Remove "${c.name}"?`,
      message: `It's removed from your cadasters in ${c.district}. Places that use it are kept and keep this name.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setMsg("");
    setBusy(true);
    const err = await deleteCustomCadaster(c.id);
    setBusy(false);
    if (err) setMsg(err);
  }

  return (
    <section className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
      >
        <span className="text-lg font-semibold">
          My cadasters {loaded && !error ? `(${list.length})` : ""}
        </span>
        <span className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
          ▾
        </span>
      </button>

      {open && (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Villages and areas you added that aren&apos;t in the built-in list. Add one by typing it
            in a place&apos;s Cadaster field and choosing “Use as a new cadaster”.
          </p>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          {msg && <p className="text-sm text-muted">{msg}</p>}
          {loaded && !error && list.length === 0 && (
            <p className="text-muted">You haven&apos;t added any cadasters yet.</p>
          )}
          {groups.map(([district, items]) => (
            <div key={district} className="space-y-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {district}
              </h3>
              <ul className="space-y-2">
                {items.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center gap-2 rounded-xl border border-gray-300 p-2 pl-3 dark:border-gray-700"
                  >
                    <span className="min-w-0 flex-1 break-words">{c.name}</span>
                    <button
                      className={smallBtn}
                      onClick={() => rename(c)}
                      disabled={busy}
                      aria-label={`Rename ${c.name}`}
                    >
                      ✏️
                    </button>
                    <button
                      className={`${smallBtn} text-red-600 dark:text-red-400`}
                      onClick={() => remove(c)}
                      disabled={busy}
                      aria-label={`Delete ${c.name}`}
                    >
                      🗑
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
