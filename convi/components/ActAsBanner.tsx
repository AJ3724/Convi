"use client";

import { useEffect, useState } from "react";
import { useMe } from "@/lib/me";
import { Button } from "@/components/ui/Button";
import { hardNavigate } from "@/lib/session";

// Shown on every page while the super admin is viewing another user's data.
export default function ActAsBanner() {
  const m = useMe();
  const [busy, setBusy] = useState(false);
  const acting = m.acting;

  // When the act-as session expires, the database stops honouring it: leave the mode cleanly
  useEffect(() => {
    if (!acting) return;
    const ms = new Date(acting.expiresAt).getTime() - Date.now();
    const t = setTimeout(() => exit("/admin"), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [acting]);

  if (!acting) return null;

  async function exit(to: string) {
    setBusy(true);
    await fetch("/api/admin/act-as", { method: "DELETE" }).catch(() => undefined);
    hardNavigate(to);
  }

  async function renew() {
    setBusy(true);
    await fetch("/api/admin/act-as", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: acting!.id }),
    }).catch(() => undefined);
    window.location.reload();
  }

  const until = new Date(acting.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      role="status"
      className="sticky top-0 z-40 flex flex-wrap items-center gap-2 bg-red-700 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm text-white"
    >
      <span className="min-w-0 flex-1">
        Viewing <strong className="break-all">{acting.name || acting.email}</strong>&apos;s data · until {until}
      </span>
      <Button size="md" className="border border-white/60 text-white hover:bg-red-800" variant="ghost" onClick={renew} disabled={busy}>
        +30 min
      </Button>
      <Button size="md" className="bg-white text-red-800 hover:bg-red-50" variant="ghost" onClick={() => exit("/admin")} disabled={busy}>
        Exit
      </Button>
    </div>
  );
}
