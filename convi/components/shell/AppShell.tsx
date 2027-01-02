"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMe } from "@/lib/me";
import { createClient } from "@/lib/supabase/client";
import { VIEW_PREFIX } from "@/lib/sharing/kinds";
import { Icon, type IconName } from "@/components/ui/Icon";
import { CountBadge } from "@/components/ui/Display";
import { cx } from "@/components/ui/styles";
import ActAsBanner from "@/components/ActAsBanner";
import UserMenu from "@/components/UserMenu";
import Logo from "@/components/shell/Logo";

type NavItem = { href: string; label: string; icon: IconName; match: (p: string) => boolean };

const starts = (base: string) => (p: string) => p === base || p.startsWith(`${base}/`);

const HOME: NavItem = { href: "/dashboard", label: "Home", icon: "home", match: starts("/dashboard") };
const FOLDERS: NavItem = { href: "/folders", label: "Folders", icon: "folder", match: starts("/folders") };
const NOTES: NavItem = { href: "/notes", label: "Notes", icon: "notes", match: starts("/notes") };
const CONTACTS: NavItem = { href: "/contacts", label: "Contacts", icon: "contacts", match: starts("/contacts") };
const SHARING: NavItem = { href: "/sharing", label: "Sharing", icon: "sharing", match: starts("/sharing") };
const MAPS: NavItem = { href: "/map", label: "Maps", icon: "map", match: starts("/map") };
const EMAILS: NavItem = { href: "/emails", label: "Emails", icon: "emails", match: starts("/emails") };
const HOT: NavItem = { href: "/locations", label: "Hot locations", icon: "flame", match: starts("/locations") };
const ADMIN: NavItem = { href: "/admin", label: "Admin", icon: "shield", match: starts("/admin") };

const BOTTOM = [HOME, FOLDERS, NOTES, CONTACTS, SHARING];
const SIDE = [HOME, FOLDERS, NOTES, CONTACTS, MAPS, EMAILS, HOT, SHARING];

// Screens without the navigation (signed out, the forced password change, invitation links)
const BARE = (p: string) => p === "/" || p === "/login" || p.startsWith("/login/") || p === "/account/password" || p.startsWith("/invite/");

// Pending sharing items: invitations, requests, copies and changes waiting (0 before the migrations)
function usePendingCount(enabled: boolean, pathname: string) {
  const [n, setN] = useState(0);
  const supabase = useMemo(() => createClient(), []);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = async () => {
      const [a, b] = await Promise.all([supabase.rpc("sharing_badge_count"), supabase.rpc("snr_badge")]);
      if (!live) return;
      const num = (v: unknown) => (typeof v === "number" ? v : 0);
      setN(num(a.data) + num(b.data));
    };
    load();
    const again = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", again);
    };
  }, [enabled, pathname, supabase]);
  return enabled ? n : 0;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const me = useMe();
  const bare = BARE(pathname) || me.status === "signedOut";
  const pending = usePendingCount(me.status === "ready" && !me.acting && !bare, pathname);
  const isAdmin = me.profile?.role === "super_admin" && !me.profile.disabled;
  // while viewing someone else's screens, the navigation stays on my own sections; Sharing is where I came from
  const path = pathname.startsWith(VIEW_PREFIX) ? "/sharing" : pathname;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("has-nav", !bare);
    return () => root.classList.remove("has-nav");
  }, [bare]);

  if (bare) {
    return (
      <>
        <ActAsBanner />
        {children}
      </>
    );
  }

  return (
    <div className="min-h-dvh lg:pl-[var(--spacing-sidebar)]">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--spacing-sidebar)] flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 items-center px-5">
          <Link href="/dashboard" className="inline-flex min-h-11 items-center rounded-lg" aria-label="Convi home">
            <Logo />
          </Link>
        </div>
        <nav aria-label="Sections" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
          {SIDE.map((item) => (
            <SideLink key={item.href} item={item} active={item.match(path)} count={item === SHARING ? pending : 0} />
          ))}
          {isAdmin && (
            <>
              <div className="mx-3 my-3 border-t border-divider" />
              <SideLink item={ADMIN} active={ADMIN.match(path)} count={0} />
            </>
          )}
        </nav>
        <div className="border-t border-divider p-3">
          <UserMenu variant="sidebar" />
        </div>
      </aside>

      <div className="pb-[var(--nav-h)]">
        <ActAsBanner />
        {children}
      </div>

      {/* phone bottom bar */}
      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul role="list" className="mx-auto grid h-[var(--spacing-nav)] max-w-xl grid-cols-5">
          {BOTTOM.map((item) => {
            const active = item.match(path);
            const count = item === SHARING ? pending : 0;
            return (
              <li key={item.href} className="flex">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "relative flex flex-1 flex-col items-center justify-center gap-1 text-xs font-semibold transition-colors",
                    active ? "text-primary" : "text-muted hover:text-ink"
                  )}
                >
                  <span className="relative">
                    <Icon name={item.icon} size={24} strokeWidth={active ? 2.1 : 1.8} />
                    {count > 0 && (
                      <span className="absolute -top-1.5 left-4">
                        <CountBadge n={count} label="waiting" />
                      </span>
                    )}
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function SideLink({ item, active, count }: { item: NavItem; active: boolean; count: number }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors",
        active ? "bg-primary-tint font-semibold text-primary-ink" : "text-ink-2 hover:bg-ground hover:text-ink"
      )}
    >
      <Icon name={item.icon} size={20} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <CountBadge n={count} label="waiting" />
    </Link>
  );
}
