"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/AppLink";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import LinksList from "@/components/notes/LinksList";
import { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx, pageClass } from "@/components/ui/styles";

type Book = { id: string; title: string; color: string };
type NotesSection = "books" | "links";

export default function NotesPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [color, setColor] = useState("#6366f1");
  const [busy, setBusy] = useState(false);
  const readOnly = useReadOnly();
  const snrStates = useItemStates("book");
  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const [section, setSection] = useState<NotesSection>("books");

  // ?section=links opens Links (kept in the address, so Back returns to the same section)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("section") === "links") setSection("links");
  }, []);
  function choose(s: NotesSection) {
    setSection(s);
    const u = new URL(window.location.href);
    if (s === "links") u.searchParams.set("section", "links");
    else u.searchParams.delete("section");
    window.history.replaceState(window.history.state, "", u);
  }

  const books = useCachedQuery<Book[]>(owner ? "notes:books" : null, async () => {
    const { data, error } = await supabase
      .from("books")
      .select("id, title, color")
      .eq("user_id", owner!)
      .order("position")
      .order("created_at");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Book[], error: null };
  });
  const list = books.data ?? [];

  async function addBook(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("books")
      .insert({ title: t, color, position: list.length })
      .select("id, title, color")
      .single();
    setBusy(false);
    if (error || !data) return toast.error(error?.message ?? "Could not create the book.");
    books.mutate((l) => [...l, data as Book]);
    setTitle("");
  }

  async function removeBook(b: Book) {
    const ok = await dialogs.confirm({
      title: `Delete "${b.title}"?`,
      message: "All of its pages and reminders are deleted too.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("books").delete().eq("id", b.id);
    if (error) return toast.error(error.message);
    books.mutate((l) => l.filter((x) => x.id !== b.id));
    toast.success("Book deleted.");
  }

  return (
    <main className={pageClass}>
      <PageHeader title="Notes" back="/dashboard" />

      <div role="tablist" aria-label="Notes" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-zinc-800">
        {(
          [
            ["books", "📖 Books"],
            ["links", "🔗 Links"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            id={`notes-tab-${id}`}
            aria-selected={section === id}
            aria-controls={`notes-panel-${id}`}
            onClick={() => choose(id)}
            className={cx("min-h-11 rounded-lg px-2 font-medium", section === id ? "bg-white shadow dark:bg-zinc-950" : "text-muted")}
          >
            {label}
          </button>
        ))}
      </div>

      {section === "links" && (
        <section id="notes-panel-links" role="tabpanel" aria-labelledby="notes-tab-links">
          <LinksList />
        </section>
      )}

      {section === "books" && (
      <section id="notes-panel-books" role="tabpanel" aria-labelledby="notes-tab-books" className="space-y-4">
      {!readOnly && (
      <form onSubmit={addBook} className="flex items-end gap-2">
        <TextField
          label="New book title"
          hideLabel
          className="min-w-0 flex-1"
          placeholder="New book title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-11 w-12 shrink-0 rounded-lg border border-gray-300 bg-transparent p-1 dark:border-gray-600"
          aria-label="Book color"
        />
        <Button type="submit" variant="primary" className="shrink-0" loading={busy} disabled={!title.trim()}>
          + Add
        </Button>
      </form>
      )}

      <ErrorText>{books.error}</ErrorText>

      {books.loading ? (
        <ListSkeleton rows={4} className="h-16" />
      ) : list.length === 0 ? (
        !books.error && (
          <EmptyState icon="📖" title="No books yet">
            {readOnly ? null : "Type a title above and tap + Add to create your first book."}
          </EmptyState>
        )
      ) : (
        <>
        {!readOnly && (
          <div className="flex justify-end">
            <SendManyButton states={snrStates} choices={list.map((b) => ({ kind: "book" as const, id: b.id, title: b.title }))} />
          </div>
        )}
        <ul className="space-y-3">
          {list.map((b) => (
            <li
              key={b.id}
              className={`${cardClass} flex items-center gap-2 p-2 pl-4`}
              style={{ borderLeft: `8px solid ${b.color}` }}
            >
              <Link href={`/notes/${b.id}`} className="flex min-h-11 min-w-0 flex-1 items-center font-semibold">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">📖 {b.title}</span>
                  <LinkMarker states={snrStates} id={b.id} />
                </span>
              </Link>
              {!readOnly && (
                <Button variant="danger" onClick={() => removeBook(b)} aria-label={`Delete ${b.title}`}>
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
        </>
      )}
      </section>
      )}
    </main>
  );
}
