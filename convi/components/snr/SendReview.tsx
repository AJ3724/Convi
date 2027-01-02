"use client";

import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Avatar, Badge, Banner, EmptyState, ListSkeleton, SectionLabel } from "@/components/ui/Display";
import { SwitchRow } from "@/components/ui/Controls";
import { ListRow } from "@/components/ui/List";
import { IconBadge } from "@/components/ui/Icon";
import { KIND_ICON_NAME } from "@/components/ui/sectionIcons";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, inputClass } from "@/components/ui/styles";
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
import { KIND_LABEL, itemHref } from "@/lib/snr/kinds";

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
    return <Banner tone="attn">{isSnrMigrationMsg(q.error) ? q.error : `Could not load your copies: ${q.error}`}</Banner>;
  }
  if (!d) return <ListSkeleton rows={3} />;

  const quote = (text: string) => (
    <p className="whitespace-pre-wrap break-words rounded-lg bg-ground px-3 py-2 text-sm text-ink-2">“{text}”</p>
  );

  return (
    <div className="space-y-5">
      {sub === "received" && (
        <>
          <section className="space-y-2" aria-labelledby="snr-changes">
            <SectionLabel id="snr-changes">Changes to review</SectionLabel>
            {d.proposals.length === 0 ? (
              <p className="px-1 text-sm text-muted">No changes waiting for your review.</p>
            ) : (
              <ul role="list" className="space-y-2">
                {d.proposals.map((p) => (
                  <li key={p.id} className="space-y-3 rounded-2xl border border-attn-line bg-surface p-4">
                    <div className="flex items-start gap-3">
                      <IconBadge name={KIND_ICON_NAME[p.kind]} tone="attn" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] font-semibold text-ink">{p.title}</p>
                        <p className="text-[13px] text-muted">
                          {p.from_name} sent changes to your {KIND_LABEL[p.kind].toLowerCase()} · {when(p.created_at)} ·{" "}
                          {daysLeft(p.expires_at)}
                        </p>
                      </div>
                      {p.muted && <Badge>muted</Badge>}
                    </div>
                    {p.note && quote(p.note)}
                    <ButtonLink variant="primary" className="w-full" href={`/sharing/review/${p.id}`}>
                      Review changes
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2" aria-labelledby="snr-received">
            <SectionLabel id="snr-received">Copies sent to you</SectionLabel>
            {d.received.length === 0 ? (
              <EmptyState icon="inbox" title="Nothing waiting">
                When someone sends you a copy of a folder, notes book or map, it shows here. You choose whether to keep it.
              </EmptyState>
            ) : (
              <ul role="list" className="space-y-2">
                {d.received.map((t) => (
                  <li key={t.id} className={cx(cardClass, "space-y-3 p-4")}>
                    <div className="flex items-start gap-3">
                      <IconBadge name={KIND_ICON_NAME[t.kind]} />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] font-semibold text-ink">{t.title}</p>
                        <p className="text-[13px] text-muted">
                          {KIND_LABEL[t.kind]} from {t.from_name} · {when(t.created_at)} · {daysLeft(t.expires_at)}
                        </p>
                      </div>
                      {t.muted && <Badge>muted</Badge>}
                    </div>
                    {t.message && quote(t.message)}
                    <ButtonLink variant="primary" className="w-full" href={`/sharing/received/${t.id}`}>
                      Preview and decide
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {sub === "sent" && (
        <section aria-label="Sent">
          {d.sent.length === 0 ? (
            <EmptyState icon="send" title="You haven't sent anything yet">
              Use Share above and choose “Send a copy they can edit”, or “Send a copy” on a folder, notes book or saved map.
            </EmptyState>
          ) : (
            <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
              {d.sent.map((s) => (
                <li key={`${s.type}:${s.id}`} className={cx("space-y-2 px-4 py-3", s.unseen && "bg-primary-tint/50")}>
                  <div className="flex items-start gap-3">
                    <IconBadge name={KIND_ICON_NAME[s.kind]} tone="neutral" />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[15px] font-semibold text-ink">{s.title}</p>
                      <p className="text-[13px] text-muted">
                        {s.type === "transfer" ? "Copy" : "Changes"} to {s.to_name} · {when(s.created_at)}
                        {s.status === "pending" ? ` · ${daysLeft(s.expires_at)}` : ""}
                      </p>
                    </div>
                    <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
                  </div>
                  {s.decision_note && (
                    <p className="whitespace-pre-wrap break-words rounded-lg bg-ground px-3 py-2 text-sm text-ink-2">
                      {s.status === "rejected" ? "Reason: " : ""}
                      {s.decision_note}
                    </p>
                  )}
                  {(s.type === "proposal" || s.status === "pending") && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {s.type === "proposal" && (
                        <ButtonLink size="sm" href={`/sharing/review/${s.id}`}>
                          View
                        </ButtonLink>
                      )}
                      {s.status === "pending" && (
                        <Button size="sm" variant="danger" onClick={() => withdraw(s)} loading={busy === s.id}>
                          Withdraw
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {sub === "linked" && (
        <section aria-label="Linked items">
          {d.links.length === 0 ? (
            <EmptyState icon="link" title="No linked items">
              When a copy is accepted, the two copies are linked here. Each of you changes your own, and you can send each
              other your changes to review.
            </EmptyState>
          ) : (
            <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
              {d.links.map((l) => (
                <ListRow
                  key={l.link_id}
                  icon={KIND_ICON_NAME[l.kind]}
                  title={l.title}
                  sub={linkText(l)}
                  href={itemHref(l.kind, l.item_id, l.parent_id, l.scope)}
                  trailing={
                    l.changed && (
                      <Button size="sm" variant="primary" icon="send" onClick={() => setChanges(l)}>
                        Send changes
                      </Button>
                    )
                  }
                />
              ))}
            </ul>
          )}
        </section>
      )}

      {sub === "settings" && (
        <section className="space-y-4" aria-label="Settings">
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            <SwitchRow
              title="Let people send me things"
              sub="People you're connected with can send you copies and changes. Off: nobody can."
              checked={d.prefs.receive}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, receive: v })}
            />
            <SwitchRow
              title="Notify me when someone sends me something"
              sub="On devices where notifications are turned on."
              checked={d.prefs.push_transfers}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, push_transfers: v })}
            />
            <SwitchRow
              title="Notify me when someone sends me changes"
              checked={d.prefs.push_proposals}
              disabled={busy === "prefs"}
              onChange={(v) => savePrefs({ ...d.prefs, push_proposals: v })}
            />
          </ul>

          <div className="space-y-2">
            <SectionLabel>People</SectionLabel>
            <p className="px-1 text-[13px] text-muted">
              Mute: what they send still arrives, without notifications or badge. Block: they can&apos;t send you anything.
            </p>
            {(() => {
              const list = new Map(d.people.map((p) => [p.user_id, p.name]));
              for (const b of d.blocks) list.set(b.user_id, b.name);
              if (list.size === 0) return <p className="px-1 text-sm text-muted">You aren&apos;t connected with anyone yet.</p>;
              return (
                <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
                  {[...list].map(([id, name]) => {
                    const level = d.blocks.find((b) => b.user_id === id)?.level ?? null;
                    return (
                      <li key={id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                        <Avatar name={name} size={32} tone="neutral" />
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{name}</span>
                        <select
                          className={cx(inputClass, "w-auto min-h-11 py-1.5")}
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
