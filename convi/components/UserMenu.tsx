"use client";

import { useState } from "react";
import { useMe } from "@/lib/me";
import { logout } from "@/lib/session";
import { Sheet } from "@/components/ui/Sheet";
import { Avatar, RoleBadge } from "@/components/ui/Display";
import { ListRow } from "@/components/ui/List";
import { Icon } from "@/components/ui/Icon";

// Account menu: the avatar in the phone header, the profile row at the bottom of the desktop sidebar
export default function UserMenu({ variant = "avatar" }: { variant?: "avatar" | "sidebar" }) {
  const m = useMe();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = m.profile?.display_name || m.email.split("@")[0] || "";
  const isAdmin = m.profile?.role === "super_admin" && !m.profile.disabled;

  if (m.status !== "ready") {
    return variant === "avatar" ? (
      <span aria-hidden className="inline-block h-10 w-10 rounded-full bg-divider" />
    ) : (
      <span aria-hidden className="block h-12 rounded-xl bg-divider" />
    );
  }

  const close = () => setOpen(false);

  return (
    <>
      {variant === "avatar" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Account menu for ${name}`}
          aria-haspopup="dialog"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full"
        >
          <Avatar name={name || m.email} size={40} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-ground"
        >
          <Avatar name={name || m.email} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{name}</span>
            <span className="block truncate text-[13px] text-muted">{m.email}</span>
          </span>
          <Icon name="chevronUp" size={18} className="text-faint" />
        </button>
      )}
      <Sheet
        open={open}
        onClose={close}
        title={name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-all">{m.email}</span>
            {m.profile && <RoleBadge role={m.profile.role} />}
          </span>
        }
      >
        <nav aria-label="Account">
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line">
            <ListRow icon="user" iconTone="neutral" title="My account" href="/account" onClick={close} />
            <ListRow icon="key" iconTone="neutral" title="Change password" href="/account/password" onClick={close} />
            {isAdmin && <ListRow icon="shield" iconTone="neutral" title="Admin" href="/admin" onClick={close} />}
            <ListRow
              icon="logout"
              danger
              chevron={false}
              title={busy ? "Logging out..." : "Log out"}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await logout();
              }}
            />
          </ul>
        </nav>
      </Sheet>
    </>
  );
}
