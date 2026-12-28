import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { DISTRICTS } from "@/lib/areas";
import { findCadaster } from "@/lib/areaSearch";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// accept (into my own account) | decline (recipient) | withdraw (sender)
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid item.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ action?: unknown; parentId?: unknown; reminders?: unknown }>(request, 2048);
  if (!b) return jsonError(400, "Invalid request.");

  if (b.action === "withdraw") {
    const r = await snrRpc(g.admin, "snr_withdraw_transfer", { p_actor: g.caller.id, p_id: id });
    return r.ok ? jsonOk({ ok: true }) : r.response;
  }
  if (b.action !== "accept" && b.action !== "decline") return jsonError(400, "Invalid request.");
  const parent = typeof b.parentId === "string" && UUID_RE.test(b.parentId) ? b.parentId : null;
  if (b.parentId !== undefined && b.parentId !== null && !parent) return jsonError(400, "Invalid folder or book.");

  const r = await snrRpc(g.admin, "snr_answer_transfer", {
    p_actor: g.caller.id,
    p_id: id,
    p_accept: b.action === "accept",
    p_parent: parent,
    p_arm: b.reminders === true,
  });
  if (!r.ok) return r.response;

  // a place with a cadaster that isn't in the list yet adds it to the shared list
  const d = r.data.district;
  const c = r.data.cadaster;
  if (typeof d === "string" && typeof c === "string" && c.trim() && DISTRICTS.includes(d) && !findCadaster(d, c)) {
    const { error } = await g.admin.rpc("cadaster_add", { p_actor: g.caller.id, p_district: d, p_name: c });
    if (error) console.warn("cadaster_add after accept:", error.message);
  }
  return jsonOk({
    accepted: r.data.accepted === true,
    itemId: r.data.item_id ?? null,
    parentId: r.data.parent_id ?? null,
    kind: r.data.kind ?? null,
    linked: r.data.linked === true,
  });
}
