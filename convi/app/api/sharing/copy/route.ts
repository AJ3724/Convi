import { type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { createClient } from "@/lib/supabase/server";
import { REF_KINDS, isShareKind, type ShareKind } from "@/lib/sharing/kinds";
import { requireSharer } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = Record<string, unknown>;

// Columns that belong to the original and are never copied
const DROP = new Set(["id", "user_id", "created_at", "updated_at", "updated_by", "folder_id", "book_id", "page_id", "bubble_id"]);
const strip = (r: Row): Row => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k)));

class CopyError extends Error {}
const must = (r: { data: unknown; error: { message: string } | null }, what: string): unknown => {
  if (r.error || r.data === null || r.data === undefined) {
    throw new CopyError(`Could not copy the ${what}: ${r.error?.message ?? "not found"}`);
  }
  return r.data;
};

// "Copy to my account": only when the owner allowed it. Everything is read with the
// recipient's own session (RLS decides what is visible) and written as the recipient's
// own new rows, so the copy is independent of the original.
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ kind?: unknown; refId?: unknown; refKey?: unknown; ownerId?: unknown }>(request, 2048);
  if (!b || !isShareKind(b.kind)) return jsonError(400, "That can't be copied.");
  const kind: ShareKind = b.kind;
  if (kind === "contacts" || kind === "emails") return jsonError(400, "Contacts and emails can't be copied.");
  const refId = typeof b.refId === "string" && UUID_RE.test(b.refId) ? b.refId : null;
  const refKey = kind === "district" && typeof b.refKey === "string" ? b.refKey.slice(0, 80) : null;
  const ownerId = typeof b.ownerId === "string" && UUID_RE.test(b.ownerId) ? b.ownerId : null;
  if (REF_KINDS.includes(kind) ? !refId : !ownerId) return jsonError(400, "Invalid item.");

  const db = await createClient();
  const { data: access } = await db.rpc("share_access", {
    p_kind: kind,
    p_ref: refId,
    p_key: refKey,
    p_owner: ownerId,
  });
  const a = access as { access?: string; allow_copy?: boolean; owner_id?: string; owner_name?: string } | null;
  if (!a || (a.access !== "view" && a.access !== "edit") || a.allow_copy !== true) {
    return jsonError(403, "The owner hasn't allowed copying this.");
  }
  const owner = a.owner_id as string;
  const from = a.owner_name ?? "someone";

  try {
    let made: { kind: string; id: string | null };
    switch (kind) {
      case "folder": {
        const f = must(await db.from("folders").select("name, color").eq("id", refId!).maybeSingle(), "folder");
        const places = must(await db.from("places").select("*").eq("folder_id", refId!), "places") as Row[];
        made = await copyPlaces(db, places, `${(f as Row).name as string} (copy)`, (f as Row).color as string | null);
        break;
      }
      case "single_locations": {
        const places = must(await db.from("places").select("*").eq("user_id", owner).is("folder_id", null), "places") as Row[];
        made = await copyPlaces(db, places, `Single locations from ${from}`, null);
        break;
      }
      case "district": {
        const places = must(await db.from("places").select("*").eq("user_id", owner).eq("district", refKey!), "places") as Row[];
        made = await copyPlaces(db, places, `${refKey} from ${from}`, null);
        break;
      }
      case "hot_locations": {
        const rows = must(await db.from("hot_locations").select("*").eq("user_id", owner), "hot locations") as Row[];
        if (rows.length) must(await db.from("hot_locations").insert(rows.map(strip)).select("id"), "hot locations");
        made = { kind: "hot_locations", id: null };
        break;
      }
      case "saved_map": {
        const m = must(await db.from("saved_maps").select("*").eq("id", refId!).maybeSingle(), "map") as Row;
        // stops keep their coordinates and labels, but no longer point at the owner's places
        const stops = Array.isArray(m.stops)
          ? (m.stops as Row[]).map((s) => {
              const rest = { ...s };
              delete rest.itemKey;
              return rest;
            })
          : [];
        const row = must(
          await db.from("saved_maps").insert({ ...strip(m), name: `${m.name as string} (copy)`, stops }).select("id").single(),
          "map"
        ) as Row;
        made = { kind: "saved_map", id: row.id as string };
        break;
      }
      case "book": {
        made = await copyBook(db, refId!);
        break;
      }
      default:
        return jsonError(400, "That can't be copied.");
    }
    await g.admin.rpc("sharing_log", {
      p_actor: g.caller.id,
      p_action: "copy",
      p_owner: owner,
      p_target: g.caller.id,
      p_meta: { kind },
    });
    return jsonOk({ copied: made });
  } catch (e) {
    if (e instanceof CopyError) return jsonError(500, e.message);
    throw e;
  }
}

async function copyPlaces(db: SupabaseClient, places: Row[], name: string, color: string | null) {
  const folder = must(
    await db.from("folders").insert({ name: name.slice(0, 120), color: color ?? "#0ea5e9", position: 9999 }).select("id").single(),
    "folder"
  ) as Row;
  const fid = folder.id as string;
  for (let i = 0; i < places.length; i += 200) {
    const batch = places.slice(i, i + 200).map((p) => ({ ...strip(p), folder_id: fid }));
    must(await db.from("places").insert(batch).select("id"), "places");
  }
  return { kind: "folder", id: fid };
}

async function copyBook(db: SupabaseClient, bookId: string) {
  const book = must(await db.from("books").select("*").eq("id", bookId).maybeSingle(), "book") as Row;
  const pages = must(await db.from("pages").select("*").eq("book_id", bookId), "pages") as Row[];
  const ids = pages.map((p) => p.id as string);
  const bubbles = ids.length
    ? (must(await db.from("bubbles").select("*, task_details(*), link_details(*)").in("page_id", ids), "notes") as Row[])
    : [];

  const nb = must(
    await db.from("books").insert({ ...strip(book), title: `${book.title as string} (copy)` }).select("id").single(),
    "book"
  ) as Row;
  const pageMap = new Map<string, string>();
  for (const p of pages) {
    const np = must(await db.from("pages").insert({ ...strip(p), book_id: nb.id }).select("id").single(), "page") as Row;
    pageMap.set(p.id as string, np.id as string);
  }
  const one = (x: unknown): Row | null => (Array.isArray(x) ? ((x[0] as Row) ?? null) : ((x as Row) ?? null));
  for (const bub of bubbles) {
    const { task_details: t, link_details: l, ...rest } = bub;
    // reminders are personal: a copied reminder becomes a plain note
    const type = rest.type === "reminder" ? "text" : rest.type;
    const row = must(
      await db
        .from("bubbles")
        .insert({ ...strip(rest), type, page_id: pageMap.get(rest.page_id as string) })
        .select("id")
        .single(),
      "note"
    ) as Row;
    const td = one(t);
    const ld = one(l);
    if (type === "task" && td) must(await db.from("task_details").insert({ ...strip(td), bubble_id: row.id }).select("bubble_id"), "task");
    if (type === "link" && ld) must(await db.from("link_details").insert({ ...strip(ld), bubble_id: row.id }).select("bubble_id"), "link");
  }
  return { kind: "book", id: nb.id as string };
}
