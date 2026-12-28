"use client";

import { useState } from "react";
import Link from "next/link";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Badge, EmptyState, ErrorText } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { sharedOwners, type Overview, type RequestOut, type SharedOwner } from "@/lib/sharing/client";
import { SECTIONS, SECTION_ICON, SECTION_LABEL, SECTION_PATH, VIEW_PREFIX, type Section } from "@/lib/sharing/kinds";

const STATUS = {
  pending: { tone: "amber", label: "Waiting" },
  approved: { tone: "green", label: "Approved" },
  declined: { tone: "gray", label: "Declined" },
  cancelled: { tone: "gray", label: "Cancelled" },
} as const;

// "Shared with me": one card per person, a big button per section they let me open,
// and "Request access" for the rest.
export default function SharedWithMe({ overview: o, onChanged }: { overview: Overview; onChanged: () => void }) {
  const owners = sharedOwners(o);
  const [asking, setAsking] = useState<SharedOwner | null>(null);
  const pendingOut = o.requests_out.filter((r) => r.status === "pending");
  const decided = o.requests_out.filter((r) => r.status !== "pending");

  if (owners.length === 0) {
    return (
      <EmptyState icon="📭" title="Nobody to look at yet.">
        When someone you&apos;re connected with, or someone in one of your groups, turns on a section for you, their screens
        show up here. Their data is never mixed into your own lists.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      {owners.map((p) => (
        <section key={p.id} className={cx(cardClass, "space-y-3 p-3")} aria-label={p.name}>
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{p.name}</h2>
            <span className="text-xs text-muted">{p.scopes.map((s) => s.label).join(" · ")}</span>
          </div>
          {p.sections.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {SECTIONS.filter((s) => p.sections.includes(s)).map((s) => (
                <Link
                  key={s}
                  href={`${VIEW_PREFIX}/${p.id}${SECTION_PATH[s]}`}
                  className="flex min-h-16 items-center justify-center gap-2 rounded-xl border-2 border-teal-600 px-2 text-center font-medium hover:bg-teal-50 dark:hover:bg-teal-950"
                >
                  <span aria-hidden className="text-2xl">
                    {SECTION_ICON[s]}
                  </span>
                  {SECTION_LABEL[s]}
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">{p.name} doesn&apos;t share anything with you right now.</p>
          )}
          {pendingOut
            .filter((r) => r.owner_id === p.id)
            .map((r) => (
              <OutRow key={r.id} r={r} onChanged={onChanged} />
            ))}
          {p.sections.length < SECTIONS.length && (
            <Button className="w-full" onClick={() => setAsking(p)}>
              🙋 Request access
            </Button>
          )}
        </section>
      ))}

      {decided.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted">Recent answers</h2>
          <ul className="space-y-1 text-sm">
            {decided.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {r.owner_name} · {SECTION_ICON[r.section]} {SECTION_LABEL[r.section]}
                </span>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-muted">
        Everything here is read-only. You only see what each person turns on for you, and it disappears the moment they turn it
        off.
      </p>

      {asking && (
        <RequestSheet
          owner={asking}
          pending={pendingOut.filter((r) => r.owner_id === asking.id)}
          onClose={() => setAsking(null)}
          onDone={() => {
            setAsking(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function OutRow({ r, onChanged }: { r: RequestOut; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    const res = await api(`/api/sharing/requests/${r.id}`, { method: "PATCH", body: { action: "cancel" } });
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    onChanged();
  }
  return (
    <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <span className="min-w-0 flex-1">
        You asked for {SECTION_ICON[r.section]} {SECTION_LABEL[r.section]}
        {r.group_name ? ` (${r.group_name})` : ""}. Waiting for an answer.
      </span>
      <Button variant="ghost" onClick={cancel} loading={busy}>
        Cancel
      </Button>
    </div>
  );
}

function RequestSheet({
  owner,
  pending,
  onClose,
  onDone,
}: {
  owner: SharedOwner;
  pending: RequestOut[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [scopeIdx, setScopeIdx] = useState(0);
  const scope = owner.scopes[scopeIdx];
  const missing = SECTIONS.filter(
    (s) =>
      !scope.sections.includes(s) &&
      !pending.some((r) => r.section === s && (r.group_id ?? null) === (scope.groupId ?? null))
  );
  const [section, setSection] = useState<Section | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    if (!section) return setError("Choose a section.");
    setError("");
    setBusy(true);
    const r = await api("/api/sharing/requests", {
      method: "POST",
      body: { ownerId: owner.id, groupId: scope.groupId, section, note: note.trim() },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success(`Asked ${owner.name}. You'll see it here once they approve.`);
    onDone();
  }

  return (
    <Sheet open onClose={onClose} title={`Ask ${owner.name} for access`} description="They decide. Nothing changes until they approve.">
      {owner.scopes.length > 1 && (
        <SelectField
          label="Through"
          value={scopeIdx}
          onChange={(e) => {
            setScopeIdx(Number(e.target.value));
            setSection("");
          }}
        >
          {owner.scopes.map((s, i) => (
            <option key={i} value={i}>
              {s.groupId ? `Group: ${s.label}` : "Your direct connection"}
            </option>
          ))}
        </SelectField>
      )}
      {missing.length === 0 ? (
        <p className="text-sm text-muted">You can already see, or have asked for, every section here.</p>
      ) : (
        <div role="radiogroup" aria-label="Section" className="grid grid-cols-2 gap-2">
          {missing.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={section === s}
              onClick={() => setSection(s)}
              className={cx(
                "flex min-h-12 items-center gap-2 rounded-xl border-2 px-3 text-left",
                section === s ? "border-teal-600 bg-teal-50 dark:bg-teal-950" : "border-gray-300 dark:border-gray-700"
              )}
            >
              <span aria-hidden>{SECTION_ICON[s]}</span>
              {SECTION_LABEL[s]}
            </button>
          ))}
        </div>
      )}
      <TextField
        label="Note (optional)"
        maxLength={200}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Why you'd like to see it"
      />
      <ErrorText>{error}</ErrorText>
      <Button variant="primary" size="lg" className="w-full" onClick={send} loading={busy} disabled={missing.length === 0}>
        Send request
      </Button>
    </Sheet>
  );
}
