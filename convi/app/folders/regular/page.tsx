"use client";

import { useEffect, useMemo, useState } from "react";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { ListRow } from "@/components/ui/List";
import { OverflowMenu } from "@/components/ui/Controls";
import { ColorIcon } from "@/components/ui/ColorIcon";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { pageClass } from "@/components/ui/styles";
import NameColorSheet from "@/components/NameColorSheet";

type Folder = { id: string; name: string; color: string; places: { count: number }[] };


export default function RegularFoldersPage() {
  const supabase = useMemo(() => createClient(), []);
  const readOnly = useReadOnly();
  const snrStates = useItemStates("folder");
  const dialogs = useDialogs();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");

  // /folders/regular?new=1 (from the Folders home) opens "New folder"
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after mount
    if (!readOnly && new URLSearchParams(window.location.search).get("new") === "1") setAdding(true);
  }, [readOnly]);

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

  async function addFolder(name: string, color: string) {
    const { error } = await supabase.from("folders").insert({ name, color, position: folders.length });
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success("Folder created.");
    load();
    return true;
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

  const q = search.trim().toLowerCase();
  const shown = q ? folders.filter((f) => f.name.toLowerCase().includes(q)) : folders;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Folders"
        back="/folders"
        actions={
          !readOnly && (
            <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
              Add
            </Button>
          )
        }
      />

      {!readOnly && (
        <NameColorSheet
          open={adding}
          onClose={() => setAdding(false)}
          title="New folder"
          label="Folder name"
          placeholder="e.g. Zgharta clients"
          onSubmit={addFolder}
        />
      )}

      {folders.length > 5 && <SearchField label="Search folders" placeholder="Search folders" value={search} onChange={setSearch} />}

      <ErrorText>{fq.error}</ErrorText>

      {fq.loading && <ListSkeleton rows={4} />}

      {!readOnly && folders.length > 0 && (
        <SendManyButton states={snrStates} choices={folders.map((f) => ({ kind: "folder" as const, id: f.id, title: f.name }))} />
      )}

      {shown.length > 0 && (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {shown.map((f) => {
            const n = f.places?.[0]?.count ?? 0;
            return (
              <ListRow
                key={f.id}
                icon={<ColorIcon name="folder" color={f.color} />}
                title={f.name}
                sub={
                  <>
                    {n} place{n === 1 ? "" : "s"}
                    <LinkMarker states={snrStates} id={f.id} />
                  </>
                }
                href={`/folders/${f.id}`}
                trailing={
                  !readOnly && (
                    <OverflowMenu
                      label={`More actions for ${f.name}`}
                      title={f.name}
                      items={[{ label: "Delete folder", icon: "trash", danger: true, onClick: () => removeFolder(f) }]}
                    />
                  )
                }
              />
            );
          })}
        </ul>
      )}
      {!fq.loading && folders.length === 0 && !fq.error && (
        <EmptyState
          icon="folder"
          title="No folders yet"
          action={
            !readOnly && (
              <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
                New folder
              </Button>
            )
          }
        />
      )}
    </main>
  );
}
