"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { SnapView } from "@/components/snr/DiffView";
import { Button, ButtonLink } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/Field";
import { Badge, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { createClient } from "@/lib/supabase/client";
import { UUID_RE } from "@/lib/sharing/kinds";
import { KIND_ICON, KIND_LABEL, THIRD_PARTY_WARNING, isContainer, isThirdParty, itemHref } from "@/lib/snr/kinds";
import { STATUS_LABEL, STATUS_TONE, clearSnrCache, daysLeft, snr, type TransferView } from "@/lib/snr/client";

type Parent = { id: string; name: string };

// Preview of something sent to me, and where to keep my copy
export default function ReceivedPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useMe();
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [t, setT] = useState<TransferView | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [parents, setParents] = useState<Parent[]>([]);
  const [parent, setParent] = useState("");
  const [arm, setArm] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!UUID_RE.test(id) || !me.id) return setLoaded(true);
    const res = await snr.transfer(id);
    setLoaded(true);
    if (res.error) return setError(res.error);
    setT(res.data);
    const kind = res.data?.kind;
    if (kind === "place") {
      const { data } = await supabase.from("folders").select("id, name").eq("user_id", me.id).order("position");
      setParents(((data ?? []) as Parent[]).map((f) => ({ id: f.id, name: f.name })));
    } else if (kind === "page") {
      const { data } = await supabase.from("books").select("id, title").eq("user_id", me.id).order("position");
      setParents(((data ?? []) as { id: string; title: string }[]).map((b) => ({ id: b.id, name: b.title })));
    }
  }, [id, me.id, supabase]);

  useEffect(() => {
    if (me.status !== "ready" || me.acting) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, me.status, me.acting]);

  const reminders = (t?.snapshot.children?.bubbles ?? []).filter((b) => b.type === "reminder").length;
  const open = t?.incoming && t.status === "pending" && !t.paused;
  const title = t ? String(t.snapshot.fields?.name ?? t.snapshot.fields?.title ?? "Untitled") : "";

  async function answer(accept: boolean) {
    if (!t) return;
    if (!accept) {
      const ok = await dialogs.confirm({
        title: "Decline this?",
        message: `Nothing is added to your account. ${t.from_name} sees that you declined.`,
        confirmLabel: "Decline",
      });
      if (!ok) return;
    }
    setBusy(accept ? "accept" : "decline");
    const res = await api<{ accepted: boolean; itemId: string | null; parentId: string | null; linked: boolean }>(
      `/api/snr/transfers/${t.id}`,
      { method: "PATCH", body: { action: accept ? "accept" : "decline", parentId: parent || null, reminders: arm } }
    );
    setBusy("");
    if (!res.ok) {
      toast.error(res.error);
      return load();
    }
    clearSnrCache();
    if (!accept) {
      toast.success("Declined.");
      return router.push("/sharing?tab=received");
    }
    toast.success(res.data.linked ? `Added to your account, linked with ${t.from_name}.` : "Added to your account.");
    router.push(res.data.itemId ? itemHref(t.kind, res.data.itemId, res.data.parentId) : "/sharing?tab=received");
  }

  if (me.acting) {
    return (
      <main className={pageClass}>
        <PageHeader title="Received" back="/sharing" />
        <EmptyState icon="🔒" title="Not available in “Open as user”.">Only the account&apos;s owner can accept what they receive.</EmptyState>
      </main>
    );
  }

  return (
    <main className={pageClass}>
      <PageHeader title="📨 Received" back="/sharing?tab=received" />
      {!loaded && <ListSkeleton rows={2} className="h-24" />}
      {error && <ErrorText>{error}</ErrorText>}
      {loaded && !error && !t && <EmptyState icon="🔍" title="This doesn't exist or isn't yours to see." />}

      {t && (
        <>
          <section className={cx(cardClass, "space-y-2 border-indigo-300 bg-indigo-50/60 p-3 dark:border-indigo-800 dark:bg-indigo-950/40")}>
            <p>
              {t.incoming ? (
                <>
                  <strong>{t.from_name}</strong> sent you {KIND_LABEL[t.kind].toLowerCase()}
                </>
              ) : (
                <>
                  You sent <strong>{t.to_name}</strong> {KIND_LABEL[t.kind].toLowerCase()}
                </>
              )}{" "}
              <strong>
                {KIND_ICON[t.kind]} {title}
              </strong>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
              {t.status === "pending" && <span>{daysLeft(t.expires_at)}</span>}
            </div>
            {t.message && <p className="whitespace-pre-wrap break-words rounded-lg bg-white p-2 text-sm dark:bg-zinc-900">“{t.message}”</p>}
          </section>

          {isThirdParty(t.kind) && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">⚠️ {THIRD_PARTY_WARNING}</p>
          )}
          {t.paused && t.status === "pending" && (
            <p className="rounded-xl bg-gray-100 p-3 text-sm dark:bg-zinc-800">This is paused: one of the two accounts isn&apos;t available right now.</p>
          )}

          <section className={cx(cardClass, "p-3")} aria-label="Preview">
            <SnapView kind={t.kind} snap={t.snapshot} />
          </section>

          {open && (
            <section className="space-y-3">
              <p className="text-sm text-muted">
                Accepting adds your own copy. You can change it freely; {t.from_name}&apos;s stays as it is. The copies stay linked
                so you can send each other your changes to review (“Send my changes”), or unlink them any time.
              </p>
              {isContainer(t.kind) && (
                <p className="rounded-lg bg-gray-50 p-2 text-sm dark:bg-zinc-800">
                  {t.kind === "folder" ? "📁" : "📘"} It becomes a new {t.kind === "folder" ? "folder" : "notes book"} “{title}” in
                  your {t.kind === "folder" ? "Folders" : "Notes"}
                  {t.kind === "folder"
                    ? `, with its ${t.snapshot.children?.places?.length ?? 0} place${t.snapshot.children?.places?.length === 1 ? "" : "s"}`
                    : `, with its ${t.snapshot.children?.pages?.length ?? 0} page${t.snapshot.children?.pages?.length === 1 ? "" : "s"}`}
                  .
                </p>
              )}
              {t.kind === "place" && (
                <SelectField label="Keep it in" value={parent} onChange={(e) => setParent(e.target.value)}>
                  <option value="">📍 Single locations</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      📁 {p.name}
                    </option>
                  ))}
                </SelectField>
              )}
              {t.kind === "page" && (
                <SelectField label="Keep it in the book" value={parent} onChange={(e) => setParent(e.target.value)}>
                  <option value="">📘 Received (made for you if needed)</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      📘 {p.name}
                    </option>
                  ))}
                </SelectField>
              )}
              {reminders > 0 && (
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className="h-5 w-5 accent-indigo-600" checked={arm} onChange={(e) => setArm(e.target.checked)} />
                  <span>
                    Turn on the {reminders} reminder{reminders === 1 ? "" : "s"} for me (only future times; otherwise they stay off)
                  </span>
                </label>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Button variant="primary" size="lg" onClick={() => answer(true)} loading={busy === "accept"} disabled={!!busy}>
                  Accept: add to my account
                </Button>
                <Button size="lg" onClick={() => answer(false)} loading={busy === "decline"} disabled={!!busy}>
                  Decline
                </Button>
              </div>
            </section>
          )}

          {t.incoming && t.status === "accepted" && t.new_item_id && (
            <ButtonLink href={itemHref(t.kind, t.new_item_id, t.new_parent_id)}>Open my copy</ButtonLink>
          )}
        </>
      )}
    </main>
  );
}
