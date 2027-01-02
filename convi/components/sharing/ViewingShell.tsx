"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { isMissingRelation } from "@/lib/auth/roles";
import { useMe } from "@/lib/me";
import { clearQueryCache } from "@/lib/useCachedQuery";
import { ViewingContext, type Viewing } from "@/lib/viewing";
import {
  SECTION_ICON,
  SECTION_LABEL,
  SHARING_MIGRATION_MSG,
  VIEW_PREFIX,
  sectionForPath,
  sortSections,
  type Section,
} from "@/lib/sharing/kinds";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";

type Access = { owner_name: string | null; sections: string[]; copy_sections: string[] };

const RECHECK_MS = 30_000;

// Wraps every /sharing/view/<owner>/... page: checks access now, when the tab comes back
// and every 30 s; shows the teal "Viewing" banner; swaps the page for "Access was removed"
// the moment the owner turns the section off. (The database refuses the data anyway.)
export default function ViewingShell({ ownerId, children }: { ownerId: string; children: React.ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState("");
  // remembered across checks: the name, and which sections were open before (for "Access was removed")
  const [lastName, setLastName] = useState<string | null>(null);
  const [seen, setSeen] = useState<string[]>([]);

  const rest = pathname.slice(`${VIEW_PREFIX}/${ownerId}`.length) || "/";
  const section = sectionForPath(rest);

  const check = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("view_access", { p_owner: ownerId });
    if (e) {
      setError(isMissingRelation(e) ? SHARING_MIGRATION_MSG : e.message);
      return;
    }
    setError("");
    const a = (data as Access | null) ?? { owner_name: null, sections: [], copy_sections: [] };
    setAccess((prev) => (prev && JSON.stringify(prev) === JSON.stringify(a) ? prev : a));
    if (a.owner_name) setLastName(a.owner_name);
    setSeen((prev) => (a.sections.every((x) => prev.includes(x)) ? prev : [...new Set([...prev, ...a.sections])]));
  }, [supabase, ownerId]);

  useEffect(() => {
    if (me.status !== "ready" || me.acting) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    check();
    const again = () => {
      if (document.visibilityState === "visible") check();
    };
    const t = setInterval(again, RECHECK_MS);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [me.status, me.acting, check, pathname]);

  // My own screens are not "viewing"
  const self = me.status === "ready" && me.id === ownerId;
  useEffect(() => {
    if (self) router.replace(rest === "/" ? "/dashboard" : rest);
  }, [self, rest, router]);

  const sections = useMemo(() => sortSections(access?.sections ?? []), [access]);
  const allowed = access !== null && (section ? sections.includes(section) : sections.length > 0);
  const ownerName = access?.owner_name ?? lastName ?? "This person";
  const removed = section ? seen.includes(section) : seen.length > 0;

  useEffect(() => {
    // once access ends, nothing of theirs stays in memory
    if (access !== null && !allowed) clearQueryCache(`view:${ownerId}:`);
  }, [allowed, access, ownerId]);

  // tab title: 👁 Anthony · Folders
  useEffect(() => {
    if (!allowed) return;
    const title = `👁 ${ownerName} · ${section ? SECTION_LABEL[section] : "Shared with me"} — Convi`;
    document.title = title;
    const raf = requestAnimationFrame(() => (document.title = title));
    return () => {
      cancelAnimationFrame(raf);
      document.title = "Convi";
    };
  }, [allowed, ownerName, section, pathname]);

  const value = useMemo<Viewing | null>(
    () =>
      access
        ? {
            ownerId,
            ownerName,
            sections,
            copySections: sortSections(access.copy_sections ?? []),
          }
        : null,
    [access, ownerId, ownerName, sections]
  );

  if (me.status === "ready" && me.acting) {
    return (
      <main className={pageClass}>
        <PageHeader title="Not available" back="/admin" />
        <EmptyState icon="lock" title="Shared screens can't be opened while you're opening another account." />
      </main>
    );
  }
  if (error) {
    return (
      <main className={pageClass}>
        <PageHeader title="Shared with me" back="/sharing" />
        <ErrorText>{error}</ErrorText>
      </main>
    );
  }
  if (!access || self) {
    return (
      <main className={pageClass}>
        <PageHeader title="…" back="/sharing" />
        <ListSkeleton rows={4} />
      </main>
    );
  }
  if (!allowed || !value) {
    return <AccessRemoved ownerId={ownerId} name={ownerName} section={section} removed={removed} others={sections} />;
  }

  return (
    <ViewingContext.Provider value={value}>
      {/* a teal frame around the whole screen: this is not my data */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-50 border-4 border-primary" />
      <div role="status" className="bg-primary-ink px-4 py-2 text-sm text-white sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            <span aria-hidden>👁 </span>Viewing <strong className="break-words">{ownerName}</strong>&apos;s{" "}
            {section ? SECTION_LABEL[section] : "screens"}, read-only
          </span>
          <Link
            href="/sharing"
            className="inline-flex min-h-11 items-center rounded-lg bg-surface px-3 font-semibold text-primary-ink hover:bg-primary-tint"
          >
            ← My account
          </Link>
        </div>
        {sections.length > 1 && (
          <nav aria-label={`${ownerName}'s sections`} className="mx-auto mt-1 flex max-w-3xl gap-2 overflow-x-auto pb-1">
            {sections.map((s) => (
              <SectionChip key={s} ownerId={ownerId} s={s} active={s === section} />
            ))}
          </nav>
        )}
      </div>
      {children}
    </ViewingContext.Provider>
  );
}

const SECTION_HOME: Record<Section, string> = {
  folders: "/folders",
  maps: "/map",
  emails: "/emails",
  hot_locations: "/locations",
  notes: "/notes",
  contacts: "/contacts",
};

function SectionChip({ ownerId, s, active }: { ownerId: string; s: Section; active: boolean }) {
  return (
    <Link
      href={`${VIEW_PREFIX}/${ownerId}${SECTION_HOME[s]}`}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-sm ${
        active ? "bg-surface font-semibold text-primary-ink" : "bg-primary-ink/60 text-white hover:bg-primary-ink"
      }`}
    >
      <span aria-hidden>{SECTION_ICON[s]}</span>
      {SECTION_LABEL[s]}
    </Link>
  );
}

function AccessRemoved({
  ownerId,
  name,
  section,
  removed,
  others,
}: {
  ownerId: string;
  name: string;
  section: Section | null;
  removed: boolean;
  others: Section[];
}) {
  const what = section ? SECTION_LABEL[section] : "anything";
  return (
    <main className={pageClass}>
      <PageHeader title={removed ? "Access was removed" : "No access"} back="/sharing" />
      <EmptyState
        icon="lock"
        title={removed ? "Access was removed" : "You can't see this"}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <ButtonLink href="/sharing" variant="primary">
              Back to Sharing
            </ButtonLink>
            {others.length > 0 && (
              <ButtonLink href={`${VIEW_PREFIX}/${ownerId}`}>See what {name} still shares</ButtonLink>
            )}
          </div>
        }
      >
        {removed
          ? `${name} no longer shares ${what} with you. Nothing of theirs is shown any more. You can ask for access again from Sharing.`
          : `${name} doesn't share ${what} with you. You can ask for access from Sharing.`}
      </EmptyState>
    </main>
  );
}
