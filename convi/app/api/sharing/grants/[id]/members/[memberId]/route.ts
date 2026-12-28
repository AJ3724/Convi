import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; memberId: string }> };

// Hide one group share from one member ({ hidden: true }) or show it again ({ hidden: false }).
// Allowed for the group owner, group admins and the person who shared it.
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id, memberId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(memberId)) return jsonError(400, "Invalid request.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ hidden?: unknown }>(request, 512);
  if (typeof b?.hidden !== "boolean") return jsonError(400, "Invalid request.");
  const r = await sharingRpc(g.admin, "sharing_set_member_access", {
    p_actor: g.caller.id,
    p_grant: id,
    p_member: memberId,
    p_hidden: b.hidden,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
