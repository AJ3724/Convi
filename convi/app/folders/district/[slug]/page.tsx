"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { dialUrl, whatsappUrl } from "@/lib/contactActions";
import { districtFromSlug } from "@/lib/supabase/areas";
import PlaceForm from "@/components/PlaceForm";
import {
  PLACE_COLUMNS,
  byCadaster,
  collator,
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

type Maybe<T> = T | T[] | null;
type Row = Place & { folders: Maybe<{ name: string }> };

const first = <T,>(x: Maybe<T>): T | null => (Array.isArray(x) ? x[0] ?? null : x);
const keyOf = (c: string | null) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const NONE = "__none__";

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-3 text-sm";
const input =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";
const chip =
  "inline-flex min-h-9 items-center rounded-full border px-3 text-sm whitespace-nowrap";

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

export default function DistrictPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const isUnassigned = slug === "unassigned";
  const district = isUnassigned ? null : districtFromSlug(slug);
  const unknown = !isUnassigned && !district;
  const title = isUnassigned ? "No district yet" : district ?? "";

  const [places, setPlaces] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [cad, setCad] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (unknown) return;
    let query = supabase.from("places").select(`${PLACE_COLUMNS}, folders(name)`);
    query = district ? query.eq("district", district) : query.is("district", null);
    const { data, error } = await query;
    if (error) setError(dbError(error.message));
    else setPlaces((data ?? []) as unknown as Row[]);
  }, [supabase, district, unknown]);

  useEffect(() => {
    load();
  }, [load]);

  async function savePlace(p: Place, v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const { error: dbErr } = await supabase.from("places").update(row).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    setEditId(null);
    setOpenId(null);
    load();
    return null;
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

  // cadaster chips with counts
  const cadasters = useMemo(() => {
    const m = new Map<string, { label: string; count: number }>();
    for (const p of places) {
      const k = keyOf(p.cadaster) || NONE;
      const cur = m.get(k);
      if (cur) cur.count++;
      else m.set(k, { label: p.cadaster?.trim() || "No cadaster", count: 1 });
    }
    return [...m.entries()]
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => collator.compare(a.label, b.label));
  }, [places]);

  const shown = places
    .filter((p) => (cad === "all" || (keyOf(p.cadaster) || NONE) === cad) && matchesSearch(p, search))
    .sort(byCadaster);

  const groups: { key: string; label: string; items: Row[] }[] = [];
  for (const p of shown) {
    const k = keyOf(p.cadaster) || NONE;
    const last = groups[groups.length - 1];
    if (last && last.key === k) last.items.push(p);
    else groups.push({ key: k, label: p.cadaster?.trim() || "No cadaster", items: [p] });
  }

  const mappable = shown.filter(hasCoords).length;

  function drawMap() {
    setError("");
    const r = sendToMapBuilder(shown, title);
    if (r.status === "ok") router.push("/map");
    else if (r.status === "error") setError(r.error ?? "Could not open the map.");
  }

  if (unknown) {
    return (
      <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 py-6 sm:px-6">
        <p>District not found.</p>
        <Link href="/folders" className={btn}>Back to Folders</Link>
      </main>
    );
  }

  const chipOn = "border-indigo-600 bg-indigo-600 text-white";
  const chipOff = "border-gray-400";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate text-2xl font-bold sm:text-3xl">🏙 {title}</h1>
        <Link href="/folders" className={btn}>Back</Link>
      </div>

      {isUnassigned && (
        <p className="text-sm text-gray-500">
          These locations were saved before districts existed. Tap one, then ✏️ Edit to choose its
          district and cadaster. It will move to the right district automatically.
        </p>
      )}

      {error && <p className="text-sm text-red-500">{error}</p>}

      <input
        className={input}
        placeholder="Search cadaster, phone or name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {cadasters.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <button
            className={`${chip} ${cad === "all" ? chipOn : chipOff}`}
            onClick={() => setCad("all")}
          >
            All ({places.length})
          </button>
          {cadasters.map((c) => (
            <button
              key={c.key}
              className={`${chip} ${cad === c.key ? chipOn : chipOff}`}
              onClick={() => setCad(c.key)}
            >
              {c.label} ({c.count})
            </button>
          ))}
        </div>
      )}

      {places.length > 0 && (
        <button
          className={`${btn} w-full disabled:opacity-50`}
          onClick={drawMap}
          disabled={mappable === 0}
        >
          🗺 Draw map of {search.trim() || cad !== "all" ? "these" : "all"} ({mappable})
        </button>
      )}

      {groups.map((g) => (
        <section key={g.key} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
            {g.label} ({g.items.length})
          </h2>
          <ul className="space-y-3">
            {g.items.map((p) => {
              const open = openId === p.id;
              const editing = editId === p.id;
              const mapUrl = mapsLink(p);
              const folder = first(p.folders);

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
                      {p.phone && (
                        <span className="block text-sm text-gray-500">📞 {p.phone}</span>
                      )}
                      {p.description && (
                        <span className="block break-words text-sm">{p.description}</span>
                      )}
                      {folder && (
                        <span className="block text-xs text-gray-500">📁 {folder.name}</span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 text-gray-500 transition-transform ${
                        open ? "rotate-180" : ""
                      }`}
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
                              <a
                                href={mapUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={btn}
                              >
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
                            <Link href={`/folders/${p.folder_id}`} className={btn}>
                              📁 Open folder
                            </Link>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {shown.length === 0 && (
        <p className="text-gray-500">
          {places.length === 0
            ? isUnassigned
              ? "Nothing left to sort."
              : "No locations in this district yet. Add one from a folder and choose this district."
            : "No locations match your search."}
        </p>
      )}
    </main>
  );
}