"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isMissingRelation } from "@/lib/auth/roles";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import { useReadOnly } from "@/lib/viewing";
import { copyText } from "@/lib/places";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass } from "@/components/ui/styles";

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
export default function LinksList() {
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
        <form onSubmit={add} className={`${cardClass} space-y-3 p-3`} noValidate>
          <TextField label="Title" placeholder="e.g. Municipality website" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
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
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!title.trim() || !url.trim()}>
            + Save link
          </Button>
        </form>
      )}

      <ErrorText>{q.error}</ErrorText>

      {list.length > 5 && (
        <TextField label="Search links" hideLabel type="search" placeholder="Search links" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}

      {q.loading ? (
        <ListSkeleton rows={3} className="h-16" />
      ) : list.length === 0 ? (
        !q.error && (
          <EmptyState icon="link" title="No links yet">
            {readOnly ? null : "Add a title and a link above, then tap Save link."}
          </EmptyState>
        )
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted">No links match your search.</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((l) => (
            <li key={l.id} className={`${cardClass} flex flex-wrap items-center gap-2 p-2 pl-3`}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 min-w-0 flex-1 basis-40 flex-col justify-center"
              >
                <span className="block truncate font-semibold">🔗 {l.title}</span>
                <span className="block truncate text-xs text-muted">{hostOf(l.url)}</span>
              </a>
              <div className="flex shrink-0 gap-2">
                <Button onClick={() => copy(l)} aria-label={`Copy the link of ${l.title}`}>
                  📋 Copy
                </Button>
                {!readOnly && (
                  <Button variant="danger" onClick={() => remove(l)} aria-label={`Delete ${l.title}`}>
                    Delete
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
