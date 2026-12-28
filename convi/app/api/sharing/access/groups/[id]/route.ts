import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";
import { accessArgs } from "@/lib/sharing/accessArgs";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Change what MY data shows in one group (only ever the caller's own access).
// Body: {action: "sections"|"mode"|"cell"|"options"|"include"|"off", ...}
export async function PUT(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid group.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const a = accessArgs("group", await readJson<Record<string, unknown>>(request, 4096));
  if (!a) return jsonError(400, "Invalid request.");
  const r = await sharingRpc(g.admin, "sharing_group_access", {
    p_actor: g.caller.id,
    p_group: id,
    p_action: a.action,
    p_args: a.args,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
