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

export type SendItem = { kind: Kind; id: string; title: string };

// "Send to…": pick one person I'm connected with (never a search of all users), add a message.
// With `choices`, the items to send are ticked from a list first.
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
  const toast = useToast();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set((items ?? []).map((i) => i.id)));
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    createClient()
      .rpc("sharing_people")
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setLoadError(error.message);
        else setPeople(((data ?? []) as { user_id: string; name: string }[]).map((p) => ({ user_id: p.user_id, name: p.name })));
      });
    return () => {
      alive = false;
    };
  }, [open]);

  const all = useMemo(() => choices ?? items ?? [], [choices, items]);
  const chosen = all.filter((i) => picked.has(i.id));
  const shownChoices = (choices ?? []).filter((c) => c.title.toLowerCase().includes(filter.trim().toLowerCase()));
  const sensitive = chosen.some((i) => isThirdParty(i.kind));

  async function send() {
    if (!to || chosen.length === 0) return;
    setBusy(true);
    const r = await api<{ sent: number; failed: { id: string; error: string }[] }>("/api/snr/transfers", {
      method: "POST",
      body: { to, items: chosen.map((i) => ({ kind: i.kind, id: i.id, title: i.title })), message: message.trim() || null },
    });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    clearSnrCache();
    const name = people?.find((p) => p.user_id === to)?.name ?? "them";
    if (r.data.failed.length) toast.error(`${r.data.sent} sent, ${r.data.failed.length} not: ${r.data.failed[0].error}`);
    else toast.success(`Sent to ${name}. They can accept it within ${EXPIRY_DAYS} days.`);
    onClose();
  }

  const title = chosen.length === 1 ? `Send “${chosen[0].title}”` : choices ? "Send items" : "Send";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`📨 ${title}`}
      description="They get their own copy to keep and change. Nothing of yours becomes visible to them, and the two copies stay linked so you can send each other changes."
      footer={
        <>
          <Button variant="primary" className="flex-1" onClick={send} loading={busy} disabled={!to || chosen.length === 0}>
            Send{chosen.length > 1 ? ` ${chosen.length} items` : ""}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      {choices && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">What to send (up to 20)</legend>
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
              <li key={c.id}>
                <label className="flex min-h-11 items-center gap-3 rounded-lg px-2 hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-indigo-600"
                    checked={picked.has(c.id)}
                    disabled={!picked.has(c.id) && picked.size >= 20}
                    onChange={() =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (n.has(c.id)) n.delete(c.id);
                        else n.add(c.id);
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
        </p>
      )}

      {sensitive && (
        <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          ⚠️ {THIRD_PARTY_WARNING}
        </p>
      )}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Send to</legend>
        {loadError && <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>}
        {!people && !loadError && <ListSkeleton rows={2} className="h-11" />}
        {people && people.length === 0 && (
          <EmptyState icon="🤝" title="No one to send to yet.">
            You can send to people you&apos;re connected with or share a group with. Invite someone from the Sharing page first.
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
                    to === p.user_id && "border-indigo-600 dark:border-indigo-500"
                  )}
                >
                  <input
                    type="radio"
                    name="snr-to"
                    className="h-5 w-5 accent-indigo-600"
                    checked={to === p.user_id}
                    onChange={() => setTo(p.user_id)}
                  />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <TextArea
        label="Message (optional)"
        rows={2}
        maxLength={500}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Why you're sending it"
      />
      <p className="text-xs text-muted">They have {EXPIRY_DAYS} days to accept. You can withdraw it until then.</p>
    </Sheet>
  );
}
