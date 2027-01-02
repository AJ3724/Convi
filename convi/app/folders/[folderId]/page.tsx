"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import PlaceCollection from "@/components/PlaceCollection";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";

export default function FolderPage() {
  const { folderId } = useParams<{ folderId: string }>();
  const supabase = useMemo(() => createClient(), []);
  const owner = useOwnerId();

  // only a folder of the shown owner (mine, or the person I'm viewing)
  const q = useCachedQuery<{ name: string | null }>(owner ? `folders:name:${folderId}` : null, async () => {
    const { data, error } = await supabase
      .from("folders")
      .select("name")
      .eq("id", folderId)
      .eq("user_id", owner!)
      .maybeSingle();
    return error ? { data: null, error: error.message } : { data: { name: data?.name ?? null }, error: null };
  });

  if (q.data && q.data.name === null) {
    return (
      <main className={pageClass}>
        <PageHeader title="Folder not found" back="/folders/regular" />
        <EmptyState
          icon="folder"
          title="This folder doesn't exist or was deleted."
          action={<ButtonLink href="/folders/regular">Back to folders</ButtonLink>}
        />
      </main>
    );
  }

  return <PlaceCollection folderId={folderId} title={q.data?.name ?? ""} icon="folder" backHref="/folders/regular" />;
}
