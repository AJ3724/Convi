"use client";

import { useMemo, useState } from "react";
import Link from "@/components/AppLink";
import { useParams, useRouter } from "next/navigation";
import { useOwnerId } from "@/lib/me";
import { useReadOnly } from "@/lib/viewing";
import CopyButton from "@/components/sharing/CopyButton";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PageHeader from "@/components/PageHeader";
import SnrItemBar, { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, pageClass } from "@/components/ui/styles";

type PageRow = { id: string; title: string; updated_at: string };
type Data = { title: string | null; pages: PageRow[] };

export default function BookPage() {
  const { bookId } = useParams<{ bookId: string }>();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const readOnly = useReadOnly();
  const canWrite = !readOnly;
  // only a book of the shown owner (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const q = useCachedQuery<Data>(owner ? `notes:book:${bookId}` : null, async () => {
    const [b, p] = await Promise.all([
      supabase.from("books").select("title").eq("id", bookId).eq("user_id", owner!).maybeSingle(),
      supabase
        .from("pages")
        .select("id, title, updated_at")
        .eq("book_id", bookId)
        .eq("user_id", owner!)
        .order("position")
        .order("created_at"),
    ]);
    const error = b.error ?? p.error;
    if (error) return { data: null, error: error.message };
    return {
      data: {
        title: b.data?.title ?? null,
        pages: (p.data ?? []) as PageRow[],
      },
      error: null,
    };
  });
  const pages = q.data?.pages ?? [];
  const snrStates = useItemStates("page");
  const bookStates = useItemStates("book");

  async function addPage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase
      .from("pages")
      .insert({
        book_id: bookId,
        title: title.trim() || "Untitled",
        position: pages.length,
      })
      .select("id")
      .single();
    if (error || !data) {
      setBusy(false);
      return toast.error(error?.message ?? "Could not create the page.");
    }
    router.push(`/notes/${bookId}/${data.id}`);
  }

  async function removePage(p: PageRow) {
    const ok = await dialogs.confirm({
      title: `Delete page "${p.title}"?`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("pages").delete().eq("id", p.id);
    if (error) return toast.error(error.message);
    q.mutate((d) => ({ ...d, pages: d.pages.filter((x) => x.id !== p.id) }));
    toast.success("Page deleted.");
  }

  if (q.data && q.data.title === null) {
    return (
      <main className={pageClass}>
        <PageHeader title="Book not found" back="/notes" />
        <EmptyState
          icon="notes"
          title="This book doesn't exist or was deleted."
          action={<ButtonLink href="/notes">Back to Notes</ButtonLink>}
        />
      </main>
    );
  }

  return (
    <main className={pageClass}>
      <PageHeader title={q.data ? `📖 ${q.data.title}` : "…"} back="/notes" />
      {readOnly && q.data?.title && <CopyButton kind="book" refId={bookId} />}
      {canWrite && q.data?.title && (
        <SnrItemBar
          kind="book"
          id={bookId}
          title={q.data.title}
          meta={`${pages.length} page${pages.length === 1 ? "" : "s"}`}
          states={bookStates}
          onItemChanged={q.reload}
        />
      )}

      {canWrite && (
        <form onSubmit={addPage} className="flex items-end gap-2">
          <TextField
            label="New page title"
            hideLabel
            className="min-w-0 flex-1"
            placeholder="New page title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Button type="submit" variant="primary" className="shrink-0" loading={busy}>
            + Add
          </Button>
        </form>
      )}

      <ErrorText>{q.error}</ErrorText>

      {q.loading ? (
        <ListSkeleton rows={4} className="h-16" />
      ) : pages.length === 0 ? (
        !q.error && (
          <EmptyState icon="file" title="No pages yet">
            {canWrite ? "Add a page above to start writing." : null}
          </EmptyState>
        )
      ) : (
        <>
        {canWrite && (
          <div className="flex justify-end">
            <SendManyButton states={snrStates} choices={pages.map((p) => ({ kind: "page" as const, id: p.id, title: p.title }))} />
          </div>
        )}
        <ul className="space-y-3">
          {pages.map((p) => (
            <li key={p.id} className={`${cardClass} flex items-center gap-2 p-3 pl-4`}>
              <Link href={`/notes/${bookId}/${p.id}`} className="min-h-11 min-w-0 flex-1">
                <p className="truncate font-semibold">📄 {p.title}</p>
                <p className="text-xs text-muted">Updated {new Date(p.updated_at).toLocaleString()}</p>
                <LinkMarker states={snrStates} id={p.id} />
              </Link>
              {canWrite && (
                <Button variant="danger" onClick={() => removePage(p)} aria-label={`Delete page ${p.title}`}>
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
        </>
      )}
    </main>
  );
}
