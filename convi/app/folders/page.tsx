"use client";

import { useMemo } from "react";
import Link from "@/components/AppLink";
import { useReadOnly } from "@/lib/viewing";
import { createClient } from "@/lib/supabase/client";
import { DISTRICTS, districtSlug } from "@/lib/areas";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { useOwnerId } from "@/lib/me";
import CustomCadastersManager from "@/components/CustomCadastersManager";
import PageHeader from "@/components/PageHeader";
import { ErrorText } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";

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

  const tile =
    "flex min-h-20 flex-col items-center justify-center rounded-xl border border-gray-300 px-3 py-3 text-center dark:border-gray-700";

  return (
    <main className={pageClass}>
      <PageHeader title="Folders" back="/dashboard" />

      <ErrorText>{error}</ErrorText>

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/folders/regular"
          className="flex min-h-16 flex-col items-center justify-center rounded-xl bg-indigo-600 px-3 py-2 text-center text-white hover:bg-indigo-700"
        >
          <span className="text-lg font-medium">{readOnly ? "📁 Folders" : "➕ Add folder"}</span>
          <span className="text-xs opacity-90">{readOnly ? "Open the folders" : "Create folders and add locations"}</span>
        </Link>
        <Link
          href="/folders/single"
          className="flex min-h-16 flex-col items-center justify-center rounded-xl border border-indigo-600 px-3 py-2 text-center"
        >
          <span className="text-lg font-medium">📍 Single locations</span>
          <span className="text-xs text-muted">
            {singles === null
              ? readOnly
                ? "Places without a folder"
                : "Save a place without a folder"
              : `${singles} location${singles === 1 ? "" : "s"}`}
          </span>
        </Link>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">By district</h2>
        <div className="grid grid-cols-2 gap-3">
          {DISTRICTS.map((d) => (
            <Link key={d} href={`/folders/district/${districtSlug(d)}`} className={tile}>
              <span className="font-semibold">{d}</span>
              <span className="text-sm text-muted">
                {counts ? `${counts[d]} location${counts[d] === 1 ? "" : "s"}` : "..."}
              </span>
            </Link>
          ))}
          {unassigned > 0 && (
            <Link href="/folders/district/unassigned" className={`${tile} col-span-2 border-amber-500`}>
              <span className="font-semibold">No district yet</span>
              <span className="text-sm text-muted">
                {unassigned} older location{unassigned === 1 ? "" : "s"} to sort
              </span>
            </Link>
          )}
        </div>
      </section>

      {!readOnly && <CustomCadastersManager />}
    </main>
  );
}