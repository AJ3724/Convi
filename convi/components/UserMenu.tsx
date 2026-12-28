"use client";

import { useState } from "react";
import { useMe } from "@/lib/me";
import { logout } from "@/lib/session";
import { Sheet } from "@/components/ui/Sheet";
import { Button, ButtonLink } from "@/components/ui/Button";
import { RoleBadge } from "@/components/ui/Display";

const initials = (name: string, email: string) =>
  (name.trim() || email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export default function UserMenu() {
  const m = useMe();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = m.profile?.display_name || m.email.split("@")[0] || "";

  if (m.status !== "ready") {
    return <span aria-hidden className="inline-block h-11 w-11 rounded-full bg-gray-200 dark:bg-zinc-800" />;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Account menu for ${name}`}
        aria-haspopup="dialog"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
      >
        {initials(name, m.email)}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-all">{m.email}</span>
            {m.profile && <RoleBadge role={m.profile.role} />}
          </span>
        }
      >
        <nav className="grid gap-2" aria-label="Account">
          <ButtonLink href="/dashboard" onClick={() => setOpen(false)}>
            🏠 Home
          </ButtonLink>
          <ButtonLink href="/account" onClick={() => setOpen(false)}>
            👤 My account
          </ButtonLink>
          <ButtonLink href="/account/password" onClick={() => setOpen(false)}>
            🔑 Change password
          </ButtonLink>
          {m.profile?.role === "super_admin" && !m.profile.disabled && (
            <ButtonLink href="/admin" onClick={() => setOpen(false)}>
              🛡 Admin
            </ButtonLink>
          )}
          <Button
            variant="danger"
            loading={busy}
            loadingText="Logging out..."
            onClick={async () => {
              setBusy(true);
              await logout();
            }}
          >
            Log out
          </Button>
        </nav>
      </Sheet>
    </>
  );
}
