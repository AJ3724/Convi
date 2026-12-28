"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { ErrorText } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { sharing, type Person } from "@/lib/sharing/client";
import { EXPIRY_CHOICES, SENSITIVE_KINDS } from "@/lib/sharing/kinds";
import InviteLinkSheet from "@/components/sharing/InviteLinkSheet";
import MyItemsPicker, { type PickedItem } from "@/components/sharing/MyItemsPicker";

// Share several of my things with one person at once: someone I already know (immediately),
// or a new person through an invitation link (they see everything as soon as they accept).
export default function InviteSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const people = useCachedQuery<Person[]>(open ? "sharing:people" : null, () => sharing.people());
  const [to, setTo] = useState("new");
  const [picked, setPicked] = useState<PickedItem[]>([]);
  const [allowCopy, setAllowCopy] = useState(false);
  const [ack, setAck] = useState(false);
  const [lock, setLock] = useState(true);
  const [email, setEmail] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const sensitive = picked.some((p) => SENSITIVE_KINDS.includes(p.kind));

  const items = () =>
    picked.map((p) => ({
      kind: p.kind,
      refId: p.refId,
      refKey: p.refKey,
      permission: p.permission,
      allowCopy: allowCopy && !SENSITIVE_KINDS.includes(p.kind),
    }));

  function reset() {
    setPicked([]);
    setAck(false);
    setEmail("");
  }

  async function submit() {
    setError("");
    if (picked.length === 0) return setError("Tick at least one thing to share.");
    if (sensitive && !ack) return setError("Confirm the warning about other people's details first.");

    if (to !== "new") {
      setBusy(true);
      let failed = "";
      for (const it of items()) {
        const r = await api("/api/sharing/grants", { method: "POST", body: { ...it, userId: to } });
        if (!r.ok) failed = r.error;
      }
      setBusy(false);
      onDone();
      if (failed) return setError(failed);
      toast.success("Shared. They can see it now.");
      reset();
      return onClose();
    }

    if (lock && !email.trim()) return setError("Enter the email of the account to invite, or untick the lock.");
    setBusy(true);
    const r = await api<{ url: string }>("/api/sharing/invitations", {
      method: "POST",
      body: { type: "direct", email: lock ? email.trim() : "", expiresDays: days, items: items() },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone();
    reset();
    setLink(r.data.url);
  }

  return (
    <>
      <Sheet
        open={open && !link}
        onClose={onClose}
        title="Share with a person"
        description="Pick everything they may see. Nothing else of yours is visible to them."
      >
        <SelectField label="With" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="new">A new person (invitation link)</option>
          {(people.data ?? []).map((p) => (
            <option key={p.user_id} value={p.user_id}>
              {p.name}
            </option>
          ))}
        </SelectField>

        <div className="space-y-2">
          <p className="text-sm font-medium">What they can see</p>
          <MyItemsPicker value={picked} onChange={setPicked} />
        </div>

        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-6 w-6" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
          Allow them to copy it into their own account
        </label>
        {sensitive && (
          <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>
              Contacts and emails hold <strong>other people&apos;s</strong> phone numbers and emails. Share them only if those people
              would be fine with it. They are view only and can&apos;t be copied.
            </span>
          </label>
        )}

        {to === "new" && (
          <>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="h-6 w-6" checked={lock} onChange={(e) => setLock(e.target.checked)} />
              Only this account can use the link (recommended)
            </label>
            {lock ? (
              <TextField
                label="Their account email"
                type="email"
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            ) : (
              <p className="text-sm text-amber-700 dark:text-amber-400">Anyone who gets this link can accept it once.</p>
            )}
            <SelectField label="Link expires" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY_CHOICES.map((x) => (
                <option key={x.days} value={x.days}>
                  {x.label}
                </option>
              ))}
            </SelectField>
          </>
        )}

        <ErrorText>{error}</ErrorText>
        <Button variant="primary" size="lg" className="w-full" onClick={submit} loading={busy} loadingText="Working...">
          {to === "new" ? "🔗 Create invitation link" : `Share ${picked.length || ""}`}
        </Button>
      </Sheet>
      <InviteLinkSheet
        url={link}
        what="see what I share"
        onClose={() => {
          setLink(null);
          onClose();
        }}
      />
    </>
  );
}
