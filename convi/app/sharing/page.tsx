"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import GroupSheet from "@/components/sharing/GroupSheet";
import InviteSheet from "@/components/sharing/InviteSheet";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Badge, EmptyState, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { clearQueryCache, useCachedQuery } from "@/lib/useCachedQuery";
import {
  expiryText,
  isMigrationMsg,
  permissionLabel,
  sharing,
  type IncomingShare,
  type InvitationForMe,
  type MyGroup,
  type MyInvitation,
  type OutgoingShare,
} from "@/lib/sharing/client";
import { KIND_ICON, KIND_LABEL, sharedHref } from "@/lib/sharing/kinds";

type Tab = "with-me" | "i-share" | "groups";
type Data = {
  incoming: IncomingShare[];
  outgoing: OutgoingShare[];
  groups: MyGroup[];
  invitations: MyInvitation[];
  forMe: InvitationForMe[];
};

const STATUS_TONE = { pending: "amber", accepted: "green", declined: "gray", revoked: "gray", expired: "gray" } as const;

export default function SharingPage() {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("with-me");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState("");
  const [inviting, setInviting] = useState(false);

  const q = useCachedQuery<Data>(me.status === "ready" && !me.acting ? "sharing:overview" : null, async () => {
    const [a, b, c, d, e] = await Promise.all([
      sharing.sharedWithMe(),
      sharing.myShares(),
      sharing.myGroups(),
      sharing.myInvitations(),
      sharing.invitationsForMe(),
    ]);
    const error = a.error ?? b.error ?? c.error ?? d.error ?? e.error;
    if (error) return { data: null, error };
    return {
      data: { incoming: a.data!, outgoing: b.data!, groups: c.data!, invitations: d.data!, forMe: e.data! },
      error: null,
    };
  });
  const reload = () => {
    clearQueryCache("sharing:");
    clearQueryCache("access:");
    q.reload();
  };

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "with-me", label: "Shared with me", count: q.data?.incoming.length },
    { id: "i-share", label: "I share", count: q.data?.outgoing.length },
    { id: "groups", label: "Groups", count: q.data?.groups.length },
  ];

  async function respond(i: InvitationForMe, accept: boolean) {
    if (!accept) {
      const ok = await dialogs.confirm({
        title: "Decline this invitation?",
        message: `${i.inviter_name} won't be able to use it again; they can send you a new one.`,
        confirmLabel: "Decline",
      });
      if (!ok) return;
    }
    setBusy(`inv:${i.invitation_id}`);
    const r = await api("/api/sharing/invite", {
      method: "POST",
      body: { invitationId: i.invitation_id, action: accept ? "accept" : "decline" },
    });
    setBusy("");
    if (!r.ok) return toast.error(r.error);
    toast.success(accept ? "Accepted." : "Declined.");
    reload();
  }

  async function removeIncoming(s: IncomingShare) {
    const ok = await dialogs.confirm({
      title: `Remove "${s.title}"?`,
      message: `It disappears from your list and ${s.owner_name} would have to share it again.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/sharing/grants/${s.grant_id}`, { method: "DELETE" });
    if (!r.ok) return toast.error(r.error);
    toast.success("Removed.");
    reload();
  }

  async function stop(s: OutgoingShare) {
    const who = s.grantee_name ?? `the group "${s.group_name}"`;
    const ok = await dialogs.confirm({
      title: `Stop sharing "${s.title}" with ${who}?`,
      message: "Their access ends right away, including on screens they have open.",
      confirmLabel: "Stop sharing",
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/sharing/grants/${s.grant_id}`, { method: "DELETE" });
    if (!r.ok) return toast.error(r.error);
    toast.success("Sharing stopped.");
    reload();
  }

  async function revokeInvite(i: MyInvitation) {
    const ok = await dialogs.confirm({
      title: "Revoke this invitation link?",
      message: "The link stops working at once. Anything already accepted stays shared until you stop it.",
      confirmLabel: "Revoke",
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/sharing/invitations/${i.invitation_id}`, { method: "DELETE" });
    if (!r.ok) return toast.error(r.error);
    toast.success("Link revoked.");
    reload();
  }

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return;
    setBusy("group");
    const r = await api<{ id: string }>("/api/sharing/groups", { method: "POST", body: { name: groupName } });
    setBusy("");
    if (!r.ok) return toast.error(r.error);
    setGroupName("");
    toast.success("Group created. Open it to invite people.");
    reload();
    setOpenGroup(r.data.id);
  }

  if (me.acting) {
    return (
      <main className={pageClass}>
        <PageHeader title="👥 Sharing" back="/dashboard" />
        <EmptyState icon="🔒" title="Sharing is private to each user.">
          Exit &quot;Open as user&quot; to manage your own sharing. Administrators can&apos;t see or change what users share.
        </EmptyState>
      </main>
    );
  }

  const d = q.data;
  const byOwner = new Map<string, IncomingShare[]>();
  for (const s of d?.incoming ?? []) byOwner.set(s.owner_id, [...(byOwner.get(s.owner_id) ?? []), s]);
  const pendingLinks = (d?.invitations ?? []).filter((i) => i.type === "direct");
  const group = d?.groups.find((g) => g.group_id === openGroup) ?? null;

  return (
    <main className={pageClass}>
      <PageHeader title="👥 Sharing" back="/dashboard" />

      {d && (
        <Button variant="primary" size="lg" className="w-full" onClick={() => setInviting(true)}>
          ➕ Share with a person
        </Button>
      )}

      {q.error && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          {isMigrationMsg(q.error) ? q.error : `Could not load sharing: ${q.error}`}
        </p>
      )}

      {d && d.forMe.length > 0 && (
        <section className="space-y-2" aria-labelledby="for-you">
          <h2 id="for-you" className="font-semibold">
            Invitations for you <Badge tone="amber">{d.forMe.length}</Badge>
          </h2>
          {d.forMe.map((i) => (
            <div key={i.invitation_id} className={cx(cardClass, "space-y-2 border-amber-400 p-3")}>
              <p>
                <strong>{i.inviter_name}</strong>{" "}
                {i.type === "group" ? (
                  <>invites you to join the group <strong>{i.group_name}</strong>.</>
                ) : (
                  <>wants to share with you:</>
                )}
              </p>
              {i.items.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {i.items.map((it, n) => (
                    <li key={n}>
                      {KIND_ICON[it.kind]} {it.title ?? KIND_LABEL[it.kind]} · {permissionLabel(it.permission)}
                      {it.allow_copy ? " · can copy" : ""}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" onClick={() => respond(i, true)} loading={busy === `inv:${i.invitation_id}`}>
                  Accept
                </Button>
                <Button className="flex-1" onClick={() => respond(i, false)} disabled={busy === `inv:${i.invitation_id}`}>
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <div role="tablist" aria-label="Sharing" className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-zinc-800">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            id={`tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cx(
              "min-h-11 rounded-lg px-1 text-sm font-medium",
              tab === t.id ? "bg-white shadow dark:bg-zinc-950" : "text-muted"
            )}
          >
            {t.label}
            {t.count ? <span className="ml-1 text-xs">({t.count})</span> : null}
          </button>
        ))}
      </div>

      {q.loading && <ListSkeleton rows={3} className="h-16" />}

      {d && tab === "with-me" && (
        <section id="panel-with-me" role="tabpanel" aria-labelledby="tab-with-me" className="space-y-4">
          {byOwner.size === 0 ? (
            <EmptyState icon="📭" title="Nothing is shared with you yet.">
              When someone shares with you, it shows up here, never mixed into your own lists.
            </EmptyState>
          ) : (
            [...byOwner.entries()].map(([owner, items]) => (
              <div key={owner} className="space-y-2">
                <h2 className="text-sm font-semibold text-muted">From {items[0].owner_name}</h2>
                <ul className="space-y-2">
                  {items.map((s) => (
                    <li key={s.grant_id} className={cx(cardClass, "flex items-center gap-2 p-3")}>
                      <Link href={sharedHref(s.kind, s.owner_id, s.ref_id, s.ref_key)} className="min-h-11 min-w-0 flex-1">
                        <p className="truncate font-medium">
                          {KIND_ICON[s.kind]} {s.title}
                        </p>
                        <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                          <Badge tone={s.permission === "edit" ? "amber" : "gray"}>{permissionLabel(s.permission)}</Badge>
                          {s.allow_copy && <Badge tone="indigo">Can copy</Badge>}
                          {s.group_name && <span>via 👥 {s.group_name}</span>}
                          {s.expires_at && <span>{expiryText(s.expires_at)}</span>}
                        </p>
                      </Link>
                      {!s.group_id && (
                        <Button variant="ghost" onClick={() => removeIncoming(s)} aria-label={`Remove ${s.title}`}>
                          ✕
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
          <p className="text-xs text-muted">You can&apos;t share these further. To stop seeing a group&apos;s items, leave the group.</p>
        </section>
      )}

      {d && tab === "i-share" && (
        <section id="panel-i-share" role="tabpanel" aria-labelledby="tab-i-share" className="space-y-4">
          {d.outgoing.length === 0 ? (
            <EmptyState icon="🔒" title="You don't share anything.">
              Use the 👥 Share button on a book, folder, district, saved map or list to share it.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {d.outgoing.map((s) => (
                <li key={s.grant_id} className={cx(cardClass, "flex items-center gap-2 p-3")}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {KIND_ICON[s.kind]} {s.title ?? KIND_LABEL[s.kind]}
                    </p>
                    <p className="text-sm">with {s.grantee_name ?? `👥 ${s.group_name}`}</p>
                    <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                      <Badge tone={s.permission === "edit" ? "amber" : "gray"}>{permissionLabel(s.permission)}</Badge>
                      {s.allow_copy && <Badge tone="indigo">Can copy</Badge>}
                      <span>{expiryText(s.expires_at)}</span>
                    </p>
                  </div>
                  <Button variant="danger" onClick={() => stop(s)}>
                    Stop
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {pendingLinks.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-semibold">Invitation links</h2>
              <ul className="space-y-2">
                {pendingLinks.map((i) => (
                  <li key={i.invitation_id} className={cx(cardClass, "space-y-1 p-3 text-sm")}>
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 truncate">{i.locked_email ? `For ${i.locked_email}` : "Anyone with the link"}</p>
                      <Badge tone={STATUS_TONE[i.status]}>{i.status}</Badge>
                    </div>
                    <p className="text-xs text-muted">
                      {i.items.map((it) => `${KIND_ICON[it.kind]} ${it.title ?? KIND_LABEL[it.kind]}`).join(", ")} · created{" "}
                      {new Date(i.created_at).toLocaleDateString()}
                      {i.status === "pending" ? ` · until ${new Date(i.expires_at).toLocaleDateString()}` : ""}
                    </p>
                    {i.status === "pending" && (
                      <Button variant="danger" onClick={() => revokeInvite(i)}>
                        Revoke link
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {d && tab === "groups" && (
        <section id="panel-groups" role="tabpanel" aria-labelledby="tab-groups" className="space-y-4">
          <form onSubmit={createGroup} className="flex items-end gap-2">
            <TextField
              label="New group name"
              hideLabel
              className="min-w-0 flex-1"
              placeholder="New group name"
              maxLength={60}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
            <Button type="submit" variant="primary" className="shrink-0" loading={busy === "group"}>
              + Create
            </Button>
          </form>
          {d.groups.length === 0 ? (
            <EmptyState icon="👥" title="No groups yet.">
              Create a group, invite people with a link, then share things with the whole group at once.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {d.groups.map((g) => (
                <li key={g.group_id}>
                  <button
                    onClick={() => setOpenGroup(g.group_id)}
                    className={cx(cardClass, "flex min-h-11 w-full items-center gap-2 p-3 text-left")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">👥 {g.name}</span>
                      <span className="block text-xs text-muted">
                        {g.member_count} member{g.member_count === 1 ? "" : "s"} · owner {g.owner_name}
                      </span>
                    </span>
                    <Badge tone={g.my_role === "owner" ? "indigo" : g.my_role === "admin" ? "amber" : "gray"}>{g.my_role}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {inviting && <InviteSheet open={inviting} onClose={() => setInviting(false)} onDone={reload} />}

      {group && (
        <GroupSheet
          group={group}
          invitations={d?.invitations ?? []}
          onClose={() => setOpenGroup(null)}
          onChanged={reload}
        />
      )}
    </main>
  );
}
