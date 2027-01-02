"use client";

import { useCallback, useEffect, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import DiffView from "@/components/snr/DiffView";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { dropMapDraft } from "@/lib/places";
import { diff, summary } from "@/lib/snr/diff";
import { clearSnrCache, snr, type History, type Version } from "@/lib/snr/client";
import type { Kind } from "@/lib/snr/kinds";

const REASON: Record<Version["reason"], string> = {
  accepted: "Before accepting changes",
  partially_accepted: "Before accepting some changes",
  before_restore: "Before a restore",
  restore: "Restored",
};

// Earlier versions of one of my items (kept when I accept changes or restore), with Restore
export default function HistorySheet({
  kind,
  itemId,
  title,
  onClose,
  onRestored,
}: {
  kind: Kind;
  itemId: string;
  title: string;
  onClose: () => void;
  onRestored?: () => void;
}) {
  const dialogs = useDialogs();
  const toast = useToast();
  const me = useMe();
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await snr.history(kind, itemId);
    if (r.error) setError(r.error);
    else if (!r.data) setError("This item no longer exists.");
    else setData(r.data);
  }, [kind, itemId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function restore(v: Version) {
    if (!data) return;
    const changes = diff(kind, data.current, v.snapshot);
    const back = changes.filter((c) => c.type === "added").length; // deleted since: they come back
    const gone = changes.filter((c) => c.type === "removed").length; // added since: they go
    const ok = await dialogs.confirm({
      title: "Restore this version?",
      message: `“${title}” goes back to how it was on ${new Date(v.created_at).toLocaleString()}: ${summary(kind, changes)}.${
        back ? ` ${back} deleted item${back === 1 ? " comes" : "s come"} back.` : ""
      }${gone ? ` ${gone} item${gone === 1 ? "" : "s"} added since ${gone === 1 ? "is" : "are"} removed.` : ""} The current version is kept in the history, so you can undo this.`,
      confirmLabel: "Restore",
    });
    if (!ok) return;
    setBusy(v.id);
    const r = await api("/api/snr/versions/" + v.id, { method: "POST", body: { expectedHash: data.current_hash } });
    setBusy("");
    if (!r.ok) {
      toast.error(r.error);
      return load();
    }
    clearSnrCache();
    if (kind === "saved_map" && me.id) dropMapDraft(me.id, itemId);
    toast.success("Restored.");
    onRestored?.();
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title={`History of “${title}”`} description="Kept for 90 days, the last 20 versions.">
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <ListSkeleton rows={2} />}
      {data && data.versions.length === 0 && <EmptyState icon="history" title="No earlier versions" />}
      {data && (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {data.versions.map((v) => {
            const changes = diff(kind, data.current, v.snapshot);
            return (
              <li key={v.id} className="space-y-3 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink">{new Date(v.created_at).toLocaleString()}</span>
                    <span className="block text-[13px] text-muted">
                      {REASON[v.reason]}
                      {v.from_name ? ` from ${v.from_name}` : ""} · {changes.length} difference{changes.length === 1 ? "" : "s"} from now
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id}>
                    {open === v.id ? "Hide" : "Compare"}
                  </Button>
                  <Button size="sm" variant="primary" icon="history" onClick={() => restore(v)} loading={busy === v.id} disabled={changes.length === 0}>
                    Restore this version
                  </Button>
                </div>
                {open === v.id && (
                  <DiffView
                    kind={kind}
                    changes={changes}
                    showMine={false}
                    snaps={[v.snapshot, data.current]}
                    labels={{ base: "Now", mine: "Now", proposed: "This version" }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
