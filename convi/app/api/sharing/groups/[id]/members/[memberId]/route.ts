import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; memberId: string }> };

// Owner: promote to group admin / demote ({ role }), or hand the group over ({ transfer: true })
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id, memberId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(memberId)) return jsonError(400, "Invalid member.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ role?: unknown; transfer?: unknown }>(request, 1024);
  if (b?.transfer === true) {
    const r = await sharingRpc(g.admin, "sharing_transfer_group", { p_actor: g.caller.id, p_group: id, p_to: memberId });
    return r.ok ? jsonOk({ ok: true }) : r.response;
  }
  if (b?.role !== "admin" && b?.role !== "member") return jsonError(400, "Invalid role.");
  const r = await sharingRpc(g.admin, "sharing_set_member_role", {
    p_actor: g.caller.id,
    p_group: id,
    p_member: memberId,
    p_role: b.role,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}

// Remove a member, or leave (memberId = me). Their shares to the group end at once.
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id, memberId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(memberId)) return jsonError(400, "Invalid member.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_remove_member", { p_actor: g.caller.id, p_group: id, p_member: memberId });
  return r.ok ? jsonOk({ grantsRevoked: r.data.grants_revoked ?? 0 }) : r.response;
}
