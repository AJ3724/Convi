"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { clearQueryCache } from "@/lib/useCachedQuery";
import type { Access } from "@/lib/sharing/client";
import type { ShareKind } from "@/lib/sharing/kinds";

const DEST: Record<string, (id: string | null) => string> = {
  folder: (id) => (id ? `/folders/${id}` : "/folders/regular"),
  book: (id) => (id ? `/notes/${id}` : "/notes"),
  saved_map: () => "/map",
  hot_locations: () => "/locations",
};

// Shown at the top of anything someone else shared with me: whose it is and what I may do.
export default function SharedBanner({
  info,
  kind,
  refId = null,
  refKey = null,
}: {
  info: Access;
  kind: ShareKind;
  refId?: string | null;
  refKey?: string | null;
}) {
  const router = useRouter();
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const edit = info.access === "edit";

  async function copy() {
    const ok = await dialogs.confirm({
      title: "Copy into your account?",
      message: "You get your own independent copy. Later changes by the owner won't reach it, and yours won't reach them.",
      confirmLabel: "Copy",
    });
    if (!ok) return;
    setBusy(true);
    const r = await api<{ copied: { kind: string; id: string | null } }>("/api/sharing/copy", {
      method: "POST",
      body: { kind, refId, refKey, ownerId: info.owner_id },
    });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    clearQueryCache();
    toast.success("Copied into your account.");
    const to = DEST[r.data.copied.kind];
    if (to) router.push(to(r.data.copied.id));
  }

  return (
    <div
      role="note"
      className={`flex flex-wrap items-center gap-2 rounded-xl p-3 text-sm ${
        edit
          ? "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
          : "bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span aria-hidden>👥 </span>Shared by <strong>{info.owner_name ?? "someone"}</strong> ·{" "}
        {edit ? "You can edit" : "View only"}
      </span>
      {info.allow_copy && (
        <Button onClick={copy} loading={busy} loadingText="Copying...">
          Copy to my account
        </Button>
      )}
    </div>
  );
}
