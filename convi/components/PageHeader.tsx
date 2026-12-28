"use client";

import Link from "next/link";
import UserMenu from "@/components/UserMenu";

type Props = {
  title: React.ReactNode;
  back?: string; // href; omitted on the dashboard
  backLabel?: string;
  actions?: React.ReactNode;
};

// The same header on every page: Back, title, account menu.
export default function PageHeader({ title, back, backLabel = "Back", actions }: Props) {
  return (
    <header className="sticky top-0 z-30 -mx-4 flex items-center gap-2 border-b border-gray-200 bg-[var(--background)]/95 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur sm:-mx-6 sm:px-6 dark:border-gray-800">
      {back && (
        <Link
          href={back}
          aria-label={backLabel}
          className="-ml-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-gray-100 dark:hover:bg-zinc-800"
        >
          <span aria-hidden>←</span>
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl font-bold sm:text-2xl">{title}</h1>
      {actions}
      <UserMenu />
    </header>
  );
}
