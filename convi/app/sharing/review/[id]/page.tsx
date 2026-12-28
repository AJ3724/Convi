"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import DiffView, { childText, refTitleFrom, valueText } from "@/components/snr/DiffView";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Badge, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { dropMapDraft } from "@/lib/places";
import { companions, diff, summary, type Change, type Child } from "@/lib/snr/diff";
import { COLLS, FIELDS, KIND_ICON, KIND_LABEL, isContainer, itemHref } from "@/lib/snr/kinds";
import { UUID_RE } from "@/lib/sharing/kinds";
import { STATUS_LABEL, STATUS_TONE, clearSnrCache, daysLeft, snr, type Review } from "@/lib/snr/client";

// One line per change, for the confirm dialogs ("exactly what will be replaced")
function changeLine(r: Review, c: Change): string {
  if (c.type === "field") {
    const def = FIELDS[r.kind].find((f) => f.key === c.field);
    return `${def?.label ?? c.field}: ${valueText(def, c.mine ?? c.base)} → ${valueText(def, c.proposed)}`;
  }
  const one = COLLS[r.kind].find((x) => x.key === c.coll)?.one ?? "item";
  const text = childText(c.coll ?? "", (c.proposed ?? c.base) as Child);
  return `${c.type === "added" ? "Add" : c.type === "removed" ? "Remove" : "Change"} ${one}: ${text}`;
}

// What a removal deletes in my item, by name ("📍 Mill · Halba, Akkar", "📄 Day 1 (and its 3 notes)")
function deletionLine(r: Review, c: Change): string {
  const mine = (c.mine ?? c.base) as Child;
  if (c.coll === "pages" && r.current) {
    const n = (r.current.children?.bubbles ?? []).filter((b) => b.page === c.key).length;
    return `${childText("pages", mine)}${n ? ` (and its ${n} note${n === 1 ? "" : "s"})` : ""}`;
  }
  if (c.coll === "bubbles") return `${childText("bubbles", mine)} (on “${refTitleFrom([r.current, r.base])("pages", mine.page)}”)`;
  return childText(c.coll ?? "", mine);
}

