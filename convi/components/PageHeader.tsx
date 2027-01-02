"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import AppLink from "@/components/AppLink";
import UserMenu from "@/components/UserMenu";
import { Icon } from "@/components/ui/Icon";
import { useViewing } from "@/lib/viewing";
import { useMe } from "@/lib/me";
import { recordRecent } from "@/lib/recent";

type Props = {
  title: React.ReactNode;
  back?: string; // href; omitted on top-level screens
  backLabel?: string;
  actions?: React.ReactNode; // one primary action, plus an overflow menu at most
  sub?: React.ReactNode; // one short grey line under the title
};

// The same header on every page: back chevron, title, one action; the account avatar on phones.
export default function PageHeader({ title, back, backLabel = "Back", actions, sub }: Props) {
  const viewing = useViewing();
  const me = useMe();
  const pathname = usePathname() ?? "";

  // "Recently opened" on Home (my own screens only, this device)
  useEffect(() => {
    if (viewing || me.status !== "ready" || me.acting || !me.id || typeof title !== "string") return;
    recordRecent(me.id, pathname, title);
  }, [viewing, me.status, me.acting, me.id, title, pathname]);

  return (
    <header className="sticky top-[var(--banner-h,0px)] z-30 -mx-4 bg-ground/95 px-4 pt-[max(0.5rem,calc(env(safe-area-inset-top)-var(--banner-h,0px)))] pb-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 lg:pt-4">
      <div className="flex min-h-12 items-center gap-1.5">
        {back && (
          <AppLink
            href={back}
            aria-label={backLabel}
            className="-ml-3 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-divider"
          >
            <Icon name="chevronLeft" size={24} />
          </AppLink>
        )}
        <h1 className="min-w-0 flex-1 truncate text-2xl font-bold tracking-[-0.02em] text-ink">{title}</h1>
        {viewing ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary px-2.5 py-1 text-xs font-semibold text-primary-ink">
            <Icon name="eye" size={14} />
            Read-only
          </span>
        ) : (
          actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        )}
        <div className="lg:hidden">
          <UserMenu />
        </div>
      </div>
      {sub && <p className="mt-0.5 truncate text-sm text-muted">{sub}</p>}
    </header>
  );
}
