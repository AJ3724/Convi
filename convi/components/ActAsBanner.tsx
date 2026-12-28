"use client";

import { useState } from "react";
import { useMe } from "@/lib/me";
import { Button } from "@/components/ui/Button";
import { hardNavigate } from "@/lib/session";

// Shown on every page while the super admin is viewing another user's data.
export default function ActAsBanner() {
  const m = useMe();
  const [busy, setBusy] = useState(false);
  const acting = m.acting;

  if (!acting) return null;

  async function exit(to: string) {
    setBusy(true);
    await fetch("/api/admin/act-as", { method: "DELETE" }).catch(() => undefined);
    hardNavigate(to);
  }

  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex flex-wrap items-center gap-2 bg-red-700 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm text-white"
    >
      <span className="min-w-0 flex-1">
        Viewing <strong className="break-all">{acting.name || acting.email}</strong>&apos;s data
      </span>
      <Button size="md" className="bg-white text-red-800 hover:bg-red-50" variant="ghost" onClick={() => exit("/admin")} disabled={busy}>
        Exit
      </Button>
    </div>
  );
}
