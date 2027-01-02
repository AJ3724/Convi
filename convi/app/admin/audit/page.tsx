"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { AuditEntry } from "@/lib/auth/roles";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { Chip } from "@/components/ui/Controls";
import { SearchField } from "@/components/ui/Field";
import { pageClass } from "@/components/ui/styles";

// Filters over the loaded entries (Load older fetches more)
type Filter = "all" | "accounts" | "act_as" | "passwords" | "data" | "cadasters";
const FILTERS: { id: Filter; label: string; match: (action: string) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  {
    id: "accounts",
    label: "Accounts",
    match: (a) => ["account.create", "account.edit", "account.promote", "account.demote", "account.disable", "account.enable", "account.delete"].includes(a),
  },
  { id: "act_as", label: "Open as user", match: (a) => a.startsWith("act_as.") },
  { id: "passwords", label: "Passwords", match: (a) => a.includes("password") },
  { id: "data", label: "Data", match: (a) => a.endsWith(".export") || a.endsWith(".import") },
  { id: "cadasters", label: "Cadasters", match: (a) => a.startsWith("cadaster.") },
];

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
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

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

  const shown = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    const t = q.trim().toLowerCase();
    return (entries ?? []).filter(
      (e) =>
        f.match(e.action) &&
        (!t || [e.target_email, e.actor_email, LABEL[e.action]?.text ?? e.action].some((v) => v?.toLowerCase().includes(t)))
    );
  }, [entries, filter, q]);

  return (
    <main className={pageClass}>
      <PageHeader title="Audit log" back="/admin" />
      <ErrorText>{error}</ErrorText>
      {entries !== null && entries.length > 0 && (
        <div className="space-y-3">
          <SearchField label="Search the audit log" placeholder="Search by email or action" value={q} onChange={setQ} />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter">
            {FILTERS.map((f) => (
              <Chip key={f.id} on={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {entries === null ? (
        !error && <ListSkeleton rows={6} />
      ) : entries.length === 0 ? (
        <EmptyState icon="history" title="No admin actions yet" />
      ) : shown.length === 0 ? (
        <p className="px-1 text-sm text-muted">Nothing matches in the loaded entries.{more ? " Load older to search further back." : ""}</p>
      ) : (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {shown.map((e) => {
            const l = LABEL[e.action] ?? { text: e.action, tone: "neutral" as const };
            const s = summary(e);
            return (
              <li key={e.id} className="space-y-1 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={l.tone}>{l.text}</Badge>
                  <span className="min-w-0 break-all text-[15px] font-semibold text-ink">{e.target_email ?? "—"}</span>
                </div>
                {s && <p className="break-words text-sm text-ink-2">{s}</p>}
                <p className="text-[13px] text-muted">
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
