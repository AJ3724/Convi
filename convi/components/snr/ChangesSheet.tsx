"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { TextArea } from "@/components/ui/Field";
import { ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import DiffView from "@/components/snr/DiffView";
import { api } from "@/lib/api";
import { diff, summary } from "@/lib/snr/diff";
import { clearSnrCache, snr, type LinkInfo, type MyChanges } from "@/lib/snr/client";

// "Send my changes": shows what is different from the last version we had in common, then sends it
export default function ChangesSheet({ link, onClose, onDone }: { link: LinkInfo; onClose: () => void; onDone?: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<MyChanges | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    snr.myChanges(link.link_id).then((r) => {
      if (!alive) return;
      if (r.error) setError(r.error);
      else if (!r.data) setError("These copies are no longer linked.");
      else setData(r.data);
    });
    return () => {
      alive = false;
    };
  }, [link.link_id]);

  const changes = data ? diff(data.kind, data.agreed, data.mine) : [];

  async function send() {
    setBusy(true);
    const r = await api<{ id: string }>("/api/snr/proposals", {
      method: "POST",
      body: { linkId: link.link_id, note: note.trim() || null, kind: link.kind, title: link.title },
    });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    clearSnrCache();
    toast.success(`Sent to ${link.peer_name} for review.`);
    onDone?.();
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`✏️ Send my changes to ${link.peer_name}`}
      description={`${link.peer_name} sees each change and chooses what to take. Their copy only changes if they accept.`}
      footer={
        <>
          <Button variant="primary" className="flex-1" onClick={send} loading={busy} disabled={!data || changes.length === 0}>
            Send {changes.length} change{changes.length === 1 ? "" : "s"}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <ListSkeleton rows={2} className="h-20" />}
      {data?.outgoing && (
        <p className="rounded-lg bg-indigo-50 p-2 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
          You already sent changes that are waiting. Sending again replaces them with this version.
        </p>
      )}
      {data && (
        <>
          {changes.length > 0 && <p className="font-medium">{summary(data.kind, changes)}</p>}
          <DiffView
            kind={data.kind}
            changes={changes}
            showMine={false}
            snaps={[data.mine, data.agreed]}
            labels={{ base: "Last shared", mine: "Last shared", proposed: "Yours now" }}
          />
          {changes.length > 0 && (
            <TextArea label="Note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </>
      )}
    </Sheet>
  );
}
