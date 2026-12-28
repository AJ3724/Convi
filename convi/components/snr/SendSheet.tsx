"use client";

import { useEffect, useMemo, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { EmptyState, ListSkeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { clearSnrCache, type Person } from "@/lib/snr/client";
import { EXPIRY_DAYS, KIND_ICON, KIND_LABEL, THIRD_PARTY_WARNING, isThirdParty, type Kind } from "@/lib/snr/kinds";

// An item to send. The single-locations list and district folders are sent by scope
// ("single" | "district:<name>"); the server finds (or makes) their id.
export type SendItem = { kind: Kind; id: string; title: string; scope?: string; meta?: string };
export const sendKey = (i: SendItem) => i.scope ?? i.id;
export const MAX_SEND = 20;

// The people I may send to: those I'm connected with or share a group with (never a search of all users)
export function usePeople(open: boolean) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let alive = true;
    createClient()
      .rpc("sharing_people")
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setError(error.message);
        else setPeople(((data ?? []) as { user_id: string; name: string }[]).map((p) => ({ user_id: p.user_id, name: p.name })));
      });
    return () => {
      alive = false;
    };
  }, [open]);
  return { people, error };
}

export function PersonPicker({
  people,
  error,
  value,
  onChange,
  legend = "Send to",
}: {
  people: Person[] | null;
  error: string;
  value: string;
  onChange: (id: string) => void;
  legend?: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!people && !error && <ListSkeleton rows={2} className="h-11" />}
      {people && people.length === 0 && (
        <EmptyState icon="🤝" title="No one to share with yet.">
          You can share with people you&apos;re connected with or share a group with. Use “Invite a person” first.
        </EmptyState>
      )}
      {people && people.length > 0 && (
        <ul className="max-h-60 space-y-1 overflow-y-auto">
          {people.map((p) => (
            <li key={p.user_id}>
              <label
                className={cx(
                  cardClass,
                  "flex min-h-11 cursor-pointer items-center gap-3 px-3",
                  value === p.user_id && "border-indigo-600 dark:border-indigo-500"
                )}
              >
                <input
                  type="radio"
                  name="snr-to"
                  className="h-5 w-5 accent-indigo-600"
                  checked={value === p.user_id}
                  onChange={() => onChange(p.user_id)}
                />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

// Sends copies: the one transfer behind both "Send a copy" on an item and the Sharing wizard
export function useSendCopies() {
  const toast = useToast();
  return async (to: string, name: string, items: SendItem[], message: string): Promise<boolean> => {
    const r = await api<{ sent: number; failed: { id: string; error: string }[] }>("/api/snr/transfers", {
      method: "POST",
      body: {
        to,
        items: items.map((i) => (i.scope ? { kind: i.kind, scope: i.scope, title: i.title } : { kind: i.kind, id: i.id, title: i.title })),
        message: message.trim() || null,
      },
    });
    if (!r.ok) {
      toast.error(r.error);
      return false;
    }
    clearSnrCache();
    if (r.data.failed.length) toast.error(`${r.data.sent} sent, ${r.data.failed.length} not: ${r.data.failed[0].error}`);
    else toast.success(`Sent to ${name}. They can accept it within ${EXPIRY_DAYS} days.`);
    return true;
  };
}

export function ThirdPartyNote({ items }: { items: SendItem[] }) {
  if (!items.some((i) => isThirdParty(i.kind))) return null;
  return (
    <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">⚠️ {THIRD_PARTY_WARNING}</p>
  );
}

export function MessageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <TextArea
        label="Message (optional)"
        rows={2}
        maxLength={500}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Why you're sending it"
      />
      <p className="text-xs text-muted">They have {EXPIRY_DAYS} days to accept. You can withdraw it until then.</p>
    </>
  );
}

// "Send a copy": pick one person, add a message. With `choices`, the items are ticked from a list first.
export default function SendSheet({
  open,
  onClose,
  items,
  choices,
}: {
  open: boolean;
  onClose: () => void;
  items?: SendItem[];
  choices?: SendItem[];
}) {
  const { people, error: loadError } = usePeople(open);
  const send = useSendCopies();
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set((items ?? []).map(sendKey)));
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

  const all = useMemo(() => choices ?? items ?? [], [choices, items]);
  const chosen = all.filter((i) => picked.has(sendKey(i)));
  const shownChoices = (choices ?? []).filter((c) => c.title.toLowerCase().includes(filter.trim().toLowerCase()));

  async function submit() {
    if (!to || chosen.length === 0) return;
    setBusy(true);
    const ok = await send(to, people?.find((p) => p.user_id === to)?.name ?? "them", chosen, message);
    setBusy(false);
    if (ok) onClose();
  }

  const title = chosen.length === 1 ? `Send a copy of “${chosen[0].title}”` : "Send copies";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`📨 ${title}`}
      description="They get their own copy to keep and change. Nothing of yours becomes visible to them, and the two copies stay linked so you can send each other your changes to review."
      footer={
        <>
          <Button variant="primary" className="flex-1" onClick={submit} loading={busy} disabled={!to || chosen.length === 0}>
            Send{chosen.length > 1 ? ` ${chosen.length} copies` : " a copy"}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      {choices && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">What to send (up to {MAX_SEND})</legend>
          {choices.length > 8 && (
            <input
              className="w-full min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-base dark:border-gray-600 dark:bg-zinc-900"
              placeholder="Filter…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter items"
            />
          )}
          <ul className="max-h-60 space-y-1 overflow-y-auto">
            {shownChoices.map((c) => (
              <li key={sendKey(c)}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-indigo-600"
                    checked={picked.has(sendKey(c))}
                    disabled={!picked.has(sendKey(c)) && picked.size >= MAX_SEND}
                    onChange={() =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (n.has(sendKey(c))) n.delete(sendKey(c));
                        else n.add(sendKey(c));
                        return n;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {KIND_ICON[c.kind]} {c.title}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      {!choices && chosen.length === 1 && (
        <p className="text-sm">
          {KIND_ICON[chosen[0].kind]} {KIND_LABEL[chosen[0].kind]}
          {chosen[0].meta ? ` · ${chosen[0].meta}` : ""}
        </p>
      )}

      <ThirdPartyNote items={chosen} />
      <PersonPicker people={people} error={loadError} value={to} onChange={setTo} />
      <MessageField value={message} onChange={setMessage} />
    </Sheet>
  );
}
