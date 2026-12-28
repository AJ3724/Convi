"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { districtFromSlug } from "@/lib/areas";
import PlaceCard from "@/components/PlaceCard";
import { useHashTarget } from "@/lib/useHashTarget";
import {
  PLACE_COLUMNS,
  byCadaster,
  collator,
  dbError,
  hasCoords,
  matchesSearch,
  preparePlace,
  sendToMapBuilder,
  type Place,
  type PlaceFormValues,
  type PlaceWithFolder,
} from "@/lib/places";

type Row = PlaceWithFolder;
const keyOf = (c: string | null) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const NONE = "__none__";

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-3 text-sm";
const input =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";
const chip =
  "inline-flex min-h-9 items-center rounded-full border px-3 text-sm whitespace-nowrap";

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
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (unknown) return;
    let query = supabase.from("places").select(`${PLACE_COLUMNS}, folders(id, name)`);
    query = district ? query.eq("district", district) : query.is("district", null);
    const { data, error } = await query;
    if (error) setError(dbError(error.message));
    else setPlaces((data ?? []) as unknown as Row[]);
    setLoaded(true);
  }, [supabase, district, unknown]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after an await inside load(), not synchronously
    load();
  }, [load]);

  async function savePlace(p: Place, v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const { error: dbErr } = await supabase.from("places").update(row).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    setOpenId(null);
    load();
    return null;
  }

  const highlightId = useHashTarget(
    loaded,
    places.map((p) => p.id),
    (id) => {
      setSearch("");
      setCad("all");
      setOpenId(id);
    }
  );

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
            {g.items.map((p) => (
              <PlaceCard
                key={p.id}
                place={p}
                open={openId === p.id}
                onToggle={() => setOpenId(openId === p.id ? null : p.id)}
                onSave={(v) => savePlace(p, v)}
                highlight={highlightId === p.id}
                showCadaster={false}
                showFolder
              />
            ))}
          </ul>
        </section>
      ))}

      {loaded && shown.length === 0 && (
        <p className="text-gray-500">
          {places.length === 0
            ? isUnassigned
              ? "Nothing left to sort."
              : "No locations in this district yet. Add one from a folder or Single locations and choose this district."
            : "No locations match your search."}
        </p>
      )}
    </main>
  );
}