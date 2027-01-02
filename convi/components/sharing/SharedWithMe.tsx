"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Avatar, Badge, EmptyState, ErrorText } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { ListGroup, ListRow } from "@/components/ui/List";
import { SECTION_ICON_NAME } from "@/components/ui/sectionIcons";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { sharedOwners, type Overview, type RequestOut, type SharedOwner } from "@/lib/sharing/client";
import { SECTIONS, SECTION_LABEL, SECTION_PATH, VIEW_PREFIX, type Section } from "@/lib/sharing/kinds";

const STATUS = {
  pending: { tone: "attn", label: "Waiting" },
  approved: { tone: "primary", label: "Approved" },
  declined: { tone: "neutral", label: "Declined" },
  cancelled: { tone: "neutral", label: "Cancelled" },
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
      <EmptyState icon="inbox" title="Nobody to look at yet">
        When someone turns on a section for you, their screens show up here.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      {owners.map((p) => (
        <section key={p.id} className="space-y-2" aria-label={p.name}>
          <div className="flex items-center gap-3 px-1">
            <Avatar name={p.name} size={32} />
            <h2 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-ink">{p.name}</h2>
            <span className="truncate text-[13px] text-muted">{p.scopes.map((s) => s.label).join(" · ")}</span>
          </div>
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            {SECTIONS.filter((s) => p.sections.includes(s)).map((s) => (
              <ListRow
                key={s}
                icon={SECTION_ICON_NAME[s]}
                title={SECTION_LABEL[s]}
                sub="Read-only"
                href={`${VIEW_PREFIX}/${p.id}${SECTION_PATH[s]}`}
              />
            ))}
            {p.sections.length === 0 && <ListRow icon="lock" iconTone="neutral" title="Nothing shared right now" />}
            {pendingOut
              .filter((r) => r.owner_id === p.id)
              .map((r) => (
                <OutRow key={r.id} r={r} onChanged={onChanged} />
              ))}
            {p.sections.length < SECTIONS.length && (
              <ListRow icon="plus" iconTone="neutral" title="Request access" onClick={() => setAsking(p)} chevron={false} />
            )}
          </ul>
        </section>
      ))}

      {decided.length > 0 && (
        <ListGroup label="Recent answers">
          {decided.map((r) => (
            <ListRow
              key={r.id}
              icon={SECTION_ICON_NAME[r.section]}
              iconTone="neutral"
              title={r.owner_name}
              sub={SECTION_LABEL[r.section]}
              value={<Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>}
            />
          ))}
        </ListGroup>
      )}

      <p className="px-1 text-[13px] text-muted">Read-only. It disappears the moment they turn it off.</p>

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
    <li className="flex items-center gap-3 bg-attn-tint px-4 py-2 text-sm text-attn-strong">
      <Icon name="clock" size={18} />
      <span className="min-w-0 flex-1">
        Asked for {SECTION_LABEL[r.section]}
        {r.group_name ? ` (${r.group_name})` : ""} · waiting
      </span>
      <Button size="sm" variant="ghost" onClick={cancel} loading={busy}>
        Cancel
      </Button>
    </li>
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
                "flex min-h-12 items-center gap-2 rounded-xl border px-3 text-left text-[15px] font-medium",
                section === s ? "border-primary bg-primary-tint text-primary-ink" : "border-field bg-surface text-ink"
              )}
            >
              <Icon name={SECTION_ICON_NAME[s]} size={18} />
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
