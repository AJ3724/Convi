"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Avatar, Badge, ErrorText } from "@/components/ui/Display";
import { ListGroup, ListRow } from "@/components/ui/List";
import { OverflowMenu, type MenuItem } from "@/components/ui/Controls";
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
        title={group.name}
        description={`${count} member${count === 1 ? "" : "s"} · you are ${ROLE_LABEL[group.my_role].toLowerCase()}`}
      >
        <ListGroup label={`Members · ${count}`}>
          {roster.map((m) => {
            const self = m.member_id === me.id;
            const canRemove = !self && m.role !== "owner" && (isOwner || (group.my_role === "admin" && m.role === "member"));
            const items: MenuItem[] = [
              { label: "Make group admin", icon: "shield", onClick: () => setRole(m, "admin"), hidden: !(isOwner && !self && m.role === "member") },
              { label: "Make member", icon: "user", onClick: () => setRole(m, "member"), hidden: !(isOwner && !self && m.role === "admin") },
              { label: "Make owner", icon: "key", onClick: () => transfer(m), hidden: !(isOwner && !self) },
              { label: "Remove from group", icon: "trash", danger: true, onClick: () => remove(m), hidden: !canRemove },
            ];
            const working = busy === `role:${m.member_id}` || busy === `own:${m.member_id}` || busy === `rm:${m.member_id}`;
            return (
              <ListRow
                key={m.member_id}
                icon={<Avatar name={m.name} size={32} tone={self ? "primary" : "neutral"} />}
                title={self ? `${m.name} (you)` : m.name}
                sub={working ? "Working..." : undefined}
                value={<Badge tone={m.role === "owner" ? "primary" : "neutral"}>{ROLE_LABEL[m.role]}</Badge>}
                trailing={<OverflowMenu label={`Actions for ${m.name}`} title={m.name} items={items} />}
              />
            );
          })}
        </ListGroup>
        <p className="px-1 text-[13px] text-muted">Members see each other&apos;s names only. Each member chooses in My access what others may see.</p>

        {canInvite && (
          <section className={cx(cardClass, "space-y-4 p-4")}>
            <h3 className="text-[16px] font-semibold text-ink">Invite people</h3>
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
            <Button variant="primary" icon="link" className="w-full" onClick={invite} loading={busy === "invite"} loadingText="Creating...">
              Create invitation link
            </Button>

            {pending.length > 0 && (
              <ul role="list" className="divide-y divide-divider rounded-xl border border-line">
                {pending.map((i) => (
                  <li key={i.invitation_id} className="flex items-center gap-2 py-2 pr-2 pl-3.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{i.locked_email ? `For ${i.locked_email}` : "Open link"}</span>
                      <span className="block text-[13px] text-muted">
                        {i.use_count}/{i.max_uses ?? "∞"} used · until {new Date(i.expires_at).toLocaleDateString()}
                      </span>
                    </span>
                    <Button size="sm" variant="danger" onClick={() => revokeLink(i)} loading={busy === `inv:${i.invitation_id}`}>
                      Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <ErrorText>{error}</ErrorText>

        <section className="flex flex-wrap gap-2 border-t border-divider pt-4">
          {isOwner && (
            <Button icon="edit" onClick={rename} loading={busy === "rename"}>
              Rename
            </Button>
          )}
          {isOwner ? (
            <Button variant="danger" icon="trash" onClick={del} loading={busy === "delete"}>
              Delete group
            </Button>
          ) : (
            <Button variant="danger" icon="logout" onClick={leave} loading={busy === "leave"}>
              Leave group
            </Button>
          )}
        </section>
        {isOwner && (
          <p className="text-[13px] text-muted">To leave a group you own, make another member the owner first, or delete it.</p>
        )}
      </Sheet>
      <InviteLinkSheet url={link} what={`join the group "${group.name}"`} onClose={() => setLink(null)} />
    </>
  );
}
