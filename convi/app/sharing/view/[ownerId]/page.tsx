"use client";

import PageHeader from "@/components/PageHeader";
import { Tile } from "@/components/ui/List";
import { SECTION_ICON_NAME } from "@/components/ui/sectionIcons";
import { useViewing } from "@/lib/viewing";
import { SECTION_LABEL, SECTION_PATH, SECTIONS } from "@/lib/sharing/kinds";
import { pageClass } from "@/components/ui/styles";

// One person's shared screens: a tile per section they let me see
export default function ViewOwnerHome() {
  const v = useViewing();
  if (!v) return null;
  return (
    <main className={pageClass}>
      <PageHeader title={v.ownerName} back="/sharing" sub="Tap a section to open their real screen, read-only." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {SECTIONS.filter((s) => v.sections.includes(s)).map((s) => (
          // Tile links through AppLink, which keeps the /sharing/view/<owner> prefix like before
          <Tile key={s} href={SECTION_PATH[s]} icon={SECTION_ICON_NAME[s]} name={SECTION_LABEL[s]} />
        ))}
      </div>
    </main>
  );
}
