"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isMissingRelation } from "@/lib/auth/roles";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import { useReadOnly } from "@/lib/viewing";
import { copyText } from "@/lib/places";
import { Button, IconButton } from "@/components/ui/Button";
import { SearchField, TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { ListRow } from "@/components/ui/List";
import { OverflowMenu } from "@/components/ui/Controls";
import { Sheet } from "@/components/ui/Sheet";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";

type SavedLink = { id: string; title: string; url: string; created_at: string };

const MIGRATION_MSG = "Run supabase/migrations/20270105090000_saved_links.sql in Supabase first.";

// "https://" is added when it's missing; anything that isn't a web address is refused
export function normalizeUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.href.length <= 2000 ? u.href : null;
  } catch {
    return null;
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// Notes → Links: save a web link with a title, open it, copy it, delete it.
// While viewing someone else's Notes it is read-only (open and copy only).
// adding / onAdding: the "New link" sheet, opened from the Notes header
export default function LinksList({ adding, onAdding }: { adding: boolean; onAdding: (open: boolean) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const readOnly = useReadOnly();
  const owner = useOwnerId();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  const q = useCachedQuery<SavedLink[]>(owner ? "notes:links" : null, async () => {
    const { data, error } = await supabase
      .from("saved_links")
      .select("id, title, url, created_at")
      .eq("user_id", owner!)
      .order("created_at", { ascending: false });
    if (error) return { data: null, error: isMissingRelation(error) ? MIGRATION_MSG : error.message };
    return { data: (data ?? []) as SavedLink[], error: null };
  });
  const list = q.data ?? [];
  const term = search.trim().toLowerCase();
  const shown = term ? list.filter((l) => l.title.toLowerCase().includes(term) || l.url.toLowerCase().includes(term)) : list;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const t = title.trim();
    const u = normalizeUrl(url);
    if (!t) return setFormError("Give the link a title.");
    if (t.length > 200) return setFormError("Keep the title under 200 characters.");
    if (!u) return setFormError("That isn't a web address. Use something like https://example.com");
    setBusy(true);
    const { data, error } = await supabase
      .from("saved_links")
      .insert({ title: t, url: u })
      .select("id, title, url, created_at")
      .single();
    setBusy(false);
    if (error || !data) return setFormError(error && isMissingRelation(error) ? MIGRATION_MSG : error?.message ?? "Could not save the link.");
    q.mutate((l) => [data as SavedLink, ...l]);
    setTitle("");
    setUrl("");
    onAdding(false);
    toast.success("Link saved.");
  }

  async function copy(l: SavedLink) {
    if (await copyText(l.url)) toast.success("Link copied.");
    else toast.error(`Could not copy. The link is: ${l.url}`);
  }

  async function remove(l: SavedLink) {
    const ok = await dialogs.confirm({ title: `Delete “${l.title}”?`, message: l.url, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const { error } = await supabase.from("saved_links").delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    q.mutate((x) => x.filter((y) => y.id !== l.id));
    toast.success("Link deleted.");
  }

  return (
    <div className="space-y-4">
      {!readOnly && (
        <Sheet
          open={adding}
          onClose={() => onAdding(false)}
          title="New link"
          footer={
            <>
              <Button className="flex-1" onClick={() => onAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" form="new-link-form" variant="primary" className="flex-1" loading={busy} disabled={!title.trim() || !url.trim()}>
                Save link
              </Button>
            </>
          }
        >
          <form id="new-link-form" onSubmit={add} className="space-y-4" noValidate>
            <TextField data-autofocus label="Title" placeholder="e.g. Municipality website" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            <TextField
              label="Link"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://…"
              maxLength={2000}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <ErrorText>{formError}</ErrorText>
          </form>
        </Sheet>
      )}

      <ErrorText>{q.error}</ErrorText>

      {list.length > 5 && <SearchField label="Search links" placeholder="Search links" value={search} onChange={setSearch} />}

      {q.loading ? (
        <ListSkeleton rows={3} />
      ) : list.length === 0 ? (
        !q.error && (
          <EmptyState
            icon="link"
            title="No links yet"
            action={
              !readOnly && (
                <Button variant="primary" icon="plus" onClick={() => onAdding(true)}>
                  New link
                </Button>
              )
            }
          />
        )
      ) : shown.length === 0 ? (
        <p className="px-1 text-sm text-muted">No links match your search.</p>
      ) : (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {shown.map((l) => (
            <ListRow
              key={l.id}
              icon="link"
              iconTone="neutral"
              title={l.title}
              sub={hostOf(l.url)}
              href={l.url}
              external
              chevron={false}
              trailing={
                <>
                  <IconButton icon="copy" label={`Copy the link of ${l.title}`} onClick={() => copy(l)} />
                  {!readOnly && (
                    <OverflowMenu
                      label={`More actions for ${l.title}`}
                      title={l.title}
                      items={[{ label: "Delete link", icon: "trash", danger: true, onClick: () => remove(l) }]}
                    />
                  )}
                </>
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}
