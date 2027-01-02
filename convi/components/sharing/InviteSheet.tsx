"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Banner, ErrorText } from "@/components/ui/Display";
import { Checkbox } from "@/components/ui/Controls";
import { useDialogs } from "@/components/ui/Dialogs";
import { api } from "@/lib/api";
import { EXPIRY_CHOICES, SECTION_LABEL, SENSITIVE_SECTIONS, SENSITIVE_WARNING, type Section } from "@/lib/sharing/kinds";
import InviteLinkSheet from "@/components/sharing/InviteLinkSheet";
import { SectionSwitches } from "@/components/sharing/SectionSwitches";

// Invite one person with a link. Once they accept, the two of you are connected and they can
// open the sections switched on here (you can change them any time in My access settings).
// They show you nothing until they decide to.
export default function InviteSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const dialogs = useDialogs();
  const [sections, setSections] = useState<Section[]>([]);
  const [allowCopy, setAllowCopy] = useState(false);
  const [lock, setLock] = useState(true);
  const [email, setEmail] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);

  async function toggle(s: Section, on: boolean) {
    if (on && SENSITIVE_SECTIONS.includes(s)) {
      const ok = await dialogs.confirm({ title: `Share your ${SECTION_LABEL[s]}?`, message: SENSITIVE_WARNING, confirmLabel: "Turn on" });
      if (!ok) return;
    }
    setSections((l) => (on ? [...l, s] : l.filter((x) => x !== s)));
  }

  async function submit() {
    setError("");
    if (lock && !email.trim()) return setError("Enter the email of the account to invite, or untick the lock.");
    setBusy(true);
    const r = await api<{ url: string }>("/api/sharing/invitations", {
      method: "POST",
      body: { type: "direct", email: lock ? email.trim() : "", expiresDays: days, sections, allowCopy },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone();
    setSections([]);
    setEmail("");
    setLink(r.data.url);
  }

  return (
    <>
      <Sheet
        open={open && !link}
        onClose={onClose}
        title="Invite a person"
        description="What they can open once they accept. You can change it later."
      >
        <SectionSwitches label="What they can see of mine" value={sections} onToggle={toggle} />
        {sections.length === 0 && <p className="px-1 text-[13px] text-muted">All off: you&apos;ll be connected and can turn sections on later.</p>}

        <Checkbox
          checked={allowCopy}
          onChange={(e) => setAllowCopy(e.target.checked)}
          label="Let them copy into their own account"
          sub="Folders, maps, hot locations and notes. Never contacts or emails."
        />
        <Checkbox checked={lock} onChange={(e) => setLock(e.target.checked)} label="Only this account can use the link" sub="Recommended" />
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
          <Banner tone="attn">Anyone who gets this link can accept it once.</Banner>
        )}
        <SelectField label="Link expires" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {EXPIRY_CHOICES.map((x) => (
            <option key={x.days} value={x.days}>
              {x.label}
            </option>
          ))}
        </SelectField>

        <ErrorText>{error}</ErrorText>
        <Button variant="primary" size="lg" icon="link" className="w-full" onClick={submit} loading={busy} loadingText="Working...">
          Create invitation link
        </Button>
      </Sheet>
      <InviteLinkSheet
        url={link}
        what="connect with me on Convi"
        onClose={() => {
          setLink(null);
          onClose();
        }}
      />
    </>
  );
}
