"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Badge, ErrorText } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import type { GroupOverview, MyInvitation, Role } from "@/lib/sharing/client";
import { EXPIRY_CHOICES } from "@/lib/sharing/kinds";
import InviteLinkSheet from "@/components/sharing/InviteLinkSheet";

type RosterMember = { member_id: string; name: string; role: Role };

const ROLE_LABEL = { owner: "Owner", admin: "Group admin", member: "Member" } as const;
const USES = [
  { v: 1, label: "1 person" },
  { v: 5, label: "5 people" },
  { v: 10, label: "10 people" },
  { v: 0, label: "Unlimited until it expires" },
];

// Members, roles, invitation links, rename/delete/leave of one group.
// What each member sees of my data is set in "My access settings", never here:
// the group owner and group admins manage members only, not anyone's data.
export default function GroupSheet({
  group,
  invitations,
  onClose,
  onChanged,
}: {
  group: GroupOverview | null;
  invitations: MyInvitation[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const [uses, setUses] = useState(5);
  const [days, setDays] = useState(7);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);

  if (!group) return null;
  const isOwner = group.my_role === "owner";
  const canInvite = group.my_role === "owner" || group.my_role === "admin";
  const pending = invitations.filter((i) => i.group_id === group.id && i.status === "pending");
  const ORDER = { owner: 0, admin: 1, member: 2 } as const;
  const roster: RosterMember[] = [
    { member_id: me.id ?? "", name: "You", role: group.my_role },
    ...group.members.map((m) => ({ member_id: m.id, name: m.name, role: m.role })),
  ].sort((a, b) => ORDER[a.role] - ORDER[b.role]);
  const count = roster.length;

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
    onChanged();
    return true;
  }

  async function invite() {
    setError("");
    setBusy("invite");
    const r = await api<{ url: string }>("/api/sharing/invitations", {
      method: "POST",
      body: { type: "group", groupId: group!.id, maxUses: uses || null, expiresDays: days, email: email.trim() },
    });
    setBusy("");
    if (!r.ok) return setError(r.error);
    setLink(r.data.url);
    setEmail("");
    onChanged();
  }

  async function remove(m: RosterMember) {
    const ok = await dialogs.confirm({
      title: `Remove ${m.name} from "${group!.name}"?`,
      message: `Right away, ${m.name} stops seeing anything members show in this group, and nobody in the group sees anything of ${m.name}'s any more.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) await run(`rm:${m.member_id}`, `/api/sharing/groups/${group!.id}/members/${m.member_id}`, "DELETE", undefined, "Member removed.");
  }

  async function setRole(m: RosterMember, role: "admin" | "member") {
    await run(`role:${m.member_id}`, `/api/sharing/groups/${group!.id}/members/${m.member_id}`, "PATCH", { role }, "Role changed.");
  }

  async function transfer(m: RosterMember) {
    const ok = await dialogs.confirm({
      title: `Make ${m.name} the owner?`,
      message: `${m.name} becomes the owner and can remove you or delete the group. You stay in it as a group admin.`,
      confirmLabel: "Transfer ownership",
      danger: true,
    });
    if (ok) await run(`own:${m.member_id}`, `/api/sharing/groups/${group!.id}/members/${m.member_id}`, "PATCH", { transfer: true }, "Ownership transferred.");
  }

  async function leave() {
    const ok = await dialogs.confirm({
      title: `Leave "${group!.name}"?`,
      message: "Right away you stop seeing anything of the members' through this group, and they stop seeing anything of yours.",
      confirmLabel: "Leave group",
      danger: true,
    });
    if (ok && (await run("leave", `/api/sharing/groups/${group!.id}/members/${me.id}`, "DELETE", undefined, "You left the group."))) {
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
    if (name !== null) await run("rename", `/api/sharing/groups/${group!.id}`, "PATCH", { name }, "Group renamed.");
  }

  async function del() {
    const ok = await dialogs.typedConfirm({
      title: `Delete "${group!.name}"?`,
      message: "All access through this group ends for everyone, and its invitation links stop working. Nobody's own data is deleted.",
      expected: group!.name,
      label: "Type the group name to confirm",
      confirmLabel: "Delete group",
      danger: true,
    });
    if (ok && (await run("delete", `/api/sharing/groups/${group!.id}`, "DELETE", undefined, "Group deleted."))) onClose();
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
        description={`${count} member${count === 1 ? "" : "s"} · you are ${ROLE_LABEL[group.my_role].toLowerCase()}`}
      >
        <section className="space-y-2">
          <h3 className="font-semibold">Members</h3>
          <ul className="space-y-2">
            {roster.map((m) => {
              const self = m.member_id === me.id;
              const canRemove = !self && m.role !== "owner" && (isOwner || (group.my_role === "admin" && m.role === "member"));
              return (
                <li key={m.member_id} className={cx(cardClass, "space-y-2 p-3")}>
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate font-medium">
                      {m.name}
                    </p>
                    <Badge tone={m.role === "owner" ? "primary" : m.role === "admin" ? "attn" : "neutral"}>{ROLE_LABEL[m.role]}</Badge>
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
          <p className="text-xs text-muted">
            Members see each other&apos;s names only. Group admins can invite and remove members. Joining shows nothing by
            itself: each member chooses in My access settings what the others may see.
          </p>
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

        <ErrorText>{error}</ErrorText>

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
