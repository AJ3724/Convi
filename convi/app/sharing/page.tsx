"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import GroupSheet from "@/components/sharing/GroupSheet";
import InviteSheet from "@/components/sharing/InviteSheet";
import AccessSettings from "@/components/sharing/AccessSettings";
import SharedWithMe from "@/components/sharing/SharedWithMe";
import SendReview, { snrCounts, useSnrOverview } from "@/components/snr/SendReview";
import ShareWizard from "@/components/sharing/ShareWizard";
import { Button, IconButton } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Avatar, Badge, Banner, EmptyState, ListSkeleton, SectionLabel } from "@/components/ui/Display";
import { SegmentedControl, Tabs } from "@/components/ui/Controls";
import { ListRow } from "@/components/ui/List";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { clearQueryCache, useCachedQuery } from "@/lib/useCachedQuery";
import { isMigrationMsg, sharing, type InvitationForMe, type MyInvitation, type Overview } from "@/lib/sharing/client";
import { sectionList } from "@/lib/sharing/kinds";
import { clearSnrCache } from "@/lib/snr/client";

// Four tabs; Send & review holds Received, Sent and Linked. Old ?tab= values keep working.
type Tab = "with-me" | "access" | "groups" | "snr";
type Copies = "received" | "sent" | "linked";
const FROM_URL: Record<string, [Tab, Copies?]> = {
  "with-me": ["with-me"],
  access: ["access"],
  settings: ["access"],
  groups: ["groups"],
  snr: ["snr"],
  received: ["snr", "received"],
  send: ["snr", "received"],
  sent: ["snr", "sent"],
  linked: ["snr", "linked"],
};
type Data = { overview: Overview; invitations: MyInvitation[]; forMe: InvitationForMe[] };

const ROLE_TONE = { owner: "primary", admin: "neutral", member: "neutral" } as const;

