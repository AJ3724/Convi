import { type NextRequest } from "next/server";
import { UUID_RE, audit, jsonError, jsonOk, readJson, requireSuperAdmin } from "@/lib/auth/server";
import { cadasterRpc } from "@/lib/cadasterServer";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Super admin: rename for everyone. Every user's places that use the old name follow.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid cadaster.");
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ name?: unknown }>(request, 2048);
  if (typeof b?.name !== "string") return jsonError(400, "Use a name of 1 to 80 characters.");
  const r = await cadasterRpc(g.admin, "cadaster_rename", { p_actor: g.caller.id, p_id: id, p_name: b.name });
  if (!r.ok) return r.response;
  await audit(g.admin, g.caller.id, "cadaster.rename", null, {
    district: r.data.district,
    from: r.data.old_name,
    to: r.data.name,
    merged: r.data.merged,
    places: r.data.places,
  });
  return jsonOk({ name: r.data.name, merged: r.data.merged === true, places: Number(r.data.places ?? 0) });
}

// Super admin: remove from the list. Places keep the name.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid cadaster.");
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const r = await cadasterRpc(g.admin, "cadaster_delete", { p_actor: g.caller.id, p_id: id });
  if (!r.ok) return r.response;
  await audit(g.admin, g.caller.id, "cadaster.delete", null, { district: r.data.district, name: r.data.name });
  return jsonOk({ ok: true });
}
