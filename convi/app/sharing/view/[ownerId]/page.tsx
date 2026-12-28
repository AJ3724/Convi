"use client";

import AppLink from "@/components/AppLink";
import PageHeader from "@/components/PageHeader";
import { useViewing } from "@/lib/viewing";
import { SECTION_ICON, SECTION_LABEL, SECTION_PATH, SECTIONS } from "@/lib/sharing/kinds";
import { pageClass } from "@/components/ui/styles";

// One person's shared screens: a big button per section they let me see
export default function ViewOwnerHome() {
  const v = useViewing();
  if (!v) return null;
  return (
    <main className={pageClass}>
      <PageHeader title={v.ownerName} back="/sharing" />
      <p className="text-sm text-muted">Tap a section to open {v.ownerName}&apos;s real screen, read-only.</p>
      <div className="grid grid-cols-2 gap-3">
        {SECTIONS.filter((s) => v.sections.includes(s)).map((s) => (
          <AppLink
            key={s}
            href={SECTION_PATH[s]}
            className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-teal-600 px-3 py-3 text-center hover:bg-teal-50 dark:hover:bg-teal-950"
          >
            <span aria-hidden className="text-3xl">
              {SECTION_ICON[s]}
            </span>
            <span className="font-semibold">{SECTION_LABEL[s]}</span>
          </AppLink>
        ))}
      </div>
    </main>
  );
}