export default function SharingPage() {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const [tab, setTabState] = useState<Tab>("with-me");
  const [copies, setCopiesState] = useState<Copies>("received");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [newGroup, setNewGroup] = useState(false);
  const [busy, setBusy] = useState("");
  const [inviting, setInviting] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  // ?tab=received (from a notification or a link) opens Send & review › Received; older links say ?tab=send
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("tab");
    const hit = raw ? FROM_URL[raw] : undefined;
    if (!hit) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after mount
    setTabState(hit[0]);
    if (hit[1]) setCopiesState(hit[1]);
  }, []);
  // keep the open tab in the address, so Back returns to it
  const remember = (t: Tab, c: Copies) => {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t === "snr" ? c : t);
    window.history.replaceState(window.history.state, "", u);
  };
  const setTab = (t: Tab) => {
    setTabState(t);
    remember(t, copies);
  };
  const setCopies = (c: Copies) => {
    setCopiesState(c);
    remember("snr", c);
  };

  // copies: received, sent and linked (one cached request; empty before the migration)
  const so = useSnrOverview(me.status === "ready" && !me.acting);
  const counts = snrCounts(so.data);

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
  const tabs: { id: Tab; label: string; count?: number; countLabel?: string }[] = [
    { id: "with-me", label: "Shared with me" },
    { id: "access", label: "My access", count: d?.overview.requests_in.length, countLabel: "requests" },
    { id: "groups", label: "Groups" },
    { id: "snr", label: "Send & review", count: counts.received, countLabel: "waiting" },
  ];
  const isCopies = tab === "snr";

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
    setNewGroup(false);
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
        <PageHeader title="Sharing" />
        <EmptyState icon="lock" title="Sharing is private to each user">
          Exit &quot;Open as user&quot; first. Administrators can&apos;t see or change what users share.
        </EmptyState>
      </main>
    );
  }

  const group = d?.overview.groups.find((g) => g.id === openGroup) ?? null;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Sharing"
        actions={
          d && (
            <>
              <IconButton icon="userPlus" label="Invite a person" variant="secondary" onClick={() => setInviting(true)} />
              <Button variant="primary" icon="send" onClick={() => setWizardOpen(true)}>
                Share
              </Button>
            </>
          )
        }
      />

      {q.error && <Banner tone="attn">{isMigrationMsg(q.error) ? q.error : `Could not load sharing: ${q.error}`}</Banner>}

      {d && d.forMe.length > 0 && (
        <section className="space-y-2" aria-labelledby="for-you">
          <SectionLabel id="for-you">Invitations for you · {d.forMe.length}</SectionLabel>
          {d.forMe.map((i) => (
            <div key={i.invitation_id} className="space-y-3 rounded-2xl border border-attn-line bg-surface p-4">
              <div className="flex items-start gap-3">
                <Avatar name={i.inviter_name} />
                <p className="min-w-0 text-[15px] text-ink">
                  <strong>{i.inviter_name}</strong>{" "}
                  {i.type === "group" ? (
                    <>
                      invites you to <strong>{i.group_name}</strong>
                    </>
                  ) : (
                    <>
                      wants to connect. You&apos;ll see: <strong>{sectionList(i.sections)}</strong>
                    </>
                  )}
                </p>
              </div>
              <p className="text-[13px] text-muted">Accepting shows them nothing of yours.</p>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => respond(i, false)} disabled={busy === `inv:${i.invitation_id}`}>
                  Decline
                </Button>
                <Button variant="primary" className="flex-1" onClick={() => respond(i, true)} loading={busy === `inv:${i.invitation_id}`}>
                  Accept
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <Tabs label="Sharing" items={tabs} value={tab} onChange={setTab} idPrefix="sharing" />

      <section id="sharing-panel" role="tabpanel" aria-labelledby={`sharing-tab-${tab}`} className="space-y-4">
        {q.loading && !isCopies && <ListSkeleton rows={3} />}

        {isCopies && (
          <>
            <SegmentedControl
              label="Send & review"
              value={copies}
              onChange={setCopies}
              items={[
                { id: "received", label: "Received", count: counts.received, countLabel: "waiting" },
                { id: "sent", label: "Sent" },
                { id: "linked", label: "Linked" },
              ]}
            />
            <SendReview view={copies} />
          </>
        )}

        {d && tab === "with-me" && <SharedWithMe overview={d.overview} onChanged={reload} />}

        {d && tab === "access" && (
          <>
            <AccessSettings overview={d.overview} invitations={d.invitations} onChanged={reload} />
            <div className="space-y-2 pt-2">
              <SectionLabel>Copies sent to me</SectionLabel>
              <SendReview view="settings" />
            </div>
          </>
        )}

        {d && tab === "groups" && (
          <>
            {newGroup ? (
              <form onSubmit={createGroup} className="flex items-end gap-2">
                <TextField
                  label="New group name"
                  hideLabel
                  className="min-w-0 flex-1"
                  placeholder="New group name"
                  maxLength={60}
                  autoFocus
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                />
                <Button type="submit" variant="primary" size="lg" className="shrink-0" loading={busy === "group"}>
                  Create
                </Button>
              </form>
            ) : (
              <Button icon="plus" onClick={() => setNewGroup(true)}>
                New group
              </Button>
            )}
            {d.overview.groups.length === 0 ? (
              <EmptyState icon="sharing" title="No groups yet">
                Create a group and invite people with a link.
              </EmptyState>
            ) : (
              <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
                {d.overview.groups.map((g) => (
                  <ListRow
                    key={g.id}
                    icon="sharing"
                    title={g.name}
                    sub={`${g.members.length + 1} member${g.members.length === 0 ? "" : "s"}`}
                    value={<Badge tone={ROLE_TONE[g.my_role]}>{g.my_role}</Badge>}
                    onClick={() => setOpenGroup(g.id)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {inviting && <InviteSheet open={inviting} onClose={() => setInviting(false)} onDone={reload} />}

      {wizardOpen && d && (
        <ShareWizard
          open
          onClose={() => setWizardOpen(false)}
          overview={d.overview}
          onChanged={() => {
            reload();
            clearSnrCache();
            so.reload();
          }}
          onOpenAccess={() => setTab("access")}
        />
      )}

      {group && (
        <GroupSheet group={group} invitations={d?.invitations ?? []} onClose={() => setOpenGroup(null)} onChanged={reload} />
      )}
    </main>
  );
}
