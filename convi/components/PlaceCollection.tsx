"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import PlaceForm from "@/components/PlaceForm";
import PlaceCard from "@/components/PlaceCard";
import { useHashTarget } from "@/lib/useHashTarget";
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

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-3 text-sm";
const input =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";

type Props = {
  folderId: string | null; // null = single locations (places without a folder)
  title: string;
  icon: string;
  backHref: string;
};

// The list of places in one folder, or of the single locations: search, add, edit, delete, draw map.
export default function PlaceCollection({ folderId, title, icon, backHref }: Props) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [places, setPlaces] = useState<Place[]>([]);
  const [folders, setFolders] = useState<FolderRef[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const base = supabase.from("places").select(PLACE_COLUMNS);
    const [{ data, error }, fl] = await Promise.all([
      folderId ? base.eq("folder_id", folderId) : base.is("folder_id", null),
      supabase.from("folders").select("id, name").order("position").order("created_at"),
    ]);
    if (error) setError(dbError(error.message));
    else setPlaces((data as Place[]) ?? []);
    if (!fl.error) setFolders((fl.data as FolderRef[]) ?? []);
    setLoaded(true);
  }, [supabase, folderId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after an await inside load(), not synchronously
    load();
  }, [load]);

  const highlightId = useHashTarget(
    loaded,
    places.map((p) => p.id),
    (id) => {
      setSearch("");
      setOpenId(id);
    }
  );

  async function addPlace(v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const { error: dbErr } = await supabase.from("places").insert({ folder_id: folderId, ...row });
    if (dbErr) return dbError(dbErr.message);
    setShowForm(false);
    load();
    return null;
  }

  async function savePlace(p: Place, v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const update = v.folderId === undefined ? row : { ...row, folder_id: v.folderId || null };
    const { error: dbErr } = await supabase.from("places").update(update).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    load();
    return null;
  }

  async function removePlace(p: Place) {
    if (!confirm(`Delete "${p.name}"?`)) return;
    const { error } = await supabase.from("places").delete().eq("id", p.id);
    if (error) return setError(dbError(error.message));
    setOpenId(null);
    load();
  }

  const shown = places.filter((p) => matchesSearch(p, search)).sort(byCadaster);
  const mappable = shown.filter(hasCoords).length;
  const missing = shown.length - mappable;
  const what = folderId ? "this folder" : "all single locations";

  function drawMap() {
    setError("");
    const r = sendToMapBuilder(shown, title);
    if (r.status === "ok") router.push("/map");
    else if (r.status === "error") setError(r.error ?? "Could not open the map.");
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-2xl font-bold sm:text-3xl">
          {icon} {title}
        </h1>
        <Link href={backHref} className={btn}>Back</Link>
      </div>

      {!folderId && (
        <p className="text-sm text-gray-500">
          Places saved without a folder. They still show up in their district and in the Map
          builder.
        </p>
      )}

      <div className="flex gap-2">
        <input
          className={`${input} min-w-0 flex-1`}
          placeholder="Search cadaster, phone or name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className={`${btn} shrink-0`} onClick={() => setShowForm(!showForm)}>
          {showForm ? "Cancel" : "+ Add"}
        </button>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}

      {showForm && (
        <div className="rounded-2xl border border-gray-300 p-4 dark:border-gray-700">
          <PlaceForm
            submitLabel="Save place"
            onSubmit={addPlace}
            onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {places.length > 0 && (
        <div className="space-y-1">
          <button
            className={`${btn} w-full disabled:opacity-50`}
            onClick={drawMap}
            disabled={mappable === 0}
          >
            🗺 Draw map of {search.trim() ? "these" : what} ({mappable})
          </button>
          {missing > 0 && (
            <p className="text-xs text-gray-500">
              {missing} place{missing > 1 ? "s have" : " has"} no coordinates and will be skipped.
            </p>
          )}
        </div>
      )}

      <ul className="space-y-3">
        {shown.map((p) => (
          <PlaceCard
            key={p.id}
            place={p}
            open={openId === p.id}
            onToggle={() => setOpenId(openId === p.id ? null : p.id)}
            onSave={(v) => savePlace(p, v)}
            onDelete={() => removePlace(p)}
            highlight={highlightId === p.id}
            folders={folders}
          />
        ))}
        {loaded && shown.length === 0 && (
          <p className="text-gray-500">
            {places.length === 0 ? "No places yet." : "No places match your search."}
          </p>
        )}
      </ul>
    </main>
  );
}
