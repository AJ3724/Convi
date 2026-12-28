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
import { useCachedQuery, clearQueryCache } from "@/lib/useCachedQuery";
import { expiryText, isMigrationMsg, permissionLabel, sharing, type MyGroup, type OutgoingShare, type Person } from "@/lib/sharing/client";
import {
  EDIT_HELP,
  EDIT_KINDS,
  EXPIRY_CHOICES,
  KIND_LABEL,
  SENSITIVE_KINDS,
  type Permission,
  type ShareTarget,
} from "@/lib/sharing/kinds";
import InviteLinkSheet from "@/components/sharing/InviteLinkSheet";

const GRANT_EXPIRY = [
  { days: 0, label: "No expiry" },
  ...EXPIRY_CHOICES,
  { days: 90, label: "90 days" },
];

const sameTarget = (s: OutgoingShare, t: ShareTarget) =>
  s.kind === t.kind && (s.ref_id ?? null) === (t.refId ?? null) && (s.ref_key ?? null) === (t.refKey ?? null);

type Data = { people: Person[]; groups: MyGroup[]; shares: OutgoingShare[] };

// Share one of my things: with a person or group I already know, or through a new invitation link.
export default function ShareSheet({ target, open, onClose }: { target: ShareTarget; open: boolean; onClose: () => void }) {
  const dialogs = useDialogs();
  const toast = useToast();
  const canEdit = EDIT_KINDS.includes(target.kind);
  const sensitive = SENSITIVE_KINDS.includes(target.kind);

  const q = useCachedQuery<Data>(open ? "sharing:sheet" : null, async () => {
    const [p, g, s] = await Promise.all([sharing.people(), sharing.myGroups(), sharing.myShares()]);
    const error = p.error ?? g.error ?? s.error;
    if (error) return { data: null, error };
    return { data: { people: p.data ?? [], groups: g.data ?? [], shares: s.data ?? [] }, error: null };
  });
  const people = q.data?.people ?? [];
  const groups = q.data?.groups ?? [];
  const current = (q.data?.shares ?? []).filter((s) => sameTarget(s, target));

  const [to, setTo] = useState("");
  const [permission, setPermission] = useState<Permission>("view");
  const [allowCopy, setAllowCopy] = useState(false);
  const [days, setDays] = useState(0);
  const [ackSensitive, setAckSensitive] = useState(false);
  const [busy, setBusy] = useState<"" | "share" | "link">("");
  const [error, setError] = useState("");

  const [lockEmail, setLockEmail] = useState(true);
  const [email, setEmail] = useState("");
  const [linkDays, setLinkDays] = useState(7);
  const [link, setLink] = useState<string | null>(null);

  const item = {
    kind: target.kind,
    refId: target.refId ?? null,
    refKey: target.refKey ?? null,
    permission: canEdit ? permission : "view",
    allowCopy: !sensitive && allowCopy,
  };

  function refresh() {
    clearQueryCache("sharing:");
    q.reload();
  }

  async function share() {
    setError("");
    if (!to) return setError("Choose a person or a group.");
    if (sensitive && !ackSensitive) return setError("Confirm the warning about other people's details first.");
    setBusy("share");
    const [type, id] = to.split(":");
    const r = await api<{ updated: boolean }>("/api/sharing/grants", {
      method: "POST",
      body: { ...item, userId: type === "u" ? id : undefined, groupId: type === "g" ? id : undefined, expiresDays: days || null },
    });
    setBusy("");
    if (!r.ok) return setError(r.error);
    toast.success(r.data.updated ? "Share updated." : "Shared.");
    setTo("");
    refresh();
  }

  async function createLink() {
    setError("");
    const mail = email.trim();
    if (lockEmail && !mail) return setError("Enter the email of the account to invite, or untick the lock.");
    if (sensitive && !ackSensitive) return setError("Confirm the warning about other people's details first.");
    setBusy("link");
    const r = await api<{ path: string }>("/api/sharing/invitations", {
      method: "POST",
      body: { type: "direct", email: lockEmail ? mail : "", expiresDays: linkDays, items: [item] },
    });
    setBusy("");
    if (!r.ok) return setError(r.error);
    setLink(r.data.path);
    setEmail("");
    refresh();
  }

  async function revoke(s: OutgoingShare) {
    const who = s.grantee_name ?? `the group "${s.group_name}"`;
    const ok = await dialogs.confirm({
      title: `Stop sharing with ${who}?`,
      message: `${who} loses access to "${target.title}" right away, including on screens they have open.`,
      confirmLabel: "Stop sharing",
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/sharing/grants/${s.grant_id}`, { method: "DELETE" });
    if (!r.ok) return toast.error(r.error);
    toast.success("Sharing stopped.");
    refresh();
  }

  return (
    <>
      <Sheet
        open={open && !link}
        onClose={onClose}
        title={`Share "${target.title}"`}
        description={`${KIND_LABEL[target.kind]} · people see your live copy, never a duplicate. You can stop at any time.`}
      >
        {q.loading && <ListSkeleton rows={2} className="h-12" />}
        {q.error && (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            {isMigrationMsg(q.error) ? q.error : `Could not load: ${q.error}`}
          </p>
        )}

        {q.data && (
          <>
            {sensitive && (
              <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                <input
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0"
                  checked={ackSensitive}
                  onChange={(e) => setAckSensitive(e.target.checked)}
                />
                <span>
                  These are <strong>other people&apos;s</strong> phone numbers and emails. Share them only if those people
                  would be fine with it. They are shared view-only and can&apos;t be copied.
                </span>
              </label>
            )}

            <section className="space-y-3">
              <h3 className="font-semibold">Settings</h3>
              {canEdit && (
                <SelectField
                  label="Permission"
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as Permission)}
                  hint={permission === "edit" ? EDIT_HELP[target.kind] : "Can look, but not change anything."}
                >
                  <option value="view">View only</option>
                  <option value="edit">Can edit</option>
                </SelectField>
              )}
              {!sensitive && (
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" className="h-6 w-6" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
                  Allow them to copy it into their own account
                </label>
              )}
            </section>

            <section className={cx(cardClass, "space-y-3 p-3")}>
              <h3 className="font-semibold">With someone you know</h3>
              {people.length === 0 && groups.length === 0 ? (
                <p className="text-sm text-muted">
                  Nobody yet. Send an invitation link below; once accepted, that person shows up here.
                </p>
              ) : (
                <>
                  <SelectField label="Person or group" value={to} onChange={(e) => setTo(e.target.value)}>
                    <option value="">Choose…</option>
                    {people.length > 0 && (
                      <optgroup label="People">
                        {people.map((p) => (
                          <option key={p.user_id} value={`u:${p.user_id}`}>
                            {p.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groups.length > 0 && (
                      <optgroup label="Groups (all members)">
                        {groups.map((g) => (
                          <option key={g.group_id} value={`g:${g.group_id}`}>
                            {g.name} ({g.member_count})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </SelectField>
                  <SelectField label="Expires" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                    {GRANT_EXPIRY.map((x) => (
                      <option key={x.days} value={x.days}>
                        {x.label}
                      </option>
                    ))}
                  </SelectField>
                  <Button variant="primary" className="w-full" onClick={share} loading={busy === "share"} loadingText="Sharing...">
                    Share
                  </Button>
                </>
              )}
            </section>

            <section className={cx(cardClass, "space-y-3 p-3")}>
              <h3 className="font-semibold">With a new person (invitation link)</h3>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="h-6 w-6" checked={lockEmail} onChange={(e) => setLockEmail(e.target.checked)} />
                Only this account can use the link (recommended)
              </label>
              {lockEmail ? (
                <TextField
                  label="Their account email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  hint="A leaked link is useless to anyone else."
                />
              ) : (
                <p className="text-sm text-amber-700 dark:text-amber-400">Anyone who gets this link can accept it once.</p>
              )}
              <SelectField label="Link expires" value={linkDays} onChange={(e) => setLinkDays(Number(e.target.value))}>
                {EXPIRY_CHOICES.map((x) => (
                  <option key={x.days} value={x.days}>
                    {x.label}
                  </option>
                ))}
              </SelectField>
              <Button className="w-full" onClick={createLink} loading={busy === "link"} loadingText="Creating...">
                🔗 Create invitation link
              </Button>
            </section>

            <ErrorText>{error}</ErrorText>

            <section className="space-y-2">
              <h3 className="font-semibold">Who can see it now</h3>
              {current.length === 0 ? (
                <p className="text-sm text-muted">Only you.</p>
              ) : (
                <ul className="space-y-2">
                  {current.map((s) => (
                    <li key={s.grant_id} className={cx(cardClass, "flex items-center gap-2 p-3")}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{s.grantee_name ?? `👥 ${s.group_name}`}</p>
                        <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                          <Badge tone={s.permission === "edit" ? "amber" : "gray"}>{permissionLabel(s.permission)}</Badge>
                          {s.allow_copy && <Badge tone="indigo">Can copy</Badge>}
                          <span>{expiryText(s.expires_at)}</span>
                        </p>
                      </div>
                      <Button variant="danger" onClick={() => revoke(s)}>
                        Stop
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted">To change a share, share again with the same person and new settings.</p>
            </section>
          </>
        )}
      </Sheet>
      <InviteLinkSheet
        path={link}
        what={`see "${target.title}"`}
        onClose={() => {
          setLink(null);
        }}
      />
    </>
  );
}
