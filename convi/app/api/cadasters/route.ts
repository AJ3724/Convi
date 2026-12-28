import { type NextRequest } from "next/server";
import { jsonError, jsonOk, readJson, requireUser } from "@/lib/auth/server";
import { DISTRICTS } from "@/lib/areas";
import { cadasterRpc } from "@/lib/cadasterServer";

export const dynamic = "force-dynamic";

// Any active user adds a cadaster to the list everyone shares
export async function POST(request: NextRequest) {
  const g = await requireUser(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ district?: unknown; name?: unknown }>(request, 2048);
  if (!b || typeof b.district !== "string" || !DISTRICTS.includes(b.district)) {
    return jsonError(400, "Choose a district first.");
  }
  if (typeof b.name !== "string") return jsonError(400, "Use a name of 1 to 80 characters.");
  const r = await cadasterRpc(g.admin, "cadaster_add", {
    p_actor: g.caller.id,
    p_district: b.district,
    p_name: b.name,
  });
  return r.ok ? jsonOk({ name: r.data.name, existed: r.data.existed === true }) : r.response;
}
