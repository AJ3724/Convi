"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import GroupSheet from "@/components/sharing/GroupSheet";
import InviteSheet from "@/components/sharing/InviteSheet";
import AccessSettings from "@/components/sharing/AccessSettings";
import SharedWithMe from "@/components/sharing/SharedWithMe";
import SendReview from "@/components/snr/SendReview";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Badge, EmptyState, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { clearQueryCache, useCachedQuery } from "@/lib/useCachedQuery";
import { isMigrationMsg, sharing, type InvitationForMe, type MyInvitation, type Overview } from "@/lib/sharing/client";
import { sectionList } from "@/lib/sharing/kinds";
import { snr } from "@/lib/snr/client";

type Tab = "with-me" | "settings" | "groups" | "send";
const TABS: Tab[] = ["with-me", "settings", "groups", "send"];
type Data = { overview: Overview; invitations: MyInvitation[]; forMe: InvitationForMe[] };

const ROLE_TONE = { owner: "indigo", admin: "amber", member: "gray" } as const;

export default function SharingPage() {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("with-me");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [busy, setBusy] = useState("");
  const [inviting, setInviting] = useState(false);
  const [snrBadge, setSnrBadge] = useState(0);

  // ?tab=send (from a notification or a link) opens that tab
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t && TABS.includes(t)) setTab(t);
  }, []);

  useEffect(() => {
    if (me.status !== "ready" || me.acting) return;
    snr.badge().then((r) => setSnrBadge(r.data ?? 0));
  }, [me.status, me.acting, tab]);

  const q = useCachedQuery<Data>(me.status === "ready" && !me.acting ? "sharing:overview" : null, async () => {
    const [a, b, c] = await Promise.all([sharing.overview(), sharing.myInvitations(), sharing.invitationsForMe()]);
    const error = a.error ?? b.error ?? c.error;
    if (error) return { data: null, error };
    if (!a.data) return { data: null, error: "Your account can't use sharing right now." };
    return { data: { overview: a.data, invitations: b.data!, forMe: c.data! }, error: null };
  });
  const reload = () => {
    clearQueryCache("sharing:");
    q.reload();
  };

  const d = q.data;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "with-me", label: "Shared with me" },
    { id: "settings", label: "My access settings", count: d?.overview.requests_in.length },
    { id: "groups", label: "Groups", count: d?.overview.groups.length },
    { id: "send", label: "Send & review", count: snrBadge },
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

  const group = d?.overview.groups.find((g) => g.id === openGroup) ?? null;

  return (
    <main className={pageClass}>
      <PageHeader title="👥 Sharing" back="/dashboard" />

      {d && (
        <Button variant="primary" size="lg" className="w-full" onClick={() => setInviting(true)}>
          ➕ Invite a person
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
                  <>
                    wants to connect. You&apos;ll be able to see: <strong>{sectionList(i.sections)}</strong>.
                  </>
                )}
              </p>
              <p className="text-xs text-muted">Accepting shows them nothing of yours. You choose that yourself, later.</p>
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

      <div role="tablist" aria-label="Sharing" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-zinc-800 sm:grid-cols-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            id={`tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cx(
              "min-h-11 rounded-lg px-1 text-sm font-medium leading-tight",
              tab === t.id ? "bg-white shadow dark:bg-zinc-950" : "text-muted"
            )}
          >
            {t.label}
            {t.count ? <span className="ml-1 text-xs">({t.count})</span> : null}
          </button>
        ))}
      </div>

      {q.loading && tab !== "send" && <ListSkeleton rows={3} className="h-16" />}

      {tab === "send" && (
        <section id="panel-send" role="tabpanel" aria-labelledby="tab-send">
          <SendReview />
        </section>
      )}

      {d && tab === "with-me" && (
        <section id="panel-with-me" role="tabpanel" aria-labelledby="tab-with-me">
          <SharedWithMe overview={d.overview} onChanged={reload} />
        </section>
      )}

      {d && tab === "settings" && (
        <section id="panel-settings" role="tabpanel" aria-labelledby="tab-settings">
          <AccessSettings overview={d.overview} invitations={d.invitations} onChanged={reload} />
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
          {d.overview.groups.length === 0 ? (
            <EmptyState icon="👥" title="No groups yet.">
              Create a group and invite people with a link. Then, in My access settings, choose what the group may see of yours.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {d.overview.groups.map((g) => (
                <li key={g.id}>
                  <button
                    onClick={() => setOpenGroup(g.id)}
                    className={cx(cardClass, "flex min-h-11 w-full items-center gap-2 p-3 text-left")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">👥 {g.name}</span>
                      <span className="block text-xs text-muted">
                        {g.members.length + 1} member{g.members.length === 0 ? "" : "s"}
                      </span>
                    </span>
                    <Badge tone={ROLE_TONE[g.my_role]}>{g.my_role}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {inviting && <InviteSheet open={inviting} onClose={() => setInviting(false)} onDone={reload} />}

      {group && (
        <GroupSheet group={group} invitations={d?.invitations ?? []} onClose={() => setOpenGroup(null)} onChanged={reload} />
      )}
    </main>
  );
}
