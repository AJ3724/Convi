"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import PlaceCollection from "@/components/PlaceCollection";

export default function FolderPage() {
  const { folderId } = useParams<{ folderId: string }>();
  const supabase = useMemo(() => createClient(), []);
  const [folderName, setFolderName] = useState("");

  useEffect(() => {
    supabase
      .from("folders")
      .select("name")
      .eq("id", folderId)
      .maybeSingle()
      .then(({ data }) => setFolderName(data?.name ?? ""));
  }, [supabase, folderId]);

  return (
    <PlaceCollection folderId={folderId} title={folderName} icon="📁" backHref="/folders/regular" />
  );
}