// The review screen: every change of a proposal next to my version, with checkboxes
export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const [r, setR] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [arm, setArm] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!UUID_RE.test(id)) {
      setLoaded(true);
      return;
    }
    const res = await snr.review(id);
    setLoaded(true);
    if (res.error) return setError(res.error);
    setR(res.data);
    setSelected(new Set());
  }, [id]);

  useEffect(() => {
    if (me.status !== "ready" || me.acting) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, me.status, me.acting]);

  // the single-locations list and district folders keep their name: a rename isn't offered
  const changes = useMemo(
    () =>
      r
        ? diff(r.kind, r.base, r.proposed, r.incoming ? r.current : null).filter(
            (c) => !(r.scope && r.incoming && c.id === "f:name")
          )
        : [],
    [r]
  );
  const together = useMemo(() => (r ? companions(r.kind, changes) : new Map<string, string[]>()), [r, changes]);
  const open = r?.status === "pending" && r.incoming && !r.paused && !!r.current;
  const actionable = changes.filter((c) => !c.already);
  const conflicts = changes.filter((c) => c.conflict).length;
  const touchesReminders =
    (r?.kind === "page" || r?.kind === "book") &&
    changes.some((c) => (c.proposed as Child | undefined)?.type === "reminder");

  // Ticking a change also ticks what it needs: a note added on a new page needs that page,
  // and removing a page removes its notes
  function toggle(cid: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(cid)) n.delete(cid);
      else for (const x of [cid, ...(together.get(cid) ?? [])]) n.add(x);
      return n;
    });
  }
  function selectMany(ids: string[], on: boolean) {
    setSelected((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) for (const x of [id, ...(together.get(id) ?? [])]) n.add(x);
        else n.delete(id);
      }
      return n;
    });
  }

  async function apply(mode: "all" | "selected") {
    if (!r || !r.current_hash) return;
    const list = (mode === "all" ? changes : changes.filter((c) => selected.has(c.id))).filter((c) => !c.already);
    if (list.length === 0) return toast.error("Choose at least one change.");
    const what = KIND_LABEL[r.kind].toLowerCase();
    const removals = list.filter((c) => c.type === "removed");
    const others = list.filter((c) => c.type !== "removed");
    const ok = await dialogs.confirm({
      title:
        removals.length > 0
          ? `Delete ${removals.length} item${removals.length === 1 ? "" : "s"} from your ${what}?`
          : mode === "all"
            ? `Take all of ${r.from_name}'s changes?`
            : `Apply ${list.length} change${list.length === 1 ? "" : "s"}?`,
      message: (
        <div className="space-y-2">
          {removals.length > 0 && (
            <>
              <p className="text-sm font-medium">These will be deleted from your {what}:</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-red-800 dark:text-red-300">
                {removals.slice(0, 20).map((c) => (
                  <li key={c.id} className="break-words">
                    {deletionLine(r, c)}
                  </li>
                ))}
                {removals.length > 20 && <li>…and {removals.length - 20} more</li>}
              </ul>
            </>
          )}
          {others.length > 0 && (
            <>
              {removals.length > 0 && <p className="text-sm font-medium">And these changes are applied:</p>}
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {others.slice(0, 12).map((c) => (
                  <li key={c.id} className="break-words">
                    {changeLine(r, c)}
                  </li>
                ))}
                {others.length > 12 && <li>…and {others.length - 12} more</li>}
              </ul>
            </>
          )}
          {mode === "all" && conflicts > 0 && (
            <p className="text-sm">
              This includes {conflicts} change{conflicts === 1 ? "" : "s"} to something you changed yourself.
            </p>
          )}
          {isContainer(r.kind) && (
            <p className="text-sm">What you added yourself since stays. The {what} keeps its place in your account.</p>
          )}
          <p className="text-sm text-muted">
            Your current version is kept in the {what}&apos;s History, so you can restore it
            {removals.length > 0 ? ", deleted items included" : ""}.
          </p>
        </div>
      ),
      confirmLabel: removals.length > 0 ? `Delete ${removals.length} and apply` : mode === "all" ? "Take all changes" : "Apply",
      danger: removals.length > 0,
    });
    if (!ok) return;
    setBusy(mode);
    const res = await api<{ status: string; itemId: string }>(`/api/snr/proposals/${r.id}`, {
      method: "PATCH",
      body: {
        action: "apply",
        mode,
        changes: mode === "selected" ? list.map((c) => c.id) : undefined,
        expectedHash: r.current_hash,
        reminders: arm,
      },
    });
    setBusy("");
    if (!res.ok) {
      toast.error(res.error);
      return load(); // e.g. the item changed in another tab: show the fresh comparison
    }
    clearSnrCache();
    if (r.kind === "saved_map" && r.item_id && me.id) dropMapDraft(me.id, r.item_id);
    toast.success(res.data.status === "accepted" ? "Changes applied." : "Selected changes applied.");
    router.push(r.item_id ? itemHref(r.kind, r.item_id, r.parent_id, r.scope) : "/sharing?tab=received");
  }

  async function reject() {
    if (!r) return;
    const reason = await dialogs.prompt({
      title: "Reject these changes?",
      message: `Your item stays as it is. ${r.from_name} sees that you rejected them, with your reason if you give one.`,
      label: "Reason (optional)",
      confirmLabel: "Reject",
      validate: (v) => (v.length > 300 ? "Keep it under 300 characters." : null),
    });
    if (reason === null) return;
    setBusy("reject");
    const res = await api(`/api/snr/proposals/${r.id}`, { method: "PATCH", body: { action: "reject", note: reason.trim() || null } });
    setBusy("");
    if (!res.ok) return toast.error(res.error);
    clearSnrCache();
    toast.success("Rejected.");
    router.push("/sharing?tab=received");
  }

  const title = r ? String(r.proposed.fields?.name ?? r.proposed.fields?.title ?? "Untitled") : "";

  if (me.acting) {
    return (
      <main className={pageClass}>
        <PageHeader title="Review changes" back="/sharing" />
        <EmptyState icon="🔒" title="Not available in “Open as user”.">Changes are reviewed by the account&apos;s owner only.</EmptyState>
      </main>
    );
  }

  return (
    <main className={pageClass}>
      <PageHeader title="✏️ Review changes" back="/sharing?tab=received" />
      {!loaded && <ListSkeleton rows={3} className="h-24" />}
      {error && <ErrorText>{error}</ErrorText>}
      {loaded && !error && !r && (
        <EmptyState icon="🔍" title="This proposal doesn't exist or isn't yours to see." />
      )}

      {r && (
        <>
          <section className={cx(cardClass, "space-y-2 border-indigo-300 bg-indigo-50/60 p-3 dark:border-indigo-800 dark:bg-indigo-950/40")}>
            <p>
              {r.incoming ? (
                <>
                  <strong>{r.from_name}</strong> sent changes to your {KIND_LABEL[r.kind].toLowerCase()}
                </>
              ) : (
                <>
                  Your changes to <strong>{r.to_name}</strong>&apos;s {KIND_LABEL[r.kind].toLowerCase()}
                </>
              )}{" "}
              <strong>
                {KIND_ICON[r.kind]} {title}
              </strong>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
              <span>{new Date(r.created_at).toLocaleString()}</span>
              {r.status === "pending" && <span>· {daysLeft(r.expires_at)}</span>}
            </div>
            <p className="font-medium">{summary(r.kind, changes)}</p>
            {r.note && <p className="whitespace-pre-wrap break-words rounded-lg bg-white p-2 text-sm dark:bg-zinc-900">“{r.note}”</p>}
            {r.decision_note && (
              <p className="whitespace-pre-wrap break-words text-sm">
                {r.status === "rejected" ? "Reason: " : ""}
                {r.decision_note}
              </p>
            )}
          </section>

          {r.paused && r.status === "pending" && (
            <p className="rounded-xl bg-gray-100 p-3 text-sm dark:bg-zinc-800">
              This is paused: {r.from_name}&apos;s account isn&apos;t available right now.
            </p>
          )}

          {open && r.conflict && (
            <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              ⚠️ Your {KIND_LABEL[r.kind].toLowerCase()} changed since these changes were made. Changes marked with ⚠️ touch something you changed too; each
              shows the version they started from, yours now, and theirs. You can still choose what to take.
            </p>
          )}

          {open && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setSelected(new Set(actionable.map((c) => c.id)))}>Select all</Button>
              <Button onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                Clear
              </Button>
              <span className="text-sm text-muted">
                {selected.size} of {actionable.length} selected
              </span>
            </div>
          )}

          <DiffView
            kind={r.kind}
            changes={changes}
            selectable={open}
            selected={selected}
            onToggle={toggle}
            onSelectMany={selectMany}
            snaps={[r.proposed, r.current, r.base]}
            threeWay={open}
            showMine={r.incoming && !!r.current}
            labels={{
              base: "When they started",
              mine: r.incoming ? "Yours now" : "Before",
              proposed: r.incoming ? `${r.from_name}'s version` : "Your version",
            }}
          />

          {open && touchesReminders && (
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={arm} onChange={(e) => setArm(e.target.checked)} />
              <span>Turn on new or moved reminders for me (otherwise they stay off)</span>
            </label>
          )}

          {open && (
            <div className="sticky bottom-0 -mx-4 space-y-2 border-t border-gray-200 bg-white/95 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-gray-700 dark:bg-zinc-950/95 sm:mx-0 sm:rounded-xl sm:border">
              <div className="grid gap-2 sm:grid-cols-3">
                <Button variant="primary" size="lg" onClick={() => apply("all")} loading={busy === "all"} disabled={!!busy}>
                  Accept all
                </Button>
                <Button size="lg" onClick={() => apply("selected")} loading={busy === "selected"} disabled={!!busy || selected.size === 0}>
                  Accept selected ({selected.size})
                </Button>
                <Button variant="danger" size="lg" onClick={reject} loading={busy === "reject"} disabled={!!busy}>
                  Reject
                </Button>
              </div>
            </div>
          )}

          {!open && r.incoming && r.item_id && (
            <ButtonLink href={itemHref(r.kind, r.item_id, r.parent_id, r.scope)}>Open my {KIND_LABEL[r.kind].toLowerCase()}</ButtonLink>
          )}
        </>
      )}
    </main>
  );
}
