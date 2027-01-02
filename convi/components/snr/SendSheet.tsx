"use client";

import { useEffect, useMemo, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { Avatar, Banner, EmptyState, ListSkeleton } from "@/components/ui/Display";
import { Checkbox } from "@/components/ui/Controls";
import { SearchField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { KIND_ICON_NAME } from "@/components/ui/sectionIcons";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { clearSnrCache, type Person } from "@/lib/snr/client";
import { EXPIRY_DAYS, KIND_LABEL, THIRD_PARTY_WARNING, isThirdParty, type Kind } from "@/lib/snr/kinds";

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
      <legend className="mb-1 text-sm font-semibold text-ink-2">{legend}</legend>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!people && !error && <ListSkeleton rows={2} />}
      {people && people.length === 0 && (
        <EmptyState icon="sharing" title="No one to share with yet">
          You can share with people you&apos;re connected with or share a group with. Invite a person first.
        </EmptyState>
      )}
      {people && people.length > 0 && (
        <ul role="list" className="max-h-64 divide-y divide-divider overflow-y-auto rounded-2xl border border-line bg-surface">
          {people.map((p) => (
            <li key={p.user_id}>
              <label
                className={cx(
                  "flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 transition-colors hover:bg-ground",
                  value === p.user_id && "bg-primary-tint"
                )}
              >
                <Avatar name={p.name} size={32} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{p.name}</span>
                <input
                  type="radio"
                  name="snr-to"
                  className="h-5 w-5 accent-primary"
                  checked={value === p.user_id}
                  onChange={() => onChange(p.user_id)}
                />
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
    <Banner tone="attn">{THIRD_PARTY_WARNING}</Banner>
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
      <p className="text-[13px] text-muted">They have {EXPIRY_DAYS} days to accept. You can withdraw it until then.</p>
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
      title={title}
      description="They get their own copy to keep and change. Nothing of yours becomes visible to them. The copies stay linked so you can send each other changes to review."
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" className="flex-1" onClick={submit} loading={busy} disabled={!to || chosen.length === 0}>
            Send{chosen.length > 1 ? ` ${chosen.length} copies` : " a copy"}
          </Button>
        </>
      }
    >
      {choices && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-ink-2">What to send (up to {MAX_SEND})</legend>
          {choices.length > 8 && <SearchField label="Filter items" placeholder="Filter" value={filter} onChange={setFilter} />}
          <ul role="list" className="max-h-64 divide-y divide-divider overflow-y-auto rounded-2xl border border-line bg-surface">
            {shownChoices.map((c) => (
              <li key={sendKey(c)} className="px-4">
                <Checkbox
                  className="flex w-full"
                  label={
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon name={KIND_ICON_NAME[c.kind]} size={18} className="text-muted" />
                      <span className="truncate">{c.title}</span>
                    </span>
                  }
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
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      {!choices && chosen.length === 1 && (
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <Icon name={KIND_ICON_NAME[chosen[0].kind]} size={18} className="text-muted" />
          {KIND_LABEL[chosen[0].kind]}
          {chosen[0].meta ? ` · ${chosen[0].meta}` : ""}
        </p>
      )}

      <ThirdPartyNote items={chosen} />
      <PersonPicker people={people} error={loadError} value={to} onChange={setTo} />
      <MessageField value={message} onChange={setMessage} />
    </Sheet>
  );
}
