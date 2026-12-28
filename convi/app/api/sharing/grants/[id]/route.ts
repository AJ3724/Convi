import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { expiresIn, parseDays, requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const GRANT_DAYS = [1, 7, 30, 90] as const;

// Owner changes the permission, copy setting or expiry
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid share.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ permission?: unknown; allowCopy?: unknown; expiresDays?: unknown }>(request);
  if (!b) return jsonError(400, "Invalid request.");
  const days = parseDays(b.expiresDays, GRANT_DAYS, null);
  if (days === undefined) return jsonError(400, "Choose a valid expiry.");
  const r = await sharingRpc(g.admin, "sharing_update_grant", {
    p_actor: g.caller.id,
    p_grant: id,
    p_permission: b.permission === "edit" ? "edit" : "view",
    p_allow_copy: b.allowCopy === true,
    p_expires: days ? expiresIn(days) : null,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}

// Owner revokes, or the direct recipient removes it from their list. Access ends at once (RLS).
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid share.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_revoke_grant", { p_actor: g.caller.id, p_grant: id });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
