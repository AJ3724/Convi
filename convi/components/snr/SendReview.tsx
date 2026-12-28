"use client";

import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Badge, EmptyState, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import ChangesSheet from "@/components/snr/ChangesSheet";
import { linkText } from "@/components/snr/SnrItemBar";
import { api } from "@/lib/api";
import { useCachedQuery } from "@/lib/useCachedQuery";
import {
  STATUS_LABEL,
  STATUS_TONE,
  clearSnrCache,
  daysLeft,
  isSnrMigrationMsg,
  snr,
  type LinkInfo,
  type Prefs,
  type SentItem,
  type SnrOverview,
} from "@/lib/snr/client";
import { KIND_ICON, KIND_LABEL, itemHref } from "@/lib/snr/kinds";

export type SnrView = "received" | "sent" | "linked" | "settings";

// The overview behind the Received, Sent and Linked tabs (one cached request for all of them)
export function useSnrOverview(enabled = true) {
  return useCachedQuery<SnrOverview>(enabled ? "snr:overview" : null, async () => {
    const r = await snr.overview();
    if (r.error) return { data: null, error: r.error };
    if (!r.data) return { data: null, error: "Your account can't use copies right now." };
    return { data: r.data, error: null };
  });
}

// Tab counts: things waiting for me (muted people don't count), answers I haven't seen, links
export function snrCounts(d: SnrOverview | null | undefined) {
  return {
    received: (d?.received.filter((r) => !r.muted).length ?? 0) + (d?.proposals.filter((p) => !p.muted).length ?? 0),
    sent: d?.sent.filter((s) => s.unseen).length ?? 0,
    linked: d?.links.length ?? 0,
  };
}

// One on/off setting (indigo, so it doesn't look like the teal live-access switches)
function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center gap-3 rounded-lg py-2 text-left disabled:opacity-50"
    >
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-indigo-600" : "bg-gray-300 dark:bg-zinc-700"
        )}
      >
        <span className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
      </span>
    </button>
  );
}

const when = (at: string) => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });

