import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type DataSchema = {
  tables: string[];
  pks: { table: string; column: string; type: string }[];
  fks: { table: string; column: string; ref_table: string; ref_column: string }[];
};

// Never exported or imported: device push keys are tied to one browser
export const SKIP_TABLES = new Set(["push_subscriptions"]);

export type ExportFile = {
  format: "convi-export";
  version: 1;
  exported_at: string;
  account: { email: string; display_name: string };
  tables: Record<string, Record<string, unknown>[]>;
};

export async function loadSchema(admin: SupabaseClient): Promise<DataSchema> {
  const { data, error } = await admin.rpc("user_data_schema");
  if (error) throw new Error(error.message);
  return data as DataSchema;
}

export async function exportUserData(
  admin: SupabaseClient,
  userId: string,
  account: ExportFile["account"]
): Promise<ExportFile> {
  const schema = await loadSchema(admin);
  const tables: ExportFile["tables"] = {};
  for (const t of schema.tables) {
    if (SKIP_TABLES.has(t)) continue;
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from(t)
        .select("*")
        .eq("user_id", userId)
        .range(from, from + 999);
      if (error) throw new Error(`${t}: ${error.message}`);
      rows.push(...((data ?? []) as Record<string, unknown>[]));
      if (!data || data.length < 1000) break;
    }
    tables[t] = rows;
  }
  return {
    format: "convi-export",
    version: 1,
    exported_at: new Date().toISOString(),
    account,
    tables,
  };
}

// Tables ordered so that referenced tables come first
function orderTables(names: string[], fks: DataSchema["fks"]) {
  const deps = new Map(names.map((n) => [n, new Set<string>()]));
  for (const f of fks) {
    if (f.table !== f.ref_table && deps.has(f.table) && deps.has(f.ref_table)) {
      deps.get(f.table)!.add(f.ref_table);
    }
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (n: string, stack: Set<string>) => {
    if (seen.has(n) || stack.has(n)) return;
    stack.add(n);
    for (const d of deps.get(n) ?? []) visit(d, stack);
    stack.delete(n);
    seen.add(n);
    out.push(n);
  };
  names.forEach((n) => visit(n, new Set()));
  return out;
}

export type ImportResult = { inserted: Record<string, number>; skipped: Record<string, number>; errors: string[] };

// Adds the rows to the target account with NEW ids; existing data is never overwritten.
export async function importUserData(
  admin: SupabaseClient,
  targetId: string,
  file: ExportFile
): Promise<ImportResult> {
  const schema = await loadSchema(admin);
  const known = schema.tables.filter((t) => !SKIP_TABLES.has(t) && Array.isArray(file.tables[t]));
  const order = orderTables(known, schema.fks);
  const pkOf = new Map<string, { column: string; type: string }[]>();
  for (const p of schema.pks) pkOf.set(p.table, [...(pkOf.get(p.table) ?? []), p]);
  const fksOf = new Map<string, DataSchema["fks"]>();
  for (const f of schema.fks) fksOf.set(f.table, [...(fksOf.get(f.table) ?? []), f]);

  const idMap = new Map<string, Map<string, string>>(); // table -> old id -> new id
  const result: ImportResult = { inserted: {}, skipped: {}, errors: [] };
  const note = (m: string) => {
    if (result.errors.length < 20) result.errors.push(m);
  };

  for (const t of order) {
    const pks = pkOf.get(t) ?? [];
    const single = pks.length === 1 ? pks[0] : null;
    const fks = fksOf.get(t) ?? [];
    const fkCols = new Set(fks.map((f) => f.column));
    const map = new Map<string, string>();
    idMap.set(t, map);
    let skipped = 0;
    const rows: Record<string, unknown>[] = [];

    for (const src of file.tables[t]) {
      if (!src || typeof src !== "object") continue;
      const row: Record<string, unknown> = { ...src, user_id: targetId };

      // remap references to rows imported earlier
      let broken = false;
      for (const f of fks) {
        const v = row[f.column];
        if (v === null || v === undefined) continue;
        const mapped = idMap.get(f.ref_table)?.get(String(v));
        if (mapped) row[f.column] = mapped;
        else broken = true;
      }
      if (broken) {
        skipped++;
        continue;
      }

      // a fresh primary key, unless the key is itself a reference (1-to-1 detail tables)
      if (single && !fkCols.has(single.column)) {
        const old = row[single.column];
        if (single.type === "uuid") {
          const id = crypto.randomUUID();
          if (old !== undefined && old !== null) map.set(String(old), id);
          row[single.column] = id;
        } else {
          delete row[single.column]; // let the database number it
        }
      }

      // Map builder stops point at places / hot locations by "table:id"
      if (t === "saved_maps" && Array.isArray(row.stops)) {
        row.stops = (row.stops as Record<string, unknown>[]).map((s) => {
          if (!s || typeof s.itemKey !== "string") return s;
          const [table, id] = s.itemKey.split(":");
          const n = idMap.get(table)?.get(id);
          const copy = { ...s };
          if (n) copy.itemKey = `${table}:${n}`;
          else delete copy.itemKey;
          return copy;
        });
      }
      rows.push(row);
    }

    let inserted = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      const { error } = await admin.from(t).insert(batch);
      if (!error) {
        inserted += batch.length;
        continue;
      }
      // fall back to one by one, so one duplicate doesn't drop the whole batch
      for (const r of batch) {
        const { error: e } = await admin.from(t).insert(r);
        if (e) {
          skipped++;
          note(`${t}: ${e.message}`);
          if (single?.type === "uuid") {
            for (const [k, v] of map) if (v === r[single.column]) map.delete(k);
          }
        } else inserted++;
      }
    }
    result.inserted[t] = inserted;
    if (skipped) result.skipped[t] = skipped;
  }
  return result;
}
