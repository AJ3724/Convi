"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useReadOnly, useScopedRouter } from "@/lib/viewing";
import CopyButton from "@/components/sharing/CopyButton";
import { createClient } from "@/lib/supabase/client";
import { districtFromSlug } from "@/lib/areas";
import PlaceCard from "@/components/PlaceCard";
import SnrItemBar from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import PageHeader from "@/components/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { chipClass, pageClass } from "@/components/ui/styles";
import { useHashTarget } from "@/lib/useHashTarget";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useDraftId, useOwnerId } from "@/lib/me";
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


export default function DistrictPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useScopedRouter();
  const readOnly = useReadOnly();
  const snrStates = useItemStates("place");
  const folderStates = useItemStates("folder");
  const supabase = useMemo(() => createClient(), []);

  const isUnassigned = slug === "unassigned";
  const district = isUnassigned ? null : districtFromSlug(slug);
  const unknown = !isUnassigned && !district;
  const title = isUnassigned ? "No district yet" : district ?? "";

  const dialogs = useDialogs();
  const toast = useToast();
  const draftId = useDraftId();
  const [search, setSearch] = useState("");
  const [cad, setCad] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");

  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const pq = useCachedQuery<Row[]>(unknown || !owner ? null : `places:district:${slug}`, async () => {
    let query = supabase.from("places").select(`${PLACE_COLUMNS}, folders(id, name)`).eq("user_id", owner!);
    query = district ? query.eq("district", district) : query.is("district", null);
    const { data, error } = await query;
    return error ? { data: null, error: dbError(error.message) } : { data: (data ?? []) as unknown as Row[], error: null };
  });
  const places = useMemo(() => pq.data ?? [], [pq.data]);
  const load = pq.reload;
  const loaded = !pq.loading;

  async function savePlace(p: Place, v: PlaceFormValues): Promise<string | null> {
    const { row, error } = await preparePlace(v);
    if (error || !row) return error ?? "Could not save.";
    const { error: dbErr } = await supabase.from("places").update(row).eq("id", p.id);
    if (dbErr) return dbError(dbErr.message);
    setOpenId(null);
    toast.success("Changes saved.");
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

  async function drawMap() {
    setError("");
    if (!draftId) return;
    const r = await sendToMapBuilder(shown, title, {
      ownerId: draftId,
      confirm: (message) => dialogs.confirm({ title: "Replace your unsaved map?", message, confirmLabel: "Replace" }),
    });
    if (r.status === "ok") router.push("/map");
    else if (r.status === "error") setError(r.error ?? "Could not open the map.");
  }

  if (unknown) {
    return (
      <main className={pageClass}>
        <PageHeader title="District not found" back="/folders" />
        <EmptyState icon="pin" title="There's no district at this address." action={<ButtonLink href="/folders">Back to Folders</ButtonLink>} />
      </main>
    );
  }

  return (
    <main className={pageClass}>
      <PageHeader title={`🏙 ${title}`} back="/folders" />
      {readOnly && district && places.length > 0 && <CopyButton kind="district" refKey={district} />}
      {!readOnly && district && (
        <SnrItemBar
          kind="folder"
          scope={`district:${district}`}
          title={district}
          meta={`${places.length} place${places.length === 1 ? "" : "s"} in this district`}
          states={folderStates}
          onItemChanged={load}
        />
      )}

      {isUnassigned && (
        <p className="text-sm text-muted">
          These locations were saved before districts existed. Tap one, then ✏️ Edit to choose its
          district and cadaster. It will move to the right district automatically.
        </p>
      )}

      <ErrorText>{pq.error || error}</ErrorText>

      <TextField
        label="Search places"
        hideLabel
        type="search"
        placeholder="Search cadaster, phone or name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {cadasters.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <button className={chipClass(cad === "all")} aria-pressed={cad === "all"} onClick={() => setCad("all")}>
            All ({places.length})
          </button>
          {cadasters.map((c) => (
            <button
              key={c.key}
              className={chipClass(cad === c.key)}
              aria-pressed={cad === c.key}
              onClick={() => setCad(c.key)}
            >
              {c.label} ({c.count})
            </button>
          ))}
        </div>
      )}

      {places.length > 0 && (
        <Button className="w-full" onClick={drawMap} disabled={mappable === 0}>
          🗺 Draw map of {search.trim() || cad !== "all" ? "these" : "all"} ({mappable})
        </Button>
      )}

      {pq.loading && <ListSkeleton rows={4} />}

      {groups.map((g) => (
        <section key={g.key} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
            {g.label} ({g.items.length})
          </h2>
          <ul className="space-y-3">
            {g.items.map((p) => (
              <PlaceCard
                key={p.id}
                place={p}
                open={openId === p.id}
                onToggle={() => setOpenId(openId === p.id ? null : p.id)}
                onSave={readOnly ? undefined : (v) => savePlace(p, v)}
                highlight={highlightId === p.id}
                showCadaster={false}
                showFolder
                snr={readOnly ? undefined : snrStates}
              />
            ))}
          </ul>
        </section>
      ))}

      {loaded && shown.length === 0 && !pq.error && (
        <EmptyState
          icon="pin"
          title={
            places.length === 0
              ? isUnassigned
                ? "Nothing left to sort."
                : "No locations in this district yet"
              : "No locations match your search."
          }
          action={
            places.length === 0 && !isUnassigned && !readOnly ? <ButtonLink href="/folders/single">📍 Add a single location</ButtonLink> : undefined
          }
        />
      )}
    </main>
  );
}