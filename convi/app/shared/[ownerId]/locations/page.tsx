"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import SharedView from "@/components/sharing/SharedView";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { cardClass } from "@/components/ui/styles";
import { googlePinUrl } from "@/lib/places";

type Loc = { id: string; name: string; description: string | null; latitude: number; longitude: number; created_at: string };

function List({ ownerId }: { ownerId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const q = useCachedQuery<Loc[]>(`shared:hot:${ownerId}`, async () => {
    const { data, error } = await supabase
      .from("hot_locations")
      .select("id, name, description, latitude, longitude, created_at")
      .eq("user_id", ownerId)
      .order("created_at", { ascending: false });
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Loc[], error: null };
  });
  if (q.loading) return <ListSkeleton rows={3} />;
  return (
    <>
      <ErrorText>{q.error}</ErrorText>
      {(q.data ?? []).length === 0 && !q.error && <EmptyState icon="🔥" title="No hot locations." />}
      <ul className="space-y-3">
        {(q.data ?? []).map((l) => (
          <li key={l.id} className={`${cardClass} space-y-2 p-4`}>
            <p className="font-semibold">{l.name}</p>
            {l.description && <p className="whitespace-pre-wrap text-sm">{l.description}</p>}
            <ButtonLink href={googlePinUrl(l.latitude, l.longitude)} target="_blank" rel="noopener noreferrer">
              🗺 Open in Google Maps
            </ButtonLink>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function SharedHotLocationsPage() {
  const { ownerId } = useParams<{ ownerId: string }>();
  return (
    <SharedView kind="hot_locations" ownerId={ownerId} title="🔥 Hot locations">
      {() => <List ownerId={ownerId} />}
    </SharedView>
  );
}
