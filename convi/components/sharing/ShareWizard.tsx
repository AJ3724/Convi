"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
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
    person: "📤 Share with a person",
    mode: `📤 Share with ${name}`,
    live: `👁️ What ${name} can view`,
    copy: `📨 Send ${name} a copy`,
  };
  const descriptions: Record<Step, string> = {
    person: "Step 1 of 3: who? Only people you're connected with or share a group with.",
    mode: "Step 2 of 3: how?",
    live: `Step 3 of 3: ${name} can open these sections of yours, read-only, and always sees your latest version. Switch any off at any time.`,
    copy: `Step 3 of 3: tick what to send. ${name} gets an own copy to change; you can send each other your changes to review.`,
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
          {back && <Button onClick={() => setStep(back)}>Back</Button>}
          {!back && <Button onClick={onClose}>Cancel</Button>}
        </>
      }
    >
      {step === "person" && <PersonPicker people={people} error={error} value={to} onChange={setTo} legend="Share with" />}

      {step === "mode" && (
        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => setStep("live")}
            className={cx(cardClass, "min-h-11 space-y-1 border-teal-500 p-3 text-left hover:bg-teal-50 dark:hover:bg-teal-950/40")}
          >
            <span className="block font-semibold">👁️ Let them view my screens (live)</span>
            <span className="block text-sm text-muted">
              They see your folders, notes, maps… as they are now, read-only. Nothing is copied. You choose which sections.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setStep("copy")}
            className={cx(cardClass, "min-h-11 space-y-1 border-indigo-500 p-3 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/40")}
          >
            <span className="block font-semibold">📨 Send a copy they can edit and send back</span>
            <span className="block text-sm text-muted">
              They get their own copy of a folder, a notes book, a map… to change freely. Each of you can send the other
              your changes; you review them before anything changes on your side.
            </span>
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
            <p className="text-sm">
              You share a group with {name}. What group members can view of yours is set per group, in My access settings.
            </p>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                onClose();
                onOpenAccess();
              }}
            >
              Open My access settings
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
