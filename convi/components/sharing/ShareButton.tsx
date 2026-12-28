"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useMe } from "@/lib/me";
import type { ShareTarget } from "@/lib/sharing/kinds";
import ShareSheet from "@/components/sharing/ShareSheet";

// "Share" in a page header. Only the owner sees it, and never in "Open as user" mode.
export default function ShareButton({ target, show = true }: { target: ShareTarget; show?: boolean }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  if (!show || me.status !== "ready" || me.acting || me.migrationMissing) return null;
  return (
    <>
      <Button size="md" onClick={() => setOpen(true)} aria-label={`Share ${target.title}`}>
        <span aria-hidden>👥</span>
        <span className="hidden sm:inline">Share</span>
      </Button>
      {open && <ShareSheet target={target} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
