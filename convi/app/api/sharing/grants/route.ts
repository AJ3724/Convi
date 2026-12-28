import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { REF_KINDS, isShareKind } from "@/lib/sharing/kinds";
import { expiresIn, parseDays, requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

const GRANT_DAYS = [1, 7, 30, 90] as const;

type Body = {
  kind?: unknown;
  refId?: unknown;
  refKey?: unknown;
  userId?: unknown;
  groupId?: unknown;
  permission?: unknown;
  allowCopy?: unknown;
  expiresDays?: unknown;
};

// Share one of my things with a person I'm connected to, or with a group I'm in
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<Body>(request);
  if (!b || !isShareKind(b.kind)) return jsonError(400, "That can't be shared.");

  const refId = REF_KINDS.includes(b.kind) ? (typeof b.refId === "string" && UUID_RE.test(b.refId) ? b.refId : null) : null;
  if (REF_KINDS.includes(b.kind) && !refId) return jsonError(400, "Invalid item.");
  const refKey = b.kind === "district" ? (typeof b.refKey === "string" ? b.refKey.trim().slice(0, 80) : "") : null;
  if (b.kind === "district" && !refKey) return jsonError(400, "Invalid district.");
  const userId = typeof b.userId === "string" && UUID_RE.test(b.userId) ? b.userId : null;
  const groupId = typeof b.groupId === "string" && UUID_RE.test(b.groupId) ? b.groupId : null;
  if (!userId === !groupId) return jsonError(400, "Choose a person or a group.");
  const permission = b.permission === "edit" ? "edit" : "view";
  const days = parseDays(b.expiresDays, GRANT_DAYS, null);
  if (days === undefined) return jsonError(400, "Choose a valid expiry.");

  const r = await sharingRpc(g.admin, "sharing_create_grant", {
    p_actor: g.caller.id, // from the verified session, never from the body
    p_kind: b.kind,
    p_ref: refId,
    p_key: refKey,
    p_user: userId,
    p_group: groupId,
    p_permission: permission,
    p_allow_copy: b.allowCopy === true,
    p_expires: days ? expiresIn(days) : null,
  });
  if (!r.ok) return r.response;
  return jsonOk({ id: r.data.id, updated: r.data.updated === true });
}
