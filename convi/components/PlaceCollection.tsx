"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import PlaceForm from "@/components/PlaceForm";
import PlaceCard from "@/components/PlaceCard";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { pageClass } from "@/components/ui/styles";
import CopyButton from "@/components/sharing/CopyButton";
import { useReadOnly, useScopedRouter } from "@/lib/viewing";
import { useHashTarget } from "@/lib/useHashTarget";
import SnrItemBar, { SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useDraftId, useOwnerId } from "@/lib/me";
import {
  PLACE_COLUMNS,
  byCadaster,
  dbError,
  hasCoords,
  matchesSearch,
  preparePlace,
  sendToMapBuilder,
  type FolderRef,
  type Place,
  type PlaceFormValues,
} from "@/lib/places";

type Props = {
  folderId: string | null; // null = single locations (places without a folder)
  title: string;
  backHref: string;
};

// The list of places in one folder, or of the single locations: search, add, edit, delete, draw map.
// While viewing someone else's screens it is read only (the database refuses writes anyway).
export default function PlaceCollection({ folderId, title, backHref }: Props) {
  const readOnly = useReadOnly();
  const canWrite = !readOnly;
  const router = useScopedRouter();
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const draftId = useDraftId();

  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const snrStates = useItemStates("place");
  // the folder itself (or the single-locations list) as one item: send a copy, links, history
  const folderStates = useItemStates("folder");

  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const pq = useCachedQuery<Place[]>(owner ? `places:folder:${folderId ?? "single"}` : null, async () => {
    const base = supabase.from("places").select(PLACE_COLUMNS).eq("user_id", owner!);
    const { data, error } = await (folderId ? base.eq("folder_id", folderId) : base.is("folder_id", null));
    return error ? { data: null, error: dbError(error.message) } : { data: (data ?? []) as Place[], error: null };
  });
  // folder names for the "move to folder" select
  const fq = useCachedQuery<FolderRef[]>(owner && !readOnly ? "folders:refs" : null, async () => {
    const { data, error } = await supabase
      .from("folders")
      .select("id, name")
      .eq("user_id", owner!)
      .order("position")
      .order("created_at");
    return error ? { data: null, error: error.message } : { data: (data ?? []) as FolderRef[], error: null };
  });
  const places = useMemo(() => pq.data ?? [], [pq.data]);
  const folders = fq.data ?? [];
  const load = pq.reload;

  const highlightId = useHashTarget(
    !pq.loading,
    places.map((p) => p.id),
    (id) => {
      setSearch("");
      setOpenId(id);
    },
  );

  async function addPlace(v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const { error: dbErr } = await supabase.from("places").insert({ folder_id: folderId, ...row });
    if (dbErr) return dbError(dbErr.message);
    setShowForm(false);
    toast.success("Place saved.");
    load();
    return null;
  }

  async function savePlace(p: Place, v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const update = v.folderId === undefined ? row : { ...row, folder_id: v.folderId || null };
    const { error: dbErr } = await supabase.from("places").update(update).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    toast.success("Changes saved.");
    load();
    return null;
  }

  async function removePlace(p: Place) {
    const ok = await dialogs.confirm({
      title: `Delete "${p.name}"?`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("places").delete().eq("id", p.id);
    if (error) return toast.error(dbError(error.message));
    setOpenId(null);
    pq.mutate((l) => l.filter((x) => x.id !== p.id));
    toast.success("Place deleted.");
  }

  const shown = places.filter((p) => matchesSearch(p, search)).sort(byCadaster);
  const mappable = shown.filter(hasCoords).length;
  const missing = shown.length - mappable;

  async function drawMap() {
    setError("");
    if (!draftId) return;
    const r = await sendToMapBuilder(shown, title, {
      ownerId: draftId,
      confirm: (message) =>
        dialogs.confirm({
          title: "Replace your unsaved map?",
          message,
          confirmLabel: "Replace",
        }),
    });
    if (r.status === "ok") router.push("/map");
    else if (r.status === "error") setError(r.error ?? "Could not open the map.");
  }

  return (
    <main className={pageClass}>
      <PageHeader
        title={title || "…"}
        back={backHref}
        sub={!folderId ? "Places without a folder" : places.length ? `${places.length} place${places.length === 1 ? "" : "s"}` : undefined}
        actions={
          canWrite && (
            <Button variant="primary" icon="plus" onClick={() => setShowForm(true)}>
              Add
            </Button>
          )
        }
      />
      {readOnly && places.length > 0 && (
        <CopyButton kind={folderId ? "folder" : "single_locations"} refId={folderId} />
      )}

      {canWrite && title && (
        <SnrItemBar
          kind="folder"
          id={folderId ?? undefined}
          scope={folderId ? undefined : "single"}
          title={title}
          meta={`${places.length} place${places.length === 1 ? "" : "s"}`}
          states={folderStates}
          onItemChanged={load}
        />
      )}

      {places.length > 0 && (
        <SearchField label="Search places" placeholder="Search cadaster, phone or name" value={search} onChange={setSearch} />
      )}

      {places.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon="route" onClick={drawMap} disabled={mappable === 0}>
            Draw map ({mappable})
          </Button>
          {canWrite && (
            <SendManyButton states={snrStates} choices={places.map((p) => ({ kind: "place" as const, id: p.id, title: p.name }))} />
          )}
          {missing > 0 && (
            <span className="text-[13px] text-muted">
              {missing} without coordinates {missing > 1 ? "are" : "is"} skipped
            </span>
          )}
        </div>
      )}

      <ErrorText>{pq.error || error}</ErrorText>

      <Sheet open={showForm} onClose={() => setShowForm(false)} title="New place" description={title ? `In ${title}` : undefined}>
        <PlaceForm inSheet submitLabel="Save place" onSubmit={addPlace} onCancel={() => setShowForm(false)} />
      </Sheet>

      {pq.loading && <ListSkeleton rows={4} />}

      {shown.length > 0 && (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {shown.map((p) => (
            <PlaceCard
              key={p.id}
              place={p}
              open={openId === p.id}
              onToggle={() => setOpenId(openId === p.id ? null : p.id)}
              onSave={canWrite ? (v) => savePlace(p, v) : undefined}
              onDelete={canWrite ? () => removePlace(p) : undefined}
              highlight={highlightId === p.id}
              folders={readOnly ? undefined : folders}
              snr={canWrite ? snrStates : undefined}
              onItemChanged={pq.reload}
            />
          ))}
        </ul>
      )}
      {!pq.loading && shown.length === 0 && !pq.error && (
        <EmptyState
          icon={folderId ? "folder" : "pin"}
          title={places.length === 0 ? "No places yet" : "No places match your search"}
          action={
            places.length === 0 && canWrite ? (
              <Button variant="primary" icon="plus" onClick={() => setShowForm(true)}>
                Add a place
              </Button>
            ) : undefined
          }
        />
      )}
    </main>
  );
}