// Copies ("Send a copy") on the Sharing page, one view per tab: Received (copies sent to
// me, changes to review), Sent, Linked (my linked copies) and the receiving settings.
export default function SendReview({ view: sub }: { view: SnrView }) {
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [changes, setChanges] = useState<LinkInfo | null>(null);
  const q = useSnrOverview();
  const d = q.data;
  const reload = () => {
    clearSnrCache();
    q.reload();
  };

  const unseen = snrCounts(d).sent;
  useEffect(() => {
    if (sub !== "sent" || unseen === 0) return;
    api("/api/snr/seen", { method: "POST" }).then((r) => r.ok && clearSnrCache());
  }, [sub, unseen]);

  async function withdraw(s: SentItem) {
    const ok = await dialogs.confirm({
      title: s.type === "transfer" ? "Withdraw this?" : "Withdraw these changes?",
      message: `${s.to_name} won't be able to ${s.type === "transfer" ? "accept" : "review"} it any more.`,
      confirmLabel: "Withdraw",
    });
    if (!ok) return;
    setBusy(s.id);
    const r = await api(`/api/snr/${s.type === "transfer" ? "transfers" : "proposals"}/${s.id}`, {
      method: "PATCH",
      body: { action: "withdraw" },
    });
    setBusy("");
    if (!r.ok) return toast.error(r.error);
    toast.success("Withdrawn.");
    reload();
  }

  async function savePrefs(p: Prefs) {
    setBusy("prefs");
    const r = await api("/api/snr/prefs", {
      method: "PUT",
      body: { receive: p.receive, pushTransfers: p.push_transfers, pushProposals: p.push_proposals },
    });
    setBusy("");
    if (!r.ok) return toast.error(r.error);
    q.mutate((x) => ({ ...x, prefs: p }));
  }

  async function setBlock(userId: string, name: string, level: "mute" | "block" | null) {
    if (level === "block") {
      const ok = await dialogs.confirm({
        title: `Block ${name}?`,
        message: `${name} won't be able to send you anything or send you changes. They aren't told. Things they already sent stay hidden until you unblock them.`,
        confirmLabel: "Block",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(`block:${userId}`);
    const r = await api(`/api/snr/blocks/${userId}`, { method: "PUT", body: { level } });
    setBusy("");
    if (!r.ok) return toast.error(r.error);
    reload();
  }

  if (q.error) {
    return (
      <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
        {isSnrMigrationMsg(q.error) ? q.error : `Could not load your copies: ${q.error}`}
      </p>
    );
  }
  if (!d) return <ListSkeleton rows={3} className="h-16" />;

  return (
    <div className="space-y-4">
      {sub === "received" && (
        <div className="space-y-4">
          <section className="space-y-2" aria-labelledby="snr-changes">
            <h3 id="snr-changes" className="font-semibold">Changes to review</h3>
            {d.proposals.length === 0 ? (
              <p className="text-sm text-muted">No changes waiting for your review.</p>
            ) : (
              <ul className="space-y-2">
                {d.proposals.map((p) => (
                  <li key={p.id} className={cx(cardClass, "space-y-2 border-amber-400 p-3 dark:border-amber-600")}>
                    <p>
                      <strong>{p.from_name}</strong> sent changes to your {KIND_LABEL[p.kind].toLowerCase()}{" "}
                      <strong>
                        {KIND_ICON[p.kind]} {p.title}
                      </strong>
                      {p.muted && <> <Badge>muted</Badge></>}
                    </p>
                    {p.note && <p className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-2 text-sm dark:bg-zinc-800">“{p.note}”</p>}
                    <p className="text-xs text-muted">
                      {when(p.created_at)} · {daysLeft(p.expires_at)}
                    </p>
                    <ButtonLink variant="primary" className="w-full" href={`/sharing/review/${p.id}`}>
                      Review changes
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2" aria-labelledby="snr-received">
            <h3 id="snr-received" className="font-semibold">Copies sent to you</h3>
            {d.received.length === 0 ? (
              <EmptyState icon="📭" title="Nothing waiting.">
                When someone you&apos;re connected with sends you a copy (a folder, a notes book, a map…), it shows here. You
                choose whether to keep it.
              </EmptyState>
            ) : (
              <ul className="space-y-2">
                {d.received.map((t) => (
                  <li key={t.id} className={cx(cardClass, "space-y-2 p-3")}>
                    <p>
                      <strong>{t.from_name}</strong> sent you {KIND_LABEL[t.kind].toLowerCase()}{" "}
                      <strong>
                        {KIND_ICON[t.kind]} {t.title}
                      </strong>
                      {t.muted && <> <Badge>muted</Badge></>}
                    </p>
                    {t.message && <p className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-2 text-sm dark:bg-zinc-800">“{t.message}”</p>}
                    <p className="text-xs text-muted">
                      {when(t.created_at)} · {daysLeft(t.expires_at)}
                    </p>
                    <ButtonLink variant="primary" className="w-full" href={`/sharing/received/${t.id}`}>
                      Preview and decide
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {sub === "sent" && (
        <section className="space-y-2" aria-label="Sent">
          {d.sent.length === 0 ? (
            <EmptyState icon="📨" title="You haven't sent anything yet.">
              Use “📤 Share with a person” above and choose “Send a copy”, or “📨 Send a copy” on a folder, notes book or
              saved map.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {d.sent.map((s) => (
                <li key={`${s.type}:${s.id}`} className={cx(cardClass, "space-y-2 p-3", s.unseen && "border-indigo-500")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {KIND_ICON[s.kind]} {s.title}
                      </span>
                      <span className="block text-xs text-muted">
                        {s.type === "transfer" ? "Copy" : "Changes"} to {s.to_name} · {when(s.created_at)}
                        {s.status === "pending" ? ` · ${daysLeft(s.expires_at)}` : ""}
                      </span>
                    </span>
                    <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                  </div>
                  {s.decision_note && (
                    <p className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-2 text-sm dark:bg-zinc-800">
                      {s.status === "rejected" ? "Reason: " : ""}
                      {s.decision_note}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {s.type === "proposal" && (
                      <ButtonLink href={`/sharing/review/${s.id}`}>View</ButtonLink>
                    )}
                    {s.status === "pending" && (
                      <Button variant="danger" onClick={() => withdraw(s)} loading={busy === s.id}>
                        Withdraw
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {sub === "linked" && (
        <section className="space-y-2" aria-label="Linked items">
          {d.links.length === 0 ? (
            <EmptyState icon="🔗" title="No linked items.">
              When someone accepts a copy you sent (or you accept one), the two copies are linked here. Each of you
              changes your own, and you can send each other your changes to review.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {d.links.map((l) => (
                <li key={l.link_id} className={cx(cardClass, "space-y-2 p-3")}>
                  <p className="truncate font-medium">
                    {KIND_ICON[l.kind]} {l.title}
                  </p>
                  <p className="text-sm text-muted">{linkText(l)}</p>
                  <div className="flex flex-wrap gap-2">
                    <ButtonLink href={itemHref(l.kind, l.item_id, l.parent_id, l.scope)}>Open</ButtonLink>
                    {l.changed && (
                      <Button variant="primary" onClick={() => setChanges(l)}>
                        ✏️ Send my changes
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {sub === "settings" && (
        <section className="space-y-4" aria-label="Settings">
          <div className={cx(cardClass, "space-y-1 p-3")}>
            <Toggle
              label="Let people send me things"
              hint="People you're connected with can send you copies and changes. Off: nobody can."
              checked={d.prefs.receive}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, receive: v })}
            />
            <Toggle
              label="Notify me when someone sends me something"
              hint="A push notification on devices where notifications are turned on."
              checked={d.prefs.push_transfers}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, push_transfers: v })}
            />
            <Toggle
              label="Notify me when someone sends me changes"
              checked={d.prefs.push_proposals}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, push_proposals: v })}
            />
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold">People</h3>
            <p className="text-sm text-muted">
              Mute: what they send still arrives, without notifications or badge. Block: they can&apos;t send you anything.
            </p>
            {(() => {
              const list = new Map(d.people.map((p) => [p.user_id, p.name]));
              for (const b of d.blocks) list.set(b.user_id, b.name);
              if (list.size === 0) return <p className="text-sm text-muted">You aren&apos;t connected with anyone yet.</p>;
              return (
                <ul className="space-y-2">
                  {[...list].map(([id, name]) => {
                    const level = d.blocks.find((b) => b.user_id === id)?.level ?? null;
                    return (
                      <li key={id} className={cx(cardClass, "flex flex-wrap items-center gap-2 p-2 pl-3")}>
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <select
                          className="min-h-11 rounded-lg border border-gray-300 bg-white px-2 text-base dark:border-gray-600 dark:bg-zinc-900"
                          value={level ?? ""}
                          disabled={busy === `block:${id}`}
                          aria-label={`What ${name} can send you`}
                          onChange={(e) => setBlock(id, name, (e.target.value || null) as "mute" | "block" | null)}
                        >
                          <option value="">Allowed</option>
                          <option value="mute">Muted</option>
                          <option value="block">Blocked</option>
                        </select>
                      </li>
                    );
                  })}
                </ul>
              );
            })()}
          </div>
        </section>
      )}

      {changes && <ChangesSheet link={changes} onClose={() => setChanges(null)} onDone={reload} />}
    </div>
  );
}
