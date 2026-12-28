"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Badge, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useMe } from "@/lib/me";
import {
  isMigrationMsg,
  permissionLabel,
  sharing,
  type GroupShare,
  type MyGroup,
  type MyInvitation,
  type RosterMember,
} from "@/lib/sharing/client";
import { EXPIRY_CHOICES, KIND_ICON, SENSITIVE_KINDS } from "@/lib/sharing/kinds";
import InviteLinkSheet from "@/components/sharing/InviteLinkSheet";
import MyItemsPicker, { pickKey, type PickedItem } from "@/components/sharing/MyItemsPicker";

const ROLE_LABEL = { owner: "Owner", admin: "Group admin", member: "Member" } as const;
const USES = [
  { v: 1, label: "1 person" },
  { v: 5, label: "5 people" },
  { v: 10, label: "10 people" },
  { v: 0, label: "Unlimited until it expires" },
];

// Members, invitations and settings of one group
export default function GroupSheet({
  group,
  invitations,
  onClose,
  onChanged,
}: {
  group: MyGroup | null;
  invitations: MyInvitation[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const gid = group?.group_id ?? null;
  const roster = useCachedQuery<RosterMember[]>(gid ? `sharing:roster:${gid}` : null, () => sharing.roster(gid!));
  const [uses, setUses] = useState(5);
  const [days, setDays] = useState(7);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const shares = useCachedQuery<GroupShare[]>(gid ? `sharing:gshares:${gid}` : null, () => sharing.groupShares(gid!));
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<PickedItem[]>([]);
  const [allowCopy, setAllowCopy] = useState(false);
  const [ack, setAck] = useState(false);

  if (!group) return null;
  const isOwner = group.my_role === "owner";
  const canInvite = group.my_role === "owner" || group.my_role === "admin";
  const pending = invitations.filter((i) => i.group_id === group.group_id && i.status === "pending");

  async function run(key: string, url: string, method: string, body?: unknown, done?: string) {
    setError("");
    setBusy(key);
    const r = await api(url, { method, body });
    setBusy("");
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    if (done) toast.success(done);
    roster.reload();
    shares.reload();
    onChanged();
    return true;
  }

  async function invite() {
    setError("");
    setBusy("invite");
    const r = await api<{ url: string }>("/api/sharing/invitations", {
      method: "POST",
      body: { type: "group", groupId: group!.group_id, maxUses: uses || null, expiresDays: days, email: email.trim() },
    });
    setBusy("");
    if (!r.ok) return setError(r.error);
    setLink(r.data.url);
    setEmail("");
    onChanged();
  }

  async function shareWithGroup() {
    setError("");
    if (picked.length === 0) return setError("Tick at least one thing to share.");
    if (picked.some((p) => SENSITIVE_KINDS.includes(p.kind)) && !ack) {
      return setError("Confirm the warning about other people's details first.");
    }
    setBusy("share");
    let failed = "";
    for (const p of picked) {
      const r = await api("/api/sharing/grants", {
        method: "POST",
        body: {
          kind: p.kind,
          refId: p.refId,
          refKey: p.refKey,
          groupId: group!.group_id,
          permission: p.permission,
          allowCopy: allowCopy && !SENSITIVE_KINDS.includes(p.kind),
        },
      });
      if (!r.ok) failed = `${p.title}: ${r.error}`;
    }
    setBusy("");
    shares.reload();
    onChanged();
    if (failed) return setError(failed);
    toast.success(`Shared ${picked.length} item${picked.length === 1 ? "" : "s"} with the group. Members see them now.`);
    setPicked([]);
    setPicking(false);
    setAck(false);
  }

  async function setHidden(sh: GroupShare, m: RosterMember, hidden: boolean) {
    setError("");
    setBusy(`vis:${sh.grant_id}:${m.member_id}`);
    const r = await api(`/api/sharing/grants/${sh.grant_id}/members/${m.member_id}`, { method: "PATCH", body: { hidden } });
    setBusy("");
    if (!r.ok) return setError(r.error);
    toast.success(hidden ? `${m.name} can no longer see "${sh.title}".` : `${m.name} can see "${sh.title}" again.`);
    shares.reload();
  }

  async function stopGroupShare(sh: GroupShare) {
    const ok = await dialogs.confirm({
      title: `Stop sharing "${sh.title}" with the group?`,
      message: "Every member loses access right away.",
      confirmLabel: "Stop sharing",
      danger: true,
    });
    if (ok) await run(`stop:${sh.grant_id}`, `/api/sharing/grants/${sh.grant_id}`, "DELETE", undefined, "Sharing stopped.");
  }

  async function remove(m: RosterMember) {
    const ok = await dialogs.confirm({
      title: `Remove ${m.name} from "${group!.name}"?`,
      message: `${m.name} immediately stops seeing what members share with the group, and what ${m.name} shared with the group stops being visible to everyone.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) await run(`rm:${m.member_id}`, `/api/sharing/groups/${group!.group_id}/members/${m.member_id}`, "DELETE", undefined, "Member removed.");
  }

  async function setRole(m: RosterMember, role: "admin" | "member") {
    await run(`role:${m.member_id}`, `/api/sharing/groups/${group!.group_id}/members/${m.member_id}`, "PATCH", { role }, "Role changed.");
  }

  async function transfer(m: RosterMember) {
    const ok = await dialogs.confirm({
      title: `Make ${m.name} the owner?`,
      message: `${m.name} becomes the owner and can remove you or delete the group. You stay in it as a group admin.`,
      confirmLabel: "Transfer ownership",
      danger: true,
    });
    if (ok) await run(`own:${m.member_id}`, `/api/sharing/groups/${group!.group_id}/members/${m.member_id}`, "PATCH", { transfer: true }, "Ownership transferred.");
  }

  async function leave() {
    const ok = await dialogs.confirm({
      title: `Leave "${group!.name}"?`,
      message: "You stop seeing what members share with the group, and everything you shared with the group stops being shared.",
      confirmLabel: "Leave group",
      danger: true,
    });
    if (ok && (await run("leave", `/api/sharing/groups/${group!.group_id}/members/${me.id}`, "DELETE", undefined, "You left the group."))) {
      onClose();
    }
  }

  async function rename() {
    const name = await dialogs.prompt({
      title: "Rename group",
      label: "Group name",
      defaultValue: group!.name,
      validate: (v) => (v.trim().length >= 1 && v.trim().length <= 60 ? null : "Use 1 to 60 characters."),
    });
    if (name !== null) await run("rename", `/api/sharing/groups/${group!.group_id}`, "PATCH", { name }, "Group renamed.");
  }

  async function del() {
    const ok = await dialogs.typedConfirm({
      title: `Delete "${group!.name}"?`,
      message: "Everyone loses access to everything shared with this group, and its invitation links stop working. Nobody's own data is deleted.",
      expected: group!.name,
      label: "Type the group name to confirm",
      confirmLabel: "Delete group",
      danger: true,
    });
    if (ok && (await run("delete", `/api/sharing/groups/${group!.group_id}`, "DELETE", undefined, "Group deleted."))) onClose();
  }

  async function revokeLink(i: MyInvitation) {
    const ok = await dialogs.confirm({
      title: "Revoke this link?",
      message: "Nobody can join with it any more. People who already joined stay in the group.",
      confirmLabel: "Revoke",
      danger: true,
    });
    if (ok) await run(`inv:${i.invitation_id}`, `/api/sharing/invitations/${i.invitation_id}`, "DELETE", undefined, "Link revoked.");
  }

  return (
    <>
      <Sheet
        open={!link}
        onClose={onClose}
        title={`👥 ${group.name}`}
        description={`${group.member_count} member${group.member_count === 1 ? "" : "s"} · you are ${ROLE_LABEL[group.my_role].toLowerCase()}`}
      >
        <section className="space-y-2">
          <h3 className="font-semibold">Members</h3>
          {roster.loading && <ListSkeleton rows={3} className="h-12" />}
          <ul className="space-y-2">
            {(roster.data ?? []).map((m) => {
              const self = m.member_id === me.id;
              const canRemove = !self && m.role !== "owner" && (isOwner || (group.my_role === "admin" && m.role === "member"));
              return (
                <li key={m.member_id} className={cx(cardClass, "space-y-2 p-3")}>
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate font-medium">
                      {m.name}
                      {self && <span className="text-muted"> (you)</span>}
                    </p>
                    <Badge tone={m.role === "owner" ? "indigo" : m.role === "admin" ? "amber" : "gray"}>{ROLE_LABEL[m.role]}</Badge>
                  </div>
                  {(isOwner && !self) || canRemove ? (
                    <div className="flex flex-wrap gap-2">
                      {isOwner && !self && m.role === "member" && (
                        <Button onClick={() => setRole(m, "admin")} loading={busy === `role:${m.member_id}`}>
                          Make group admin
                        </Button>
                      )}
                      {isOwner && !self && m.role === "admin" && (
                        <Button onClick={() => setRole(m, "member")} loading={busy === `role:${m.member_id}`}>
                          Make member
                        </Button>
                      )}
                      {isOwner && !self && (
                        <Button onClick={() => transfer(m)} loading={busy === `own:${m.member_id}`}>
                          Make owner
                        </Button>
                      )}
                      {canRemove && (
                        <Button variant="danger" onClick={() => remove(m)} loading={busy === `rm:${m.member_id}`}>
                          Remove
                        </Button>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">Members see each other&apos;s names only. Group admins can invite and remove members.</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">What the group can see</h3>
          {shares.loading && <ListSkeleton rows={2} className="h-14" />}
          {shares.error && (
            <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              {isMigrationMsg(shares.error)
                ? "Run supabase/migrations/20261231090000_sharing_member_access.sql in Supabase to see and manage what the group can see."
                : shares.error}
            </p>
          )}
          {shares.data && shares.data.length === 0 && (
            <p className="text-sm text-muted">Nothing yet. Share something below: every member sees it as soon as they join.</p>
          )}
          <ul className="space-y-2">
            {(shares.data ?? []).map((sh) => {
              const others = (roster.data ?? []).filter((m) => m.member_id !== sh.owner_id);
              return (
                <li key={sh.grant_id} className={cx(cardClass, "space-y-2 p-3")}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {KIND_ICON[sh.kind]} {sh.title}
                      </p>
                      <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                        <span>from {sh.mine ? "you" : sh.owner_name}</span>
                        <Badge tone={sh.permission === "edit" ? "amber" : "gray"}>{permissionLabel(sh.permission)}</Badge>
                        {sh.hidden_from.length > 0 && <span>· hidden from {sh.hidden_from.length}</span>}
                      </p>
                    </div>
                    {sh.mine && (
                      <Button variant="danger" onClick={() => stopGroupShare(sh)} loading={busy === `stop:${sh.grant_id}`}>
                        Stop
                      </Button>
                    )}
                  </div>
                  {sh.can_manage && others.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted">Who can see it (tap to switch):</p>
                      <div className="flex flex-wrap gap-2">
                        {others.map((m) => {
                          const hidden = sh.hidden_from.includes(m.member_id);
                          return (
                            <button
                              key={m.member_id}
                              type="button"
                              aria-pressed={!hidden}
                              aria-label={`${m.name}: ${hidden ? "can't see it, tap to allow" : "can see it, tap to hide"}`}
                              disabled={busy === `vis:${sh.grant_id}:${m.member_id}`}
                              onClick={() => setHidden(sh, m, !hidden)}
                              className={cx(
                                "inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm disabled:opacity-50",
                                hidden
                                  ? "border-gray-400 text-muted line-through"
                                  : "border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"
                              )}
                            >
                              <span aria-hidden>{hidden ? "🚫" : "✓"}</span> {m.member_id === me.id ? "You" : m.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {!picking ? (
            <Button className="w-full" onClick={() => setPicking(true)}>
              ➕ Share my things with this group
            </Button>
          ) : (
            <div className={cx(cardClass, "space-y-3 p-3")}>
              <p className="text-sm font-medium">Tick what every member may see:</p>
              <MyItemsPicker
                value={picked}
                onChange={setPicked}
                exclude={(shares.data ?? []).filter((x) => x.mine).map((x) => pickKey({ kind: x.kind, refId: x.ref_id, refKey: x.ref_key }))}
              />
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="h-6 w-6" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
                Allow members to copy them into their own account
              </label>
              {picked.some((p) => SENSITIVE_KINDS.includes(p.kind)) && (
                <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  <span>
                    Contacts and emails hold <strong>other people&apos;s</strong> phone numbers and emails. Share them only if those
                    people would be fine with it. They are view only and can&apos;t be copied.
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <Button variant="primary" className="flex-1" onClick={shareWithGroup} loading={busy === "share"} loadingText="Sharing...">
                  Share {picked.length || ""}
                </Button>
                <Button
                  onClick={() => {
                    setPicking(false);
                    setPicked([]);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>

        {canInvite && (
          <section className={cx(cardClass, "space-y-3 p-3")}>
            <h3 className="font-semibold">Invite people</h3>
            <SelectField label="How many people can use the link" value={uses} onChange={(e) => setUses(Number(e.target.value))}>
              {USES.map((u) => (
                <option key={u.v} value={u.v}>
                  {u.label}
                </option>
              ))}
            </SelectField>
            <SelectField label="Link expires" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY_CHOICES.map((x) => (
                <option key={x.days} value={x.days}>
                  {x.label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Only for this account (optional)"
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              hint="Leave empty for a link anyone can use, up to the number above."
            />
            <Button variant="primary" className="w-full" onClick={invite} loading={busy === "invite"} loadingText="Creating...">
              🔗 Create invitation link
            </Button>

            {pending.length > 0 && (
              <ul className="space-y-2">
                {pending.map((i) => (
                  <li key={i.invitation_id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      {i.locked_email ? `For ${i.locked_email}` : "Open link"} · {i.use_count}/{i.max_uses ?? "∞"} used · until{" "}
                      {new Date(i.expires_at).toLocaleDateString()}
                    </span>
                    <Button variant="danger" onClick={() => revokeLink(i)} loading={busy === `inv:${i.invitation_id}`}>
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <ErrorText>{error || roster.error}</ErrorText>

        <section className="flex flex-wrap gap-2">
          {isOwner && (
            <Button onClick={rename} loading={busy === "rename"}>
              Rename
            </Button>
          )}
          {isOwner ? (
            <Button variant="danger" onClick={del} loading={busy === "delete"}>
              Delete group
            </Button>
          ) : (
            <Button variant="danger" onClick={leave} loading={busy === "leave"}>
              Leave group
            </Button>
          )}
        </section>
        {isOwner && (
          <p className="text-xs text-muted">To leave a group you own, make another member the owner first, or delete it.</p>
        )}
      </Sheet>
      <InviteLinkSheet url={link} what={`join the group "${group.name}"`} onClose={() => setLink(null)} />
    </>
  );
}
