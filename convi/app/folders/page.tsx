"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { DISTRICTS, districtSlug } from "@/lib/areas";
import CustomCadastersManager from "@/components/CustomCadastersManager";

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-4 text-sm";

export default function FoldersHome() {
  const supabase = useMemo(() => createClient(), []);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [unassigned, setUnassigned] = useState(0);
  const [singles, setSingles] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const head = () => supabase.from("places").select("id", { count: "exact", head: true });
      const results = await Promise.all([
        ...DISTRICTS.map((d) => head().eq("district", d)),
        head().is("district", null),
        head().is("folder_id", null),
      ]);
      const bad = results.find((r) => r.error);
      if (bad?.error) {
        return setError(
          /district/i.test(bad.error.message)
            ? "The district columns are missing. Run the SQL step in Supabase first."
            : bad.error.message
        );
      }
      const c: Record<string, number> = {};
      DISTRICTS.forEach((d, i) => {
        c[d] = results[i].count ?? 0;
      });
      setCounts(c);
      setUnassigned(results[DISTRICTS.length].count ?? 0);
      setSingles(results[DISTRICTS.length + 1].count ?? 0);
    })();
  }, [supabase]);

  const tile =
    "flex min-h-20 flex-col items-center justify-center rounded-xl border border-gray-300 px-3 py-3 text-center dark:border-gray-700";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-6 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold sm:text-3xl">Folders</h1>
        <Link href="/dashboard" className={btn}>Back</Link>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/folders/regular"
          className="flex min-h-16 flex-col items-center justify-center rounded-xl bg-indigo-600 px-3 py-2 text-center text-white"
        >
          <span className="text-lg font-medium">➕ Add folder</span>
          <span className="text-xs opacity-90">Create folders and add locations</span>
        </Link>
        <Link
          href="/folders/single"
          className="flex min-h-16 flex-col items-center justify-center rounded-xl border border-indigo-600 px-3 py-2 text-center"
        >
          <span className="text-lg font-medium">📍 Single locations</span>
          <span className="text-xs text-gray-500">
            {singles === null
              ? "Save a place without a folder"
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
              <span className="text-sm text-gray-500">
                {counts ? `${counts[d]} location${counts[d] === 1 ? "" : "s"}` : "..."}
              </span>
            </Link>
          ))}
          {unassigned > 0 && (
            <Link href="/folders/district/unassigned" className={`${tile} col-span-2 border-amber-500`}>
              <span className="font-semibold">No district yet</span>
              <span className="text-sm text-gray-500">
                {unassigned} older location{unassigned === 1 ? "" : "s"} to sort
              </span>
            </Link>
          )}
        </div>
      </section>

      <CustomCadastersManager />
    </main>
  );
}