"use client";

import { useEffect, useMemo, useState } from "react";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import LinksList from "@/components/notes/LinksList";
import { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { ListRow } from "@/components/ui/List";
import { OverflowMenu, SegmentedControl } from "@/components/ui/Controls";
import { ColorIcon } from "@/components/ui/ColorIcon";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { pageClass } from "@/components/ui/styles";
import NameColorSheet from "@/components/NameColorSheet";

type Book = { id: string; title: string; color: string };
type NotesSection = "books" | "links";

export default function NotesPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [addingLink, setAddingLink] = useState(false);
  const [search, setSearch] = useState("");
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

  async function addBook(t: string, color: string) {
    const { data, error } = await supabase
      .from("books")
      .insert({ title: t, color, position: list.length })
      .select("id, title, color")
      .single();
    if (error || !data) {
      toast.error(error?.message ?? "Could not create the book.");
      return false;
    }
    books.mutate((l) => [...l, data as Book]);
    return true;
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

  const q = search.trim().toLowerCase();
  const shown = q ? list.filter((b) => b.title.toLowerCase().includes(q)) : list;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Notes"
        actions={
          !readOnly && (
            <Button variant="primary" icon="plus" onClick={() => (section === "books" ? setAdding(true) : setAddingLink(true))}>
              {section === "books" ? "Book" : "Link"}
            </Button>
          )
        }
      />

      <SegmentedControl
        label="Notes"
        value={section}
        onChange={choose}
        items={[
          { id: "books", label: "Books" },
          { id: "links", label: "Links" },
        ]}
      />

      {section === "links" && (
        <section role="tabpanel" aria-label="Links">
          <LinksList adding={addingLink} onAdding={setAddingLink} />
        </section>
      )}

      {section === "books" && (
        <section role="tabpanel" aria-label="Books" className="space-y-4">
          {!readOnly && (
            <NameColorSheet open={adding} onClose={() => setAdding(false)} title="New book" label="Book title" placeholder="e.g. Site visits" onSubmit={addBook} />
          )}

          <ErrorText>{books.error}</ErrorText>

          {list.length > 5 && <SearchField label="Search books" placeholder="Search books" value={search} onChange={setSearch} />}

          {books.loading ? (
            <ListSkeleton rows={4} />
          ) : list.length === 0 ? (
            !books.error && (
              <EmptyState
                icon="notes"
                title="No books yet"
                action={
                  !readOnly && (
                    <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
                      New book
                    </Button>
                  )
                }
              />
            )
          ) : (
            <>
              {!readOnly && (
                <SendManyButton states={snrStates} choices={list.map((b) => ({ kind: "book" as const, id: b.id, title: b.title }))} />
              )}
              <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
                {shown.map((b) => (
                  <ListRow
                    key={b.id}
                    icon={<ColorIcon name="notes" color={b.color} />}
                    title={b.title}
                    sub={<LinkMarker states={snrStates} id={b.id} />}
                    href={`/notes/${b.id}`}
                    trailing={
                      !readOnly && (
                        <OverflowMenu
                          label={`More actions for ${b.title}`}
                          title={b.title}
                          items={[{ label: "Delete book", icon: "trash", danger: true, onClick: () => removeBook(b) }]}
                        />
                      )
                    }
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </main>
  );
}
