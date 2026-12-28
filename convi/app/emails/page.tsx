"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOwnerId } from "@/lib/me";
import { copyText as copyToClipboard, normalizePhone } from "@/lib/places";
import SnrItemBar, { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useHashTarget } from "@/lib/useHashTarget";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PageHeader from "@/components/PageHeader";
import { useReadOnly } from "@/lib/viewing";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { buttonClass, cardClass, inputClass, pageClass } from "@/components/ui/styles";
import {
  dialUrl,
  whatsappUrl,
  gmailUrl,
  outlookUrl,
  outlookWorkUrl,
  mailtoUrl,
} from "@/lib/contactActions";

type Addr = { id: string; email: string; label: string | null; created_at: string };
type Person = {
  id: string;
  name: string;
  description: string | null;
  phone: string | null;
  email_addresses: Addr[];
};
type Row = { email: string; label: string };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const btn = buttonClass("secondary");
const smallBtn = buttonClass("secondary");
const input = inputClass;

export default function EmailsPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  // add-person form
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [rows, setRows] = useState<Row[]>([{ email: "", label: "" }]);

  // edit form
  const [eName, setEName] = useState("");
  const [eDesc, setEDesc] = useState("");
  const [ePhone, setEPhone] = useState("");

  // add one more email to an existing person
  const [newEmail, setNewEmail] = useState("");
  const [newLabel, setNewLabel] = useState("");

  const readOnly = useReadOnly();
  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const pq = useCachedQuery<Person[]>(owner ? "emails" : null, async () => {
    const { data, error } = await supabase
      .from("email_people")
      .select("id, name, description, phone, email_addresses(id, email, label, created_at)")
      .eq("user_id", owner!);
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Person[], error: null };
  });
  const people = pq.data ?? [];
  const load = pq.reload;
  const snrStates = useItemStates("email_person");
  const highlight = useHashTarget(!pq.loading, people.map((p) => p.id), (id) => setOpenId(id), "person");

  function toggleOpen(id: string) {
    setOpenId(openId === id ? null : id);
    setEditId(null);
    setNewEmail("");
    setNewLabel("");
    setError("");
  }

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((list) => list.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function addPerson(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!name.trim()) return setError("Enter a name.");
    const ph = normalizePhone(phone);
    if (ph.error) return setError(ph.error);
    const cleanPhone = ph.value;

    const filled = rows
      .map((r) => ({ email: r.email.trim(), label: r.label.trim() }))
      .filter((r) => r.email);
    if (filled.length === 0) return setError("Add at least one email address.");
    for (const r of filled) {
      if (!EMAIL_RE.test(r.email)) return setError(`"${r.email}" is not a valid email.`);
    }
    const lower = filled.map((r) => r.email.toLowerCase());
    if (new Set(lower).size !== lower.length) {
      return setError("The same email is listed twice.");
    }

    setSaving(true);
    const { data: p, error: pErr } = await supabase
      .from("email_people")
      .insert({
        name: name.trim(),
        description: description.trim() || null,
        phone: cleanPhone || null,
      })
      .select("id")
      .single();
    if (pErr || !p) {
      setSaving(false);
      return setError(pErr?.message ?? "Could not save.");
    }

    const { error: aErr } = await supabase.from("email_addresses").insert(
      filled.map((r) => ({
        person_id: p.id,
        email: r.email,
        label: r.label || null,
      }))
    );
    setSaving(false);
    if (aErr) {
      await supabase.from("email_people").delete().eq("id", p.id);
      return setError(aErr.message);
    }
    toast.success("Saved.");

    setName(""); setDescription(""); setPhone("");
    setRows([{ email: "", label: "" }]);
    setShowForm(false);
    load();
  }

  async function addEmailTo(p: Person) {
    setError("");
    const email = newEmail.trim();
    if (!EMAIL_RE.test(email)) return setError("That doesn't look like a valid email.");
    if (p.email_addresses.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
      return setError("This person already has that email.");
    }
    const { error } = await supabase.from("email_addresses").insert({
      person_id: p.id,
      email,
      label: newLabel.trim() || null,
    });
    if (error) return setError(error.message);
    setNewEmail("");
    setNewLabel("");
    toast.success("Email added.");
    load();
  }

  async function removeEmail(p: Person, a: Addr) {
    const last = p.email_addresses.length === 1;
    const ok = await dialogs.confirm({
      title: `Remove ${a.email}?`,
      message: last ? `${p.name} will have no emails left.` : undefined,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("email_addresses").delete().eq("id", a.id);
    if (error) return toast.error(error.message);
    load();
  }

  function startEdit(p: Person) {
    setEditId(p.id);
    setEName(p.name);
    setEDesc(p.description ?? "");
    setEPhone(p.phone ?? "");
    setError("");
  }

  async function saveEdit(p: Person) {
    setError("");
    if (!eName.trim()) return setError("Name can't be empty.");
    const ph = normalizePhone(ePhone);
    if (ph.error) return setError(ph.error);
    const cleanPhone = ph.value;
    const { error } = await supabase
      .from("email_people")
      .update({
        name: eName.trim(),
        description: eDesc.trim() || null,
        phone: cleanPhone || null,
      })
      .eq("id", p.id);
    if (error) return setError(error.message);
    setEditId(null);
    toast.success("Saved.");
    load();
  }

  async function removePerson(p: Person) {
    const ok = await dialogs.confirm({
      title: `Delete ${p.name}?`,
      message: "All of their email addresses are deleted too.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("email_people").delete().eq("id", p.id);
    if (error) return toast.error(error.message);
    setOpenId(null);
    pq.mutate((l) => l.filter((x) => x.id !== p.id));
    toast.success("Deleted.");
  }

  async function copyText(key: string, text: string) {
    await copyToClipboard(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  const q = search.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const shown = people
    .filter((p) => {
      if (!q) return true;
      const phoneDigits = (p.phone ?? "").replace(/\D/g, "");
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.phone ?? "").includes(q) ||
        (qDigits.length > 0 && phoneDigits.includes(qDigits)) ||
        p.email_addresses.some(
          (a) =>
            a.email.toLowerCase().includes(q) || (a.label ?? "").toLowerCase().includes(q)
        )
      );
    })
    .sort((a, b) => collator.compare(a.name, b.name));

  return (
    <main className={pageClass}>
      <PageHeader title="Emails" back="/dashboard" />

      <div className="flex gap-2">
        <input
          type="search"
          aria-label="Search people and emails"
          className={`${input} min-w-0 flex-1`}
          placeholder="Search name, description, phone or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!readOnly && (
          <SendManyButton
            states={snrStates}
            choices={[...people].sort((a, b) => collator.compare(a.name, b.name)).map((p) => ({ kind: "email_person" as const, id: p.id, title: p.name }))}
          />
        )}
        {!readOnly && (
          <Button
            variant={showForm ? "secondary" : "primary"}
            className="shrink-0"
            onClick={() => setShowForm(!showForm)}
            aria-expanded={showForm}
          >
            {showForm ? "Cancel" : "+ Add"}
          </Button>
        )}
      </div>

      <ErrorText>{pq.error || error}</ErrorText>

      {showForm && !readOnly && (
        <form
          onSubmit={addPerson}
          className={`${cardClass} space-y-3 p-4`}
          noValidate
        >
          <input
            className={input}
            required
            aria-label="Name"
            placeholder="Name, e.g. Tony"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <textarea
            className={`${input} resize-none`}
            rows={2}
            placeholder="Description (optional)"
            aria-label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <input
            className={input}
            type="tel"
            inputMode="tel"
            placeholder="Phone, e.g. 03 123 456 or +96171123456"
            aria-label="Phone (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          <div className="space-y-2">
            <p className="text-sm font-medium">Email addresses</p>
            {rows.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className={`${input} min-w-0 flex-[2]`}
                  type="email"
                  inputMode="email"
                  placeholder="name@example.com"
                  aria-label={`Email ${i + 1}`}
                  autoCapitalize="none"
                  value={r.email}
                  onChange={(e) => updateRow(i, { email: e.target.value })}
                />
                <input
                  className={`${input} min-w-0 flex-1`}
                  placeholder="Label"
                  aria-label={`Label for email ${i + 1}`}
                  value={r.label}
                  onChange={(e) => updateRow(i, { label: e.target.value })}
                />
                {rows.length > 1 && (
                  <button
                    type="button"
                    className={`${btn} shrink-0 px-3 text-red-600 dark:text-red-400`}
                    onClick={() => setRows((list) => list.filter((_, idx) => idx !== i))}
                    aria-label="Remove this email row"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={btn}
              onClick={() => setRows((list) => [...list, { email: "", label: "" }])}
            >
              + Add another email
            </button>
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" loading={saving} loadingText="Saving...">
            Save
          </Button>
        </form>
      )}

      {pq.loading && <ListSkeleton rows={4} />}

      <ul className="space-y-3">
        {shown.map((p) => {
          const open = openId === p.id;
          const editing = editId === p.id;
          const addrs = [...p.email_addresses].sort((a, b) =>
            a.created_at.localeCompare(b.created_at)
          );

          return (
            <li
              key={p.id}
              id={`person-${p.id}`}
              className={`scroll-mt-4 overflow-hidden rounded-2xl border border-gray-300 transition-shadow dark:border-gray-700 ${
                highlight === p.id ? "ring-2 ring-indigo-500" : ""
              }`}
            >
              {/* Collapsed view */}
              <button
                type="button"
                onClick={() => toggleOpen(p.id)}
                aria-expanded={open}
                className="flex w-full items-start gap-3 p-4 text-left"
              >
                <span className="block min-w-0 flex-1 space-y-1">
                  <span className="block break-words font-semibold">{p.name}</span>
                  {p.description && (
                    <span className="block break-words text-sm">{p.description}</span>
                  )}
                  {p.phone && (
                    <span className="block text-sm text-muted">📞 {p.phone}</span>
                  )}
                  {addrs.slice(0, 2).map((a) => (
                    <span key={a.id} className="block break-all text-sm text-muted">
                      ✉️ {a.email}
                    </span>
                  ))}
                  {addrs.length > 2 && (
                    <span className="block text-xs text-muted">
                      +{addrs.length - 2} more
                    </span>
                  )}
                  <LinkMarker states={snrStates} id={p.id} />
                </span>
                <span
                  className={`shrink-0 text-muted transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                  aria-hidden
                >
                  ▾
                </span>
              </button>

              {/* Expanded view */}
              {open && (
                <div className="space-y-4 border-t border-gray-300 p-4 dark:border-gray-700">
                  {editing ? (
                    <div className="space-y-3">
                      <input
                        className={input}
                        placeholder="Name"
                        aria-label="Name"
                        value={eName}
                        onChange={(e) => setEName(e.target.value)}
                      />
                      <textarea
                        className={`${input} resize-none`}
                        rows={2}
                        placeholder="Description"
                        aria-label="Description"
                        value={eDesc}
                        onChange={(e) => setEDesc(e.target.value)}
                      />
                      <input
                        className={input}
                        type="tel"
                        inputMode="tel"
                        placeholder="Phone, e.g. 03 123 456"
                        aria-label="Phone"
                        value={ePhone}
                        onChange={(e) => setEPhone(e.target.value)}
                      />
                      <div className="flex gap-2">
                        <button
                          className="min-h-11 flex-1 rounded-lg bg-indigo-600 font-medium text-white"
                          onClick={() => saveEdit(p)}
                        >
                          Save
                        </button>
                        <button className={`${btn} flex-1`} onClick={() => setEditId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    p.phone && (
                      <div className="flex flex-wrap gap-2">
                        <a href={dialUrl(p.phone)} className={btn}>📞 Dial</a>
                        <a
                          href={whatsappUrl(p.phone)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={btn}
                        >
                          💬 WhatsApp
                        </a>
                      </div>
                    )
                  )}

                  {/* One block per email address */}
                  <div className="space-y-3">
                    {addrs.map((a) => (
                      <div
                        key={a.id}
                        className="space-y-2 rounded-xl bg-gray-100 p-3 dark:bg-zinc-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="break-all text-sm font-medium">{a.email}</p>
                            {a.label && <p className="text-xs text-muted">{a.label}</p>}
                          </div>
                          {!readOnly && (
                            <button
                              className="-m-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-red-600"
                              onClick={() => removeEmail(p, a)}
                              aria-label={`Remove ${a.email}`}
                            >
                              ✕
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            className={smallBtn}
                            onClick={() => copyText(a.id, a.email)}
                          >
                            {copied === a.id ? "Copied ✓" : "📋 Copy"}
                          </button>
                          <a
                            href={gmailUrl(a.email)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={smallBtn}
                          >
                            Gmail
                          </a>
                          <a
                            href={outlookUrl(a.email)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={smallBtn}
                          >
                            Outlook
                          </a>
                          <a
                            href={outlookWorkUrl(a.email)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={smallBtn}
                          >
                            Outlook (work)
                          </a>
                          <a href={mailtoUrl(a.email)} className={smallBtn}>
                            Mail app
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add another email to this person */}
                  {!readOnly && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Add another email to {p.name}</p>
                    <div className="flex gap-2">
                      <input
                        className={`${input} min-w-0 flex-[2]`}
                        type="email"
                        inputMode="email"
                        placeholder="name@example.com"
                        aria-label={`New email for ${p.name}`}
                        autoCapitalize="none"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                      />
                      <input
                        className={`${input} min-w-0 flex-1`}
                        placeholder="Label"
                        aria-label="Label for the new email"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                      />
                    </div>
                    <button
                      className="min-h-11 w-full rounded-lg bg-indigo-600 font-medium text-white disabled:opacity-50"
                      disabled={!newEmail.trim()}
                      onClick={() => addEmailTo(p)}
                    >
                      + Add email
                    </button>
                  </div>
                  )}

                  {!editing && !readOnly && (
                    <div className="flex gap-2">
                      <button className={btn} onClick={() => startEdit(p)}>
                        ✏️ Edit details
                      </button>
                      <Button variant="danger" className="ml-auto" onClick={() => removePerson(p)}>
                        Delete
                      </Button>
                    </div>
                  )}
                  {!editing && !readOnly && (
                    <SnrItemBar kind="email_person" id={p.id} title={p.name} states={snrStates} onItemChanged={load} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!pq.loading && shown.length === 0 && !pq.error && (
        <EmptyState
          icon="✉️"
          title={people.length === 0 ? "No entries yet" : "Nothing matches your search."}
          action={
            people.length === 0 && !showForm && !readOnly ? (
              <Button variant="primary" onClick={() => setShowForm(true)}>
                + Add a person
              </Button>
            ) : undefined
          }
        />
      )}
    </main>
  );
}