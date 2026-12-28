"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import SharedView from "@/components/sharing/SharedView";
import type { MapPoint } from "@/components/RouteMap";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { cardClass } from "@/components/ui/styles";
import { googlePinUrl } from "@/lib/places";

const RouteMap = dynamic(() => import("@/components/RouteMap"), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-2xl bg-gray-200 dark:bg-zinc-800 sm:h-96" />,
});

type Stop = { id: string; lat: number; lng: number; label?: string };
type SavedMap = { id: string; name: string; stops: Stop[] | null; updated_at: string };

function MapView({ ownerId, mapId }: { ownerId: string; mapId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const q = useCachedQuery<SavedMap | null>(`shared:map:${mapId}`, async () => {
    const { data, error } = await supabase
      .from("saved_maps")
      .select("id, name, stops, updated_at")
      .eq("id", mapId)
      .eq("user_id", ownerId)
      .maybeSingle();
    return error ? { data: null, error: error.message } : { data: (data as SavedMap | null) ?? null, error: null };
  });
  const stops = useMemo(
    () => (q.data?.stops ?? []).filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng)),
    [q.data]
  );
  const points: MapPoint[] = useMemo(
    () =>
      stops.map((s, i) => ({
        id: s.id,
        label: s.label || `Stop ${i + 1}`,
        lat: s.lat,
        lng: s.lng,
        color: "#4f46e5",
        text: String(i + 1),
        href: googlePinUrl(s.lat, s.lng),
      })),
    [stops]
  );

  if (q.loading) return <ListSkeleton rows={2} className="h-40" />;
  if (!q.data) return <EmptyState icon="🗺" title="This map no longer exists." />;
  return (
    <>
      <ErrorText>{q.error}</ErrorText>
      <h2 className="text-lg font-semibold">{q.data.name}</h2>
      {points.length > 0 && <RouteMap points={points} path={null} />}
      <ol className="space-y-2">
        {stops.map((s, i) => (
          <li key={s.id} className={`${cardClass} flex items-center gap-3 p-3`}>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate">{s.label || `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`}</span>
            <ButtonLink href={googlePinUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer" aria-label="Open in Google Maps">
              🗺
            </ButtonLink>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted">Updated {new Date(q.data.updated_at).toLocaleString()}.</p>
    </>
  );
}

export default function SharedMapPage() {
  const { ownerId, mapId } = useParams<{ ownerId: string; mapId: string }>();
  return (
    <SharedView kind="saved_map" ownerId={ownerId} refId={mapId} title="🗺 Shared map">
      {() => <MapView ownerId={ownerId} mapId={mapId} />}
    </SharedView>
  );
}
