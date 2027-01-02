"use client";

import { useMemo } from "react";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { DISTRICTS, districtSlug } from "@/lib/areas";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import CustomCadastersManager from "@/components/CustomCadastersManager";
import PageHeader from "@/components/PageHeader";
import { ErrorText, SectionLabel } from "@/components/ui/Display";
import { ButtonLink } from "@/components/ui/Button";
import { ListGroup, ListRow } from "@/components/ui/List";
import AppLink from "@/components/AppLink";
import { cx, pageClass } from "@/components/ui/styles";

type Counts = { byDistrict: Record<string, number>; unassigned: number; singles: number };

export default function FoldersHome() {
  const supabase = useMemo(() => createClient(), []);
  const readOnly = useReadOnly();

  // One small query (two columns) instead of one count request per district
  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const q = useCachedQuery<Counts>(owner ? "folders:counts" : null, async () => {
    const rows: { district: string | null; folder_id: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("places")
        .select("district, folder_id")
        .eq("user_id", owner!)
        .range(from, from + 999);
      if (error) {
        return {
          data: null,
          error: /district/i.test(error.message)
            ? "The district columns are missing. Run the SQL step in Supabase first."
            : error.message,
        };
      }
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byDistrict: Record<string, number> = Object.fromEntries(DISTRICTS.map((d) => [d, 0]));
    let unassigned = 0;
    let singles = 0;
    for (const r of rows) {
      if (!r.district) unassigned++;
      else if (r.district in byDistrict) byDistrict[r.district]++;
      if (!r.folder_id) singles++;
    }
    return { data: { byDistrict, unassigned, singles }, error: null };
  });
  const counts = q.data?.byDistrict ?? null;
  const unassigned = q.data?.unassigned ?? 0;
  const singles = q.data ? q.data.singles : null;
  const error = q.error;

  const tile = "flex min-h-16 flex-col justify-center rounded-2xl border bg-surface px-4 py-2.5 transition-colors hover:bg-ground";
  const locs = (n: number) => `${n} location${n === 1 ? "" : "s"}`;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Folders"
        actions={
          !readOnly && (
            <ButtonLink variant="primary" icon="plus" href="/folders/regular?new=1">
              New folder
            </ButtonLink>
          )
        }
      />

      <ErrorText>{error}</ErrorText>

      <ListGroup>
        <ListRow icon="folder" title="My folders" sub={readOnly ? "Open the folders" : "Folders and their places"} href="/folders/regular" />
        <ListRow
          icon="pin"
          title="Single locations"
          sub="Places without a folder"
          value={singles === null ? undefined : singles}
          href="/folders/single"
        />
      </ListGroup>

      <section className="space-y-2" aria-labelledby="districts-h">
        <SectionLabel id="districts-h">By district</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {unassigned > 0 && (
            <AppLink href="/folders/district/unassigned" className={cx(tile, "col-span-2 border-attn-line bg-attn-tint sm:col-span-3")}>
              <span className="text-[15px] font-semibold text-attn-strong">No district yet</span>
              <span className="text-[13px] text-attn-strong">{locs(unassigned)} to sort</span>
            </AppLink>
          )}
          {DISTRICTS.map((d) => (
            <AppLink key={d} href={`/folders/district/${districtSlug(d)}`} className={cx(tile, "border-line")}>
              <span className="truncate text-[15px] font-semibold text-ink">{d}</span>
              <span className={cx("text-[13px]", counts && counts[d] ? "text-muted" : "text-faint")}>
                {counts ? locs(counts[d]) : "…"}
              </span>
            </AppLink>
          ))}
        </div>
      </section>

      {!readOnly && <CustomCadastersManager />}
    </main>
  );
}
