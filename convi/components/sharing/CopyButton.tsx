"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { clearQueryCache } from "@/lib/useCachedQuery";
import { useViewing } from "@/lib/viewing";
import type { Section } from "@/lib/sharing/kinds";
import { Button } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";

export type CopyKind = "folder" | "single_locations" | "district" | "saved_map" | "hot_locations" | "book";

const SECTION_OF: Record<CopyKind, Section> = {
  folder: "folders",
  single_locations: "folders",
  district: "folders",
  saved_map: "maps",
  hot_locations: "hot_locations",
  book: "notes",
};

// Where the new copy opens (in my own account, outside the viewing screens)
const DEST: Record<string, (id: string | null) => string> = {
  folder: (id) => `/folders/${id}`,
  book: (id) => `/notes/${id}`,
  saved_map: () => "/map",
  hot_locations: () => "/locations",
};

// "Copy to my account": only while viewing, and only if the owner allowed copying this section
export default function CopyButton({
  kind,
  refId = null,
  refKey = null,
  label = "Copy to my account",
}: {
  kind: CopyKind;
  refId?: string | null;
  refKey?: string | null;
  label?: string;
}) {
  const viewing = useViewing();
  const router = useRouter();
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!viewing || !viewing.copySections.includes(SECTION_OF[kind])) return null;

  async function copy() {
    const ok = await dialogs.confirm({
      title: "Copy into your account?",
      message: `You get your own independent copy. Later changes by ${viewing!.ownerName} won't reach it, and yours won't reach them.`,
      confirmLabel: "Copy",
    });
    if (!ok) return;
    setBusy(true);
    const r = await api<{ copied: { kind: string; id: string | null } }>("/api/sharing/copy", {
      method: "POST",
      body: { kind, refId, refKey, ownerId: viewing!.ownerId },
    });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    clearQueryCache();
    toast.success("Copied into your account.");
    const to = DEST[r.data.copied.kind];
    if (to) router.push(to(r.data.copied.id));
  }

  return (
    <Button icon="download" onClick={copy} loading={busy} loadingText="Copying..." className="w-full sm:w-auto">
      {label}
    </Button>
  );
}
