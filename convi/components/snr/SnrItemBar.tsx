"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/styles";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/List";
import { Banner } from "@/components/ui/Display";
import SendSheet, { type SendItem } from "@/components/snr/SendSheet";
import ChangesSheet from "@/components/snr/ChangesSheet";
import HistorySheet from "@/components/snr/HistorySheet";
import { api } from "@/lib/api";
import { clearSnrCache, useScopeId, type ItemStates, type LinkInfo } from "@/lib/snr/client";
import type { Kind } from "@/lib/snr/kinds";

// The marker shown on one of my items: who it's linked with and what's waiting
export function linkText(l: LinkInfo) {
  const parts = [`Linked with ${l.peer_name}`];
  if (l.waiting) parts.push(`${l.waiting} change${l.waiting === 1 ? "" : "s"} waiting`);
  else if (l.changed) parts.push("you have changes to send");
  if (l.outgoing) parts.push("sent, waiting for review");
  return parts.join(" · ");
}

// The small marker for a collapsed card (not a button: the card itself opens on tap)
export function LinkMarker({ states, id }: { states: ItemStates; id: string }) {
  if (!states.enabled) return null;
  const links = states.links.get(id) ?? [];
  if (links.length === 0) return null;
  return (
    <>
      {links.map((l) => (
        <span
          key={l.link_id}
          className={cx("mt-0.5 flex items-center gap-1 text-[13px]", l.waiting ? "font-semibold text-attn" : "text-primary-ink")}
        >
          <Icon name="link" size={14} />
          <span className="min-w-0 truncate">{linkText(l)}</span>
        </span>
      ))}
    </>
  );
}

// "📨 Send copies…" for a whole list: tick the items to send
export function SendManyButton({ states, choices }: { states: ItemStates; choices: SendItem[] }) {
  const [open, setOpen] = useState(false);
  if (!states.enabled || choices.length === 0) return null;
  return (
    <>
      <Button size="sm" icon="send" className="shrink-0" onClick={() => setOpen(true)} aria-label="Send copies to someone">
        Send
      </Button>
      {open && (
        <SendSheet
          open
          onClose={() => {
            setOpen(false);
            clearSnrCache();
            states.reload();
          }}
          choices={choices}
        />
      )}
    </>
  );
}

// Send & review controls for one item in my own lists. Renders nothing while viewing
// someone else's screens or in "Open as user".
export default function SnrItemBar({
  kind,
  id: givenId,
  scope,
  title,
  meta,
  states,
  className,
  onItemChanged,
}: {
  kind: Kind;
  id?: string;
  scope?: string; // my single-locations list ("single") or a district folder ("district:<name>")
  title: string;
  meta?: string;
  states: ItemStates;
  className?: string;
  onItemChanged?: () => void; // the item itself changed (restore): reload the page's data
}) {
  const scopeId = useScopeId(scope ?? null);
  const id = (scope ? scopeId : givenId) ?? "";
  const [sending, setSending] = useState(false);
  const [openLink, setOpenLink] = useState<LinkInfo | null>(null);
  const [changes, setChanges] = useState<LinkInfo | null>(null);
  const [history, setHistory] = useState(false);
  const dialogs = useDialogs();
  const toast = useToast();
  if (!states.enabled) return null;
  const links = id ? states.links.get(id) ?? [] : [];
  const versions = id ? states.history[id] ?? 0 : 0;
  const refresh = () => {
    clearSnrCache();
    states.reload();
  };

  async function unlink(l: LinkInfo) {
    const ok = await dialogs.confirm({
      title: `Unlink from ${l.peer_name}?`,
      message: `Both copies stay as they are, as separate items. You won't be able to send each other changes for “${title}” any more, and changes waiting for review are cancelled.`,
      confirmLabel: "Unlink",
      danger: true,
    });
    if (!ok) return;
    const r = await api(`/api/snr/links/${l.link_id}`, { method: "DELETE" });
    if (!r.ok) return toast.error(r.error);
    toast.success("Unlinked.");
    setOpenLink(null);
    refresh();
  }

  return (
    <div className={cx("flex flex-wrap items-center gap-2", className)}>
      {links.map((l) => (
        <button
          key={l.link_id}
          type="button"
          onClick={() => setOpenLink(l)}
          className={cx(
            "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-left text-sm font-semibold",
            l.waiting ? "border-attn-line bg-attn-tint text-attn-strong" : "border-primary/30 bg-primary-tint text-primary-ink"
          )}
        >
          <Icon name="link" size={16} />
          <span className="truncate">{linkText(l)}</span>
        </button>
      ))}
      <Button size="sm" icon="send" onClick={() => setSending(true)}>
        Send a copy
      </Button>
      {versions > 0 && (
        <Button size="sm" variant="ghost" icon="history" onClick={() => setHistory(true)}>
          History
        </Button>
      )}

      {sending && <SendSheet open onClose={() => { setSending(false); refresh(); }} items={[{ kind, id, title, scope, meta }]} />}
      {history && <HistorySheet kind={kind} itemId={id} title={title} onClose={() => setHistory(false)} onRestored={() => { refresh(); onItemChanged?.(); }} />}
      {changes && <ChangesSheet link={changes} onClose={() => setChanges(null)} onDone={refresh} />}
      {openLink && (
        <Sheet
          open
          onClose={() => setOpenLink(null)}
          title={`“${title}”`}
          description={`${openLink.i_sent_it ? "Sent to" : "Received from"} ${openLink.peer_name}. You each have your own copy.`}
        >
          {!openLink.peer_active && <Banner>{openLink.peer_name}&apos;s account isn&apos;t available right now.</Banner>}
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line">
            {openLink.waiting > 0 && (
              <ListRow
                icon="inbox"
                iconTone="attn"
                title="Review changes"
                sub={`${openLink.waiting} waiting`}
                href="/sharing?tab=received"
              />
            )}
            <ListRow
              icon="send"
              title={`Send my changes to ${openLink.peer_name}`}
              onClick={() => {
                setChanges(openLink);
                setOpenLink(null);
              }}
            />
            <ListRow icon="unlink" danger chevron={false} title="Unlink" onClick={() => unlink(openLink)} />
          </ul>
        </Sheet>
      )}
    </div>
  );
}
