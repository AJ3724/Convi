"use client";

import Link from "next/link";
import UserMenu from "@/components/UserMenu";
import { useScopedHref, useViewing } from "@/lib/viewing";

type Props = {
  title: React.ReactNode;
  back?: string; // href; omitted on the dashboard
  backLabel?: string;
  actions?: React.ReactNode;
};

// The same header on every page: Back, title, account menu.
// While viewing someone else's screens: teal underline, a read-only chip, and Back stays in their screens.
export default function PageHeader({ title, back, backLabel = "Back", actions }: Props) {
  const scope = useScopedHref();
  const viewing = useViewing();
  return (
    <header
      className={`sticky top-0 z-30 -mx-4 flex items-center gap-2 border-b bg-[var(--background)]/95 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur sm:-mx-6 sm:px-6 ${
        viewing ? "border-b-4 border-teal-600" : "border-gray-200 dark:border-gray-800"
      }`}
    >
      {back && (
        <Link
          href={scope(back)}
          aria-label={backLabel}
          className="-ml-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-gray-100 dark:hover:bg-zinc-800"
        >
          <span aria-hidden>←</span>
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl font-bold sm:text-2xl">{title}</h1>
      {viewing && (
        <span className="shrink-0 rounded-full bg-teal-600 px-2 py-1 text-xs font-semibold text-white" title="Read-only">
          👁 Read-only
        </span>
      )}
      {!viewing && actions}
      <UserMenu />
    </header>
  );
}
