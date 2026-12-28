import { type NextRequest } from "next/server";
import { jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ name?: unknown }>(request, 4096);
  if (typeof b?.name !== "string") return jsonError(400, "Use a name of 1 to 60 characters.");
  const r = await sharingRpc(g.admin, "sharing_create_group", { p_actor: g.caller.id, p_name: b.name });
  return r.ok ? jsonOk({ id: r.data.id }) : r.response;
}
