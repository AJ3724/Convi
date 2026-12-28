"use client";

import { useEffect, useMemo, useState } from "react";
import { useMe } from "@/lib/me";
import {
  cleanName,
  findCadaster,
  nearestCadaster,
  type CustomCadaster,
} from "@/lib/areaSearch";
import {
  deleteCustomCadaster,
  refreshCustomCadasters,
  renameCustomCadaster,
  useCustomCadasters,
} from "@/lib/customCadasters";
import { useDialogs } from "@/components/ui/Dialogs";

const smallBtn =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-400 px-2 text-sm";

// The cadasters everyone added (one shared list). The super admin can rename or delete them.
export default function CustomCadastersManager() {
  const { list, error, loaded } = useCustomCadasters();
  const me = useMe();
  // only the super admin, signed in as themselves, renames or deletes (the server checks too)
  const canEdit = me.profile?.role === "super_admin" && !me.acting;
  const dialogs = useDialogs();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshCustomCadasters(); // pick up cadasters other people added
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, CustomCadaster[]>();
    for (const c of list) m.set(c.district, [...(m.get(c.district) ?? []), c]);
    return [...m.entries()];
  }, [list]);

  async function rename(c: CustomCadaster) {
    const v = await dialogs.prompt({
      title: `Rename "${c.name}"`,
      message: `In ${c.district}. This renames it for every user, and every user's places that use "${c.name}" change too.`,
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
    if (existing) {
      if (existing.toLowerCase() === c.name.toLowerCase()) {
        name = existing;
      } else {
        const ok = await dialogs.confirm({
          title: `Merge into "${existing}"?`,
          message: `"${existing}" already exists in ${c.district}. "${c.name}" is removed for everyone, and every user's places that use it move to "${existing}".`,
          confirmLabel: "Merge",
        });
        if (!ok) return;
        name = existing;
      }
    }

    setBusy(true);
    const r = await renameCustomCadaster(c.id, name);
    setBusy(false);
    if ("error" in r) return setMsg(r.error);
    const n = r.places;
    const placesText = `${n} place${n === 1 ? "" : "s"} updated.`;
    setMsg(
      r.merged
        ? `Merged into "${r.name}". ${placesText}`
        : `Renamed for everyone. ${placesText}`,
    );
  }

  async function remove(c: CustomCadaster) {
    const ok = await dialogs.confirm({
      title: `Remove "${c.name}"?`,
      message: `It's removed from the shared list in ${c.district} for every user. Places that use it are kept and keep this name.`,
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
          Shared cadasters {loaded && !error ? `(${list.length})` : ""}
        </span>
        <span
          className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          ▾
        </span>
      </button>

      {open && (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Villages and areas that users added because they aren&apos;t in the
            built-in list. Everyone sees the same list. Add one by typing it in
            a place&apos;s Cadaster field and choosing “Use as a new cadaster”.
          </p>
          {error && (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
          {msg && <p className="text-sm text-muted">{msg}</p>}
          {loaded && !error && list.length === 0 && (
            <p className="text-muted">No one has added a cadaster yet.</p>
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
                    {canEdit && (
                      <>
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
                      </>
                    )}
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
