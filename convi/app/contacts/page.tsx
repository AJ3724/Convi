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
import { Button, IconButton } from "@/components/ui/Button";
import { SearchField, TextField } from "@/components/ui/Field";
import { Avatar, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { ListGroup, ListRow } from "@/components/ui/List";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { buttonClass, cx, pageClass } from "@/components/ui/styles";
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

const btn = buttonClass("secondary", "sm");

export default function ContactsPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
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
    setOpenId(null);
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

  const open = contacts.find((c) => c.id === openId) ?? null;
  const favorites = shown.filter((c) => c.is_favorite);
  const others = shown.filter((c) => !c.is_favorite);

  const row = (c: Contact) => (
    <ListRow
      key={c.id}
      id={`contact-${c.id}`}
      className={cx("scroll-mt-24 transition-colors duration-700", highlight === c.id && "bg-primary-tint")}
      icon={<Avatar name={c.name} />}
      title={c.name}
      sub={[c.contact_phones[0]?.number_e164, c.contact_emails[0]?.email].filter(Boolean).join(" · ") || undefined}
      onClick={() => setOpenId(c.id)}
    />
  );

  return (
    <main className={pageClass}>
      <PageHeader
        title="Contacts"
        sub={contacts.length ? `${contacts.length} contact${contacts.length === 1 ? "" : "s"}` : undefined}
        actions={
          !readOnly && (
            <Button variant="primary" icon="plus" onClick={() => setShowForm(true)}>
              Add
            </Button>
          )
        }
      />

      {contacts.length > 0 && (
        <div className="flex items-center gap-2">
          <SearchField className="min-w-0 flex-1" label="Search contacts" placeholder="Search name, phone or email" value={search} onChange={setSearch} />
          {!readOnly && (
            <SendManyButton states={snrStates} choices={contacts.map((c) => ({ kind: "contact" as const, id: c.id, title: c.name }))} />
          )}
        </div>
      )}

      <ErrorText>{cq.error}</ErrorText>

      {!readOnly && (
        <Sheet
          open={showForm}
          onClose={() => setShowForm(false)}
          title="New contact"
          footer={
            <>
              <Button className="flex-1" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit" form="new-contact-form" variant="primary" className="flex-1" loading={saving} loadingText="Saving...">
                Save contact
              </Button>
            </>
          }
        >
          <form id="new-contact-form" onSubmit={addContact} className="space-y-4" noValidate>
            <TextField data-autofocus label="Name" required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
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
          </form>
        </Sheet>
      )}

      {cq.loading && <ListSkeleton rows={5} />}

      {favorites.length > 0 && <ListGroup label="Favorites">{favorites.map(row)}</ListGroup>}
      {others.length > 0 && <ListGroup label={favorites.length ? "All contacts" : undefined}>{others.map(row)}</ListGroup>}

      {!cq.loading && shown.length === 0 && !cq.error && (
        <EmptyState
          icon="contacts"
          title={contacts.length ? "No contact matches your search" : "No contacts yet"}
          action={
            !contacts.length && !readOnly ? (
              <Button variant="primary" icon="plus" onClick={() => setShowForm(true)}>
                Add a contact
              </Button>
            ) : undefined
          }
        />
      )}

      <Sheet
        open={!!open}
        onClose={() => setOpenId(null)}
        title={
          open ? (
            <span className="flex items-center gap-3">
              <Avatar name={open.name} size={44} />
              <span className="min-w-0 break-words">{open.name}</span>
            </span>
          ) : (
            ""
          )
        }
      >
        {open && (
          <>
            {open.contact_phones.map((p) => (
              <div key={p.id} className="space-y-2">
                <p className="flex items-center gap-2 text-[15px] text-ink">
                  <Icon name="phone" size={18} className="text-muted" />
                  {p.number_e164}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <a href={dialUrl(p.number_e164)} className={buttonClass("primary", "sm")}>
                    <Icon name="phone" size={18} />
                    Call
                  </a>
                  <a href={whatsappUrl(p.number_e164)} target="_blank" rel="noopener noreferrer" className={btn}>
                    <Icon name="message" size={18} />
                    WhatsApp
                  </a>
                </div>
              </div>
            ))}

            {open.contact_emails.map((m) => (
              <div key={m.id} className="space-y-2">
                <p className="flex items-center gap-2 break-all text-[15px] text-ink">
                  <Icon name="emails" size={18} className="text-muted" />
                  {m.email}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <a href={gmailUrl(m.email)} target="_blank" rel="noopener noreferrer" className={btn}>
                    Gmail
                  </a>
                  <a href={outlookUrl(m.email)} target="_blank" rel="noopener noreferrer" className={btn}>
                    Outlook
                  </a>
                  <a href={outlookWorkUrl(m.email)} target="_blank" rel="noopener noreferrer" className={btn}>
                    Outlook (work)
                  </a>
                  <a href={mailtoUrl(m.email)} className={btn}>
                    Default app
                  </a>
                </div>
              </div>
            ))}

            {open.notes && <p className="rounded-xl bg-ground px-3.5 py-3 text-sm text-ink-2">{open.notes}</p>}

            {!readOnly && (
              <>
                <SnrItemBar kind="contact" id={open.id} title={open.name} states={snrStates} onItemChanged={load} />
                <div className="flex items-center gap-2 border-t border-divider pt-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toggleFavorite(open)}
                    aria-pressed={open.is_favorite}
                    className={open.is_favorite ? "text-attn" : undefined}
                  >
                    <Icon name="star" size={18} filled={open.is_favorite} />
                    {open.is_favorite ? "Favorite" : "Add to favorites"}
                  </Button>
                  <span className="ml-auto" />
                  <IconButton icon="trash" label={`Delete ${open.name}`} onClick={() => remove(open)} className="text-danger" />
                </div>
              </>
            )}
          </>
        )}
      </Sheet>
    </main>
  );
}
