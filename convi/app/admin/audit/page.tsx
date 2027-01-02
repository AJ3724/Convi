"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/auth/roles";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { cardClass, pageClass } from "@/components/ui/styles";

const LABEL: Record<string, { text: string; tone: "primary" | "neutral" | "attn" | "danger" }> = {
  "account.create": { text: "Created account", tone: "primary" },
  "account.edit": { text: "Edited account", tone: "neutral" },
  "account.promote": { text: "Promoted", tone: "primary" },
  "account.demote": { text: "Demoted", tone: "attn" },
  "account.disable": { text: "Disabled", tone: "danger" },
  "account.enable": { text: "Enabled", tone: "primary" },
  "account.delete": { text: "Deleted account", tone: "danger" },
  "account.password_reset": { text: "Reset password", tone: "attn" },
  "account.export": { text: "Exported data", tone: "neutral" },
  "account.import": { text: "Imported data", tone: "attn" },
  "act_as.start": { text: "Opened account", tone: "danger" },
  "act_as.end": { text: "Closed account", tone: "neutral" },
  "self.password_change": { text: "Changed own password", tone: "neutral" },
  "self.export": { text: "Downloaded own data", tone: "neutral" },
  "cadaster.rename": { text: "Renamed cadaster", tone: "attn" },
  "cadaster.delete": { text: "Deleted cadaster", tone: "danger" },
};

function summary(e: AuditEntry) {
  const d = e.details ?? {};
  const parts: string[] = [];
  const after = d.after as Record<string, unknown> | undefined;
  const before = d.before as Record<string, unknown> | undefined;
  if (after && before) {
    for (const k of Object.keys(after)) parts.push(`${k}: ${String(before[k] ?? "")} → ${String(after[k])}`);
  }
  if (typeof d.method === "string") parts.push(`${d.method} password`);
  if (d.must_change_password === true) parts.push("must change at next login");
  if (typeof d.role === "string" && e.action === "account.create") parts.push(`role ${d.role}`);
  if (d.inserted && typeof d.inserted === "object") {
    const n = Object.values(d.inserted as Record<string, number>).reduce((a, b) => a + b, 0);
    parts.push(`${n} rows added`);
  }
  if (e.action.startsWith("cadaster.") && typeof d.district === "string") {
    if (typeof d.from === "string") parts.push(`${d.district}: ${d.from} → ${String(d.to)}`);
    else parts.push(`${d.district}: ${String(d.name)}`);
    if (typeof d.places === "number") parts.push(`${d.places} places updated`);
  }
  return parts.join(" · ");
}

export default function AuditPage() {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (before?: number) => {
    setBusy(true);
    const r = await api<{ entries: AuditEntry[]; more: boolean }>(
      `/api/admin/audit${before ? `?before=${before}` : ""}`
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError("");
    setEntries((list) => (before && list ? [...list, ...r.data.entries] : r.data.entries));
    setMore(r.data.more);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after an await inside load(), not synchronously
    load();
  }, [load]);

  return (
    <main className={pageClass}>
      <PageHeader title="Audit log" back="/admin" />
      <ErrorText>{error}</ErrorText>
      {entries === null ? (
        !error && <ListSkeleton rows={6} className="h-16" />
      ) : entries.length === 0 ? (
        <EmptyState icon="history" title="No admin actions yet." />
      ) : (
        <ul className="space-y-2">
          {entries.map((e) => {
            const l = LABEL[e.action] ?? { text: e.action, tone: "neutral" as const };
            const s = summary(e);
            return (
              <li key={e.id} className={`${cardClass} space-y-1 p-3`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={l.tone}>{l.text}</Badge>
                  <span className="break-all text-sm font-medium">{e.target_email ?? "—"}</span>
                </div>
                {s && <p className="break-words text-sm">{s}</p>}
                <p className="text-xs text-muted">
                  {new Date(e.created_at).toLocaleString()} · by {e.actor_email ?? "deleted account"}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {more && (
        <Button className="w-full" loading={busy} onClick={() => load(entries?.[entries.length - 1]?.id)}>
          Load older
        </Button>
      )}
    </main>
  );
}
