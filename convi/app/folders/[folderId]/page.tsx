"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { dialUrl, whatsappUrl } from "@/lib/contactActions";
import PlaceForm from "@/components/PlaceForm";
import {
  PLACE_COLUMNS,
  byCadaster,
  coordText,
  dbError,
  hasCoords,
  mapsLink,
  matchesSearch,
  preparePlace,
  sendToMapBuilder,
  type Place,
  type PlaceFormValues,
} from "@/lib/places";

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-3 text-sm";
const input =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";

const initialFor = (p: Place): Partial<PlaceFormValues> => ({
  link: p.map_url ?? "",
  district: p.district ?? "",
  cadaster: p.cadaster ?? "",
  name: p.name,
  comment: p.description ?? "",
  phone: p.phone ?? "",
  lat: p.latitude !== null ? String(p.latitude) : "",
  lng: p.longitude !== null ? String(p.longitude) : "",
});

export default function FolderPage() {
  const { folderId } = useParams<{ folderId: string }>();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [folderName, setFolderName] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: f }, { data, error }] = await Promise.all([
      supabase.from("folders").select("name").eq("id", folderId).single(),
      supabase.from("places").select(PLACE_COLUMNS).eq("folder_id", folderId),
    ]);
    setFolderName(f?.name ?? "");
    if (error) setError(dbError(error.message));
    else setPlaces((data as Place[]) ?? []);
  }, [supabase, folderId]);

  useEffect(() => {
    load();
  }, [load]);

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
    const { error: dbErr } = await supabase.from("places").update(row).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    setEditId(null);
    load();
    return null;
  }

  async function removePlace(p: Place) {
    if (!confirm(`Delete "${p.name}"?`)) return;
    await supabase.from("places").delete().eq("id", p.id);
    setOpenId(null);
    load();
  }

  async function copyCoords(p: Place) {
    if (!hasCoords(p)) return;
    const text = coordText(p);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy the coordinates:", text);
    }
    setCopied(p.id);
    setTimeout(() => setCopied(null), 1500);
  }

  function toggle(id: string) {
    setOpenId(openId === id ? null : id);
    setEditId(null);
  }

  const shown = places.filter((p) => matchesSearch(p, search)).sort(byCadaster);
  const mappable = shown.filter(hasCoords).length;
  const missing = shown.length - mappable;

  function drawMap() {
    setError("");
    const r = sendToMapBuilder(shown, folderName);
    if (r.status === "ok") router.push("/map");
    else if (r.status === "error") setError(r.error ?? "Could not open the map.");
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-2xl font-bold sm:text-3xl">📁 {folderName}</h1>
        <Link href="/folders/regular" className={btn}>Back</Link>
      </div>

      <div className="flex gap-2">
        <input
          className={`${input} min-w-0 flex-1`}
          placeholder="Search cadaster, phone or name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className={`${btn} shrink-0`}
          onClick={() => {
            setShowForm(!showForm);
            setEditId(null);
          }}
        >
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
            🗺 Draw map of {search.trim() ? "these" : "this folder"} ({mappable})
          </button>
          {missing > 0 && (
            <p className="text-xs text-gray-500">
              {missing} place{missing > 1 ? "s have" : " has"} no coordinates and will be skipped.
            </p>
          )}
        </div>
      )}

      <ul className="space-y-3">
        {shown.map((p) => {
          const open = openId === p.id;
          const editing = editId === p.id;
          const mapUrl = mapsLink(p);

          return (
            <li
              key={p.id}
              className="overflow-hidden rounded-2xl border border-gray-300 dark:border-gray-700"
            >
              <button
                type="button"
                onClick={() => toggle(p.id)}
                aria-expanded={open}
                className="flex w-full items-start gap-3 p-4 text-left"
              >
                <span className="block min-w-0 flex-1 space-y-1">
                  <span className="block break-words font-semibold">{p.name}</span>
                  <span className="block break-words text-sm text-gray-500">
                    {p.cadaster
                      ? `📍 ${p.cadaster}${p.district ? ` · ${p.district}` : ""}`
                      : "📍 No district yet"}
                  </span>
                  {p.phone && <span className="block text-sm text-gray-500">📞 {p.phone}</span>}
                  {p.description && (
                    <span className="block break-words text-sm">{p.description}</span>
                  )}
                </span>
                <span
                  className={`shrink-0 text-gray-500 transition-transform ${open ? "rotate-180" : ""}`}
                  aria-hidden
                >
                  ▾
                </span>
              </button>

              {open && (
                <div className="space-y-3 border-t border-gray-300 p-4 dark:border-gray-700">
                  {editing ? (
                    <PlaceForm
                      key={p.id}
                      initial={initialFor(p)}
                      submitLabel="Save changes"
                      onSubmit={(v) => savePlace(p, v)}
                      onCancel={() => setEditId(null)}
                    />
                  ) : (
                    <>
                      <div className="space-y-1 text-sm text-gray-500">
                        {p.address && <p className="break-words">🏠 {p.address}</p>}
                        {hasCoords(p) ? (
                          <p className="font-mono">{coordText(p)}</p>
                        ) : (
                          <p>No coordinates. Edit and add a map link.</p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {mapUrl && (
                          <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={btn}>
                            🗺 Open map
                          </a>
                        )}
                        {hasCoords(p) && (
                          <button className={btn} onClick={() => copyCoords(p)}>
                            {copied === p.id ? "Copied ✓" : "📋 Copy coords"}
                          </button>
                        )}
                        {p.phone && (
                          <>
                            <a href={dialUrl(p.phone)} className={btn}>📞 Dial</a>
                            <a
                              href={whatsappUrl(p.phone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={btn}
                            >
                              💬 WhatsApp
                            </a>
                          </>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button className={btn} onClick={() => setEditId(p.id)}>
                          ✏️ Edit
                        </button>
                        <button
                          className={`${btn} ml-auto text-red-500`}
                          onClick={() => removePlace(p)}
                        >
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {shown.length === 0 && (
          <p className="text-gray-500">
            {places.length === 0 ? "No places yet." : "No places match your search."}
          </p>
        )}
      </ul>
    </main>
  );
}