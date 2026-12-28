"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PlaceCollection from "@/components/PlaceCollection";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ListSkeleton } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";
import { useShareAccess } from "@/lib/sharing/client";

export default function FolderPage() {
  const { folderId } = useParams<{ folderId: string }>();
  const supabase = useMemo(() => createClient(), []);

  const q = useCachedQuery<{ name: string | null }>(`folders:name:${folderId}`, async () => {
    const { data, error } = await supabase.from("folders").select("name").eq("id", folderId).maybeSingle();
    return error ? { data: null, error: error.message } : { data: { name: data?.name ?? null }, error: null };
  });

  const acc = useShareAccess("folder", folderId);

  if ((q.data && q.data.name === null) || acc.access === null) {
    return (
      <main className={pageClass}>
        <PageHeader title="Folder not found" back="/folders/regular" />
        <EmptyState
          icon="📁"
          title="This folder doesn't exist, was deleted, or is no longer shared with you."
          action={<ButtonLink href="/folders/regular">Back to folders</ButtonLink>}
        />
      </main>
    );
  }

  // don't show owner controls before we know whose folder this is
  if (acc.loading) {
    return (
      <main className={pageClass}>
        <PageHeader title="…" back="/folders/regular" />
        <ListSkeleton rows={4} />
      </main>
    );
  }

  return (
    <PlaceCollection
      folderId={folderId}
      title={q.data?.name ?? ""}
      icon="📁"
      backHref={acc.info && acc.info.access !== "owner" ? "/sharing" : "/folders/regular"}
      access={acc.info}
      share={q.data?.name ? { kind: "folder", refId: folderId, title: q.data.name } : undefined}
    />
  );
}
