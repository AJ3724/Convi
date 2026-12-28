"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/styles";
import SendSheet, { type SendItem } from "@/components/snr/SendSheet";
import ChangesSheet from "@/components/snr/ChangesSheet";
import HistorySheet from "@/components/snr/HistorySheet";
import { api } from "@/lib/api";
import { clearSnrCache, useScopeId, type ItemStates, type LinkInfo } from "@/lib/snr/client";
import type { Kind } from "@/lib/snr/kinds";

// The marker shown on one of my items: who it's linked with and what's waiting
export function linkText(l: LinkInfo) {
  const parts = [`🔗 Linked with ${l.peer_name}`];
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
          className={cx("block text-xs", l.waiting ? "font-medium text-amber-800 dark:text-amber-300" : "text-indigo-800 dark:text-indigo-300")}
        >
          {linkText(l)}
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
      <Button className="shrink-0" onClick={() => setOpen(true)} aria-label="Send copies to someone">
        📨 Send…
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
            "inline-flex min-h-11 max-w-full items-center rounded-full border px-3 text-left text-sm",
            l.waiting
              ? "border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
              : "border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-100"
          )}
        >
          <span className="truncate">{linkText(l)}</span>
        </button>
      ))}
      <Button onClick={() => setSending(true)}>📨 Send a copy</Button>
      {versions > 0 && <Button onClick={() => setHistory(true)}>🕘 History</Button>}

      {sending && <SendSheet open onClose={() => { setSending(false); refresh(); }} items={[{ kind, id, title, scope, meta }]} />}
      {history && <HistorySheet kind={kind} itemId={id} title={title} onClose={() => setHistory(false)} onRestored={() => { refresh(); onItemChanged?.(); }} />}
      {changes && <ChangesSheet link={changes} onClose={() => setChanges(null)} onDone={refresh} />}
      {openLink && (
        <Sheet
          open
          onClose={() => setOpenLink(null)}
          title={`🔗 “${title}”`}
          description={`${openLink.i_sent_it ? "You sent this to" : "You received this from"} ${openLink.peer_name}. Each of you has your own copy; you can send each other changes to review.`}
        >
          {!openLink.peer_active && (
            <p className="text-sm text-muted">{openLink.peer_name}&apos;s account isn&apos;t available right now.</p>
          )}
          <div className="grid gap-2">
            {openLink.waiting > 0 && (
              <ButtonLink variant="primary" href="/sharing?tab=received">
                Review changes ({openLink.waiting} waiting)
              </ButtonLink>
            )}
            <Button
              variant={openLink.waiting ? "secondary" : "primary"}
              onClick={() => {
                setChanges(openLink);
                setOpenLink(null);
              }}
            >
              ✏️ Send my changes to {openLink.peer_name}
            </Button>
            <Button variant="danger" onClick={() => unlink(openLink)}>
              Unlink
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
