"use client";

import { useMemo, useState } from "react";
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
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { ListRow } from "@/components/ui/List";
import { OverflowMenu } from "@/components/ui/Controls";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { pageClass } from "@/components/ui/styles";

type PageRow = { id: string; title: string; updated_at: string };
type Data = { title: string | null; pages: PageRow[] };

export default function BookPage() {
  const { bookId } = useParams<{ bookId: string }>();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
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

  async function addPage() {
    const title = await dialogs.prompt({ title: "New page", label: "Page title", placeholder: "Untitled", confirmLabel: "Create" });
    if (title === null) return;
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
      <PageHeader
        title={q.data?.title ?? "…"}
        back="/notes"
        sub={q.data ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : undefined}
        actions={
          canWrite && (
            <Button variant="primary" icon="plus" onClick={addPage} loading={busy}>
              Page
            </Button>
          )
        }
      />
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

      <ErrorText>{q.error}</ErrorText>

      {q.loading ? (
        <ListSkeleton rows={4} />
      ) : pages.length === 0 ? (
        !q.error && (
          <EmptyState
            icon="file"
            title="No pages yet"
            action={
              canWrite && (
                <Button variant="primary" icon="plus" onClick={addPage}>
                  New page
                </Button>
              )
            }
          />
        )
      ) : (
        <>
          {canWrite && (
            <SendManyButton states={snrStates} choices={pages.map((p) => ({ kind: "page" as const, id: p.id, title: p.title }))} />
          )}
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            {pages.map((p) => (
              <ListRow
                key={p.id}
                icon="file"
                iconTone="neutral"
                title={p.title}
                sub={
                  <>
                    Updated {new Date(p.updated_at).toLocaleDateString()}
                    <LinkMarker states={snrStates} id={p.id} />
                  </>
                }
                href={`/notes/${bookId}/${p.id}`}
                trailing={
                  canWrite && (
                    <OverflowMenu
                      label={`More actions for ${p.title}`}
                      title={p.title}
                      items={[{ label: "Delete page", icon: "trash", danger: true, onClick: () => removePage(p) }]}
                    />
                  )
                }
              />
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
