"use client";

import { useRef, useState } from "react";
import { useMe } from "@/lib/me";
import { hardNavigate } from "@/lib/session";
import { useBannerHeight } from "@/lib/bannerHeight";
import { Icon } from "@/components/ui/Icon";

// Shown on every page while the super admin opens another user's account: strong red, always on top.
export default function ActAsBanner() {
  const m = useMe();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const acting = m.acting;
  useBannerHeight(ref, !!acting);

  if (!acting) return null;

  async function exit(to: string) {
    setBusy(true);
    await fetch("/api/admin/act-as", { method: "DELETE" }).catch(() => undefined);
    hardNavigate(to);
  }

  return (
    <div
      ref={ref}
      role="status"
      className="sticky top-0 z-[45] bg-danger px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 text-white sm:px-6"
    >
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <Icon name="shield" size={20} />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">Open as user:</span>{" "}
          <strong className="break-all font-semibold">{acting.name || acting.email}</strong>
        </p>
        <button
          type="button"
          onClick={() => exit("/admin")}
          disabled={busy}
          className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-danger hover:bg-danger-tint disabled:opacity-60"
        >
          Exit
        </button>
      </div>
    </div>
  );
}
