import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Revoke a pending invitation (its creator, or the group owner for group links)
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid invitation.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_revoke_invitation", { p_actor: g.caller.id, p_invitation: id });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
