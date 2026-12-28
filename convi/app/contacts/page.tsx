"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOwnerId } from "@/lib/me";
import { normalizePhone } from "@/lib/places";
import SnrItemBar, { SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useHashTarget } from "@/lib/useHashTarget";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PageHeader from "@/components/PageHeader";
import { useReadOnly } from "@/lib/viewing";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { Sheet } from "@/components/ui/Sheet";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { buttonClass, cardClass, pageClass } from "@/components/ui/styles";
import {
  dialUrl, whatsappUrl, gmailUrl, outlookUrl, outlookWorkUrl, mailtoUrl,
} from "@/lib/contactActions";

type Phone = { id: string; label: string; number_e164: string };
type Email = { id: string; label: string; email: string };
type Contact = {
  id: string;
  name: string;
  notes: string | null;
  is_favorite: boolean;
  contact_phones: Phone[];
  contact_emails: Email[];
};

type Modal =
  | { kind: "call"; contact: Contact }
  | { kind: "email"; contact: Contact }
  | null;

const btn = buttonClass("secondary");
const sheetBtn = "flex min-h-12 items-center justify-center rounded-lg px-2 text-center text-white";

export default function ContactsPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");

  // form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const readOnly = useReadOnly();
  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const cq = useCachedQuery<Contact[]>(owner ? "contacts" : null, async () => {
    const { data, error } = await supabase
      .from("contacts")
      .select("*, contact_phones(*), contact_emails(*)")
      .eq("user_id", owner!)
      .order("name");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Contact[], error: null };
  });
  const contacts = cq.data ?? [];
  const load = cq.reload;
  const snrStates = useItemStates("contact");
  const highlight = useHashTarget(!cq.loading, contacts.map((c) => c.id), () => {}, "contact");

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!name.trim()) return setError("Enter a name.");
    // same rules as places: 03 123 456 becomes +9613123456
    const ph = normalizePhone(phone);
    if (ph.error) return setError(ph.error);
    const cleanPhone = ph.value;
    const mail = email.trim();
    if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return setError("That email doesn't look valid.");

    setSaving(true);
    const { data: c, error: cErr } = await supabase
      .from("contacts")
      .insert({ name: name.trim(), notes: notes.trim() || null })
      .select("id")
      .single();
    if (cErr || !c) {
      setSaving(false);
      return setError(cErr?.message ?? "Could not save contact");
    }

    // if a phone or email fails, remove the half-saved contact
    const fail = async (msg: string) => {
      await supabase.from("contacts").delete().eq("id", c.id);
      setSaving(false);
      setError(msg);
    };
    if (cleanPhone) {
      const { error: pErr } = await supabase
        .from("contact_phones")
        .insert({ contact_id: c.id, number_e164: cleanPhone });
      if (pErr) return fail(pErr.message);
    }
    if (mail) {
      const { error: eErr } = await supabase
        .from("contact_emails")
        .insert({ contact_id: c.id, email: mail });
      if (eErr) return fail(eErr.message);
    }
    setSaving(false);
    toast.success("Contact saved.");

    setName(""); setPhone(""); setEmail(""); setNotes("");
    setShowForm(false);
    load();
  }

  async function toggleFavorite(c: Contact) {
    const flip = (v: boolean) =>
      cq.mutate((l) => l.map((x) => (x.id === c.id ? { ...x, is_favorite: v } : x)));
    flip(!c.is_favorite); // instant, undone if the save fails
    const { error } = await supabase.from("contacts").update({ is_favorite: !c.is_favorite }).eq("id", c.id);
    if (error) {
      flip(c.is_favorite);
      toast.error(error.message);
    }
  }

  async function remove(c: Contact) {
    const ok = await dialogs.confirm({ title: `Delete ${c.name}?`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const { error } = await supabase.from("contacts").delete().eq("id", c.id);
    if (error) return toast.error(error.message);
    cq.mutate((l) => l.filter((x) => x.id !== c.id));
    toast.success("Contact deleted.");
  }

  const q = search.toLowerCase();
  const shown = contacts
    .filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.contact_phones.some((p) => p.number_e164.includes(q)) ||
        c.contact_emails.some((m) => m.email.toLowerCase().includes(q))
    )
    .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite));

  return (
    <main className={pageClass}>
      <PageHeader title="Contacts" back="/dashboard" />

      <div className="flex gap-2">
        <TextField
          label="Search contacts"
          hideLabel
          type="search"
          className="min-w-0 flex-1"
          placeholder="Search name, phone or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!readOnly && (
          <SendManyButton states={snrStates} choices={contacts.map((c) => ({ kind: "contact" as const, id: c.id, title: c.name }))} />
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

      <ErrorText>{cq.error}</ErrorText>

      {showForm && !readOnly && (
        <form
          onSubmit={addContact}
          className={`${cardClass} space-y-3 p-4`}
          noValidate
        >
          <TextField label="Name" required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            label="Phone"
            type="tel"
            inputMode="tel"
            placeholder="03 123 456 or +96171123456"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <TextField label="Notes" placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <ErrorText>{error}</ErrorText>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={saving} loadingText="Saving...">
            Save contact
          </Button>
        </form>
      )}

      {cq.loading && <ListSkeleton rows={4} className="h-28" />}

      <ul className="space-y-3">
        {shown.map((c) => (
          <li
            key={c.id}
            id={`contact-${c.id}`}
            className={`${cardClass} scroll-mt-4 space-y-3 p-4 ${highlight === c.id ? "ring-2 ring-indigo-500" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-semibold">{c.name}</p>
                {c.contact_phones.map((p) => (
                  <p key={p.id} className="text-sm text-muted">{p.number_e164}</p>
                ))}
                {c.contact_emails.map((m) => (
                  <p key={m.id} className="break-all text-sm text-muted">{m.email}</p>
                ))}
                {c.notes && <p className="text-sm italic text-muted">{c.notes}</p>}
              </div>
              <button
                onClick={() => !readOnly && toggleFavorite(c)}
                disabled={readOnly}
                aria-label={`Favorite ${c.name}`}
                aria-pressed={c.is_favorite}
                className="-m-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-2xl leading-none text-amber-500"
              >
                {c.is_favorite ? "★" : "☆"}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {c.contact_phones.length > 0 && (
                <button className={btn} onClick={() => setModal({ kind: "call", contact: c })}>
                  📞 Call
                </button>
              )}
              {c.contact_emails.length > 0 && (
                <button className={btn} onClick={() => setModal({ kind: "email", contact: c })}>
                  ✉️ Email
                </button>
              )}
              {!readOnly && (
                <Button variant="danger" className="ml-auto" onClick={() => remove(c)} aria-label={`Delete ${c.name}`}>
                  Delete
                </Button>
              )}
            </div>
            {!readOnly && <SnrItemBar kind="contact" id={c.id} title={c.name} states={snrStates} onItemChanged={load} />}
          </li>
        ))}
      </ul>
      {!cq.loading && shown.length === 0 && !cq.error && (
        <EmptyState
          icon="👤"
          title={contacts.length ? "No contact matches your search." : "No contacts yet"}
          action={!contacts.length && !showForm && !readOnly ? <Button variant="primary" onClick={() => setShowForm(true)}>+ Add a contact</Button> : undefined}
        />
      )}

      <Sheet
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal ? `${modal.kind === "call" ? "Call" : "Email"} ${modal.contact.name}` : ""}
      >
        {modal && (
          <>
            {modal.kind === "call" &&
              modal.contact.contact_phones.map((p) => (
                <div key={p.id} className="space-y-2">
                  <p className="text-sm text-muted">{p.number_e164}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <a href={dialUrl(p.number_e164)} className={`${sheetBtn} bg-indigo-600`}>
                      Dial
                    </a>
                    <a
                      href={whatsappUrl(p.number_e164)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${sheetBtn} bg-green-600`}
                    >
                      WhatsApp
                    </a>
                  </div>
                </div>
              ))}

            {modal.kind === "email" &&
              modal.contact.contact_emails.map((m) => (
                <div key={m.id} className="space-y-2">
                  <p className="break-all text-sm text-muted">{m.email}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <a href={gmailUrl(m.email)} target="_blank" rel="noopener noreferrer" className={`${sheetBtn} bg-red-600`}>
                      Gmail
                    </a>
                    <a href={outlookUrl(m.email)} target="_blank" rel="noopener noreferrer" className={`${sheetBtn} bg-blue-600`}>
                      Outlook
                    </a>
                    <a href={outlookWorkUrl(m.email)} target="_blank" rel="noopener noreferrer" className={`${sheetBtn} bg-blue-800`}>
                      Outlook (work)
                    </a>
                    <a href={mailtoUrl(m.email)} className={`${sheetBtn} bg-gray-600`}>
                      Default app
                    </a>
                  </div>
                </div>
              ))}

          </>
        )}
      </Sheet>
    </main>
  );
}