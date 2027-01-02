"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { Icon, IconBadge } from "@/components/ui/Icon";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import type { Overview } from "@/lib/sharing/client";
import { SECTION_LABEL, SENSITIVE_SECTIONS, SENSITIVE_WARNING, type Section } from "@/lib/sharing/kinds";
import { SectionSwitches } from "@/components/sharing/SectionSwitches";
import ItemPicker from "@/components/snr/ItemPicker";
import { MessageField, PersonPicker, ThirdPartyNote, usePeople, useSendCopies, type SendItem } from "@/components/snr/SendSheet";

type Step = "person" | "mode" | "live" | "copy";

// "Share with a person": one wizard for both kinds of sharing.
// 1. Pick a person (only people I'm connected with or share a group with).
// 2. Pick how: let them view my screens (live, read-only, what the section switches allow),
//    or send a copy they can edit and send back (an independent, linked copy).
// 3. Live: the section switches for that person. Copy: tick what to send, add a message, send.
// "Send a copy" on a folder, book or map leads to the same transfer.
export default function ShareWizard({
  open,
  onClose,
  overview,
  onChanged,
  onOpenAccess,
}: {
  open: boolean;
  onClose: () => void;
  overview: Overview;
  onChanged: () => void;
  onOpenAccess: () => void; // go to My access settings (people I share a group with)
}) {
  const me = useMe();
  const dialogs = useDialogs();
  const toast = useToast();
  const { people, error } = usePeople(open);
  const send = useSendCopies();
  const [step, setStep] = useState<Step>("person");
  const [to, setTo] = useState("");
  const [items, setItems] = useState<SendItem[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  const person = people?.find((p) => p.user_id === to) ?? null;
  const name = person?.name ?? "them";
  const direct = overview.connections.find((c) => c.peer_id === to) ?? null;

  async function toggleSection(sec: Section, on: boolean) {
    if (!direct) return;
    if (on && SENSITIVE_SECTIONS.includes(sec)) {
      const ok = await dialogs.confirm({
        title: `Let ${name} see your ${SECTION_LABEL[sec]}?`,
        message: SENSITIVE_WARNING,
        confirmLabel: `Turn on ${SECTION_LABEL[sec]}`,
      });
      if (!ok) return;
    }
    setBusy(`sec:${sec}`);
    const r = await api(`/api/sharing/access/direct/${direct.peer_id}`, { method: "PUT", body: { action: "set", section: sec, on } });
    setBusy("");
    if (!r.ok) toast.error(r.error);
    onChanged();
  }

  async function submit() {
    if (!to || items.length === 0) return;
    setBusy("send");
    const ok = await send(to, name, items, message);
    setBusy("");
    if (ok) {
      onChanged();
      onClose();
    }
  }

  const titles: Record<Step, string> = {
    person: "Share with a person",
    mode: `Share with ${name}`,
    live: `What ${name} can view`,
    copy: `Send ${name} a copy`,
  };
  const descriptions: Record<Step, string> = {
    person: "Step 1 of 3 · People you're connected with",
    mode: "Step 2 of 3 · How?",
    live: `Step 3 of 3 · Read-only, always your latest version`,
    copy: `Step 3 of 3 · ${name} gets their own copy to change`,
  };

  const back = step === "mode" ? "person" : step === "live" || step === "copy" ? "mode" : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={titles[step]}
      description={descriptions[step]}
      footer={
        <>
          {back && (
            <Button className="flex-1" onClick={() => setStep(back)}>
              Back
            </Button>
          )}
          {!back && (
            <Button className="flex-1" onClick={onClose}>
              Cancel
            </Button>
          )}
          {step === "person" && (
            <Button variant="primary" className="flex-1" disabled={!to} onClick={() => setStep("mode")}>
              Next
            </Button>
          )}
          {step === "copy" && (
            <Button variant="primary" className="flex-1" onClick={submit} loading={busy === "send"} disabled={items.length === 0}>
              {items.length > 1 ? `Send ${items.length} copies` : "Send a copy"}
            </Button>
          )}
          {step === "live" && (
            <Button variant="primary" className="flex-1" onClick={onClose}>
              Done
            </Button>
          )}
        </>
      }
    >
      {step === "person" && <PersonPicker people={people} error={error} value={to} onChange={setTo} legend="Share with" />}

      {step === "mode" && (
        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => setStep("live")}
            className="flex min-h-11 items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-primary hover:bg-primary-tint"
          >
            <IconBadge name="eye" size={40} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Let them view my screens</span>
              <span className="block text-[13px] text-muted">Live and read-only. Nothing is copied. You pick the sections.</span>
            </span>
            <Icon name="chevronRight" size={18} className="mt-3 text-faint" />
          </button>
          <button
            type="button"
            onClick={() => setStep("copy")}
            className="flex min-h-11 items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-primary hover:bg-primary-tint"
          >
            <IconBadge name="send" size={40} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Send a copy they can edit</span>
              <span className="block text-[13px] text-muted">They change their copy and can send changes back for you to review.</span>
            </span>
            <Icon name="chevronRight" size={18} className="mt-3 text-faint" />
          </button>
        </div>
      )}

      {step === "live" &&
        (direct ? (
          <SectionSwitches
            label={`What ${name} can see of mine`}
            value={direct.i_show}
            onToggle={toggleSection}
            busy={(busy.startsWith("sec:") ? (busy.slice(4) as Section) : null) ?? null}
          />
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink-2">You share a group with {name}. Group access is set per group in My access.</p>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                onClose();
                onOpenAccess();
              }}
            >
              Open My access
            </Button>
          </div>
        ))}

      {step === "copy" && me.id && (
        <>
          <ItemPicker owner={me.id} picked={items} onChange={setItems} />
          <ThirdPartyNote items={items} />
          <MessageField value={message} onChange={setMessage} />
        </>
      )}
    </Sheet>
  );
}
