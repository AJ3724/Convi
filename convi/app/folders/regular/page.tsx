"use client";

import { useMemo, useState } from "react";
import Link from "@/components/AppLink";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, pageClass } from "@/components/ui/styles";

type Folder = { id: string; name: string; color: string; places: { count: number }[] };


export default function RegularFoldersPage() {
  const supabase = useMemo(() => createClient(), []);
  const readOnly = useReadOnly();
  const snrStates = useItemStates("folder");
  const dialogs = useDialogs();
  const toast = useToast();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#0ea5e9");
  const [busy, setBusy] = useState(false);

  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const fq = useCachedQuery<Folder[]>(owner ? "folders:list" : null, async () => {
    const { data, error } = await supabase
      .from("folders")
      .select("id, name, color, places(count)")
      .eq("user_id", owner!)
      .order("position")
      .order("created_at");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Folder[], error: null };
  });
  const folders = fq.data ?? [];
  const load = fq.reload;

  async function addFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase
      .from("folders")
      .insert({ name: name.trim(), color, position: folders.length });
    setBusy(false);
    if (error) return toast.error(error.message);
    setName("");
    load();
  }

  async function removeFolder(f: Folder) {
    const n = f.places?.[0]?.count ?? 0;
    const ok = await dialogs.confirm({
      title: `Delete folder "${f.name}"?`,
      message: n ? `Its ${n} place${n === 1 ? "" : "s"} are deleted too.` : "The folder is empty.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("folders").delete().eq("id", f.id);
    if (error) return toast.error(error.message);
    fq.mutate((l) => l.filter((x) => x.id !== f.id));
    toast.success("Folder deleted.");
  }

  return (
    <main className={pageClass}>
      <PageHeader title="📁 Regular folders" back="/folders" />

      {!readOnly && (
      <form onSubmit={addFolder} className="flex items-end gap-2">
        <TextField
          label="New folder name"
          hideLabel
          className="min-w-0 flex-1"
          placeholder="New folder name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-11 w-12 shrink-0 rounded-lg border border-line bg-transparent p-1"
          aria-label="Folder color"
        />
        <Button type="submit" variant="primary" className="shrink-0" loading={busy} disabled={!name.trim()}>
          + Add
        </Button>
      </form>
      )}

      <ErrorText>{fq.error}</ErrorText>

      {fq.loading && <ListSkeleton rows={4} className="h-16" />}

      {!readOnly && folders.length > 0 && (
        <div className="flex justify-end">
          <SendManyButton
            states={snrStates}
            choices={folders.map((f) => ({ kind: "folder" as const, id: f.id, title: f.name }))}
          />
        </div>
      )}

      <ul className="space-y-3">
        {folders.map((f) => (
          <li
            key={f.id}
            className={`${cardClass} flex items-center gap-2 p-2 pl-4`}
            style={{ borderLeft: `8px solid ${f.color}` }}
          >
            <Link
              href={`/folders/${f.id}`}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 font-semibold"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">📁 {f.name}</span>
                <LinkMarker states={snrStates} id={f.id} />
              </span>
              <span className="shrink-0 text-sm font-normal text-muted" aria-label={`${f.places?.[0]?.count ?? 0} places`}>
                {f.places?.[0]?.count ?? 0}
              </span>
            </Link>
            {!readOnly && (
              <Button variant="danger" onClick={() => removeFolder(f)} aria-label={`Delete folder ${f.name}`}>
                Delete
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!fq.loading && folders.length === 0 && !fq.error && (
        <EmptyState icon="folder" title="No folders yet">{readOnly ? null : "Type a name above and tap + Add to create your first folder."}</EmptyState>
      )}
    </main>
  );
}