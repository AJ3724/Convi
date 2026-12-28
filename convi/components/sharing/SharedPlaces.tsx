"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PlaceCard from "@/components/PlaceCard";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { PLACE_COLUMNS, byCadaster, dbError, matchesSearch, type Place } from "@/lib/places";

// Read-only list of another person's places: their single locations, or one district
export default function SharedPlaces({ ownerId, district }: { ownerId: string; district: string | null }) {
  const supabase = useMemo(() => createClient(), []);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const q = useCachedQuery<Place[]>(`shared:places:${ownerId}:${district ?? "single"}`, async () => {
    const base = supabase.from("places").select(PLACE_COLUMNS).eq("user_id", ownerId);
    const { data, error } = await (district ? base.eq("district", district) : base.is("folder_id", null));
    return error ? { data: null, error: dbError(error.message) } : { data: (data ?? []) as Place[], error: null };
  });
  const shown = (q.data ?? []).filter((p) => matchesSearch(p, search)).sort(byCadaster);

  return (
    <>
      <TextField
        label="Search places"
        hideLabel
        type="search"
        placeholder="Search cadaster, phone or name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ErrorText>{q.error}</ErrorText>
      {q.loading && <ListSkeleton rows={4} />}
      <ul className="space-y-3">
        {shown.map((p) => (
          <PlaceCard
            key={p.id}
            place={{ ...p, folders: null }}
            open={openId === p.id}
            onToggle={() => setOpenId(openId === p.id ? null : p.id)}
          />
        ))}
      </ul>
      {!q.loading && !q.error && shown.length === 0 && (
        <EmptyState icon="📍" title={(q.data ?? []).length === 0 ? "No places here." : "No places match your search."} />
      )}
    </>
  );
}
