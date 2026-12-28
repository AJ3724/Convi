import { type NextRequest } from "next/server";
import { EMAIL_RE, UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { EDIT_KINDS, REF_KINDS, SENSITIVE_KINDS, isShareKind } from "@/lib/sharing/kinds";
import { appOrigin, expiresIn, newToken, parseDays, requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

const INVITE_DAYS = [1, 7, 30] as const;

type Item = { kind?: unknown; refId?: unknown; refKey?: unknown; permission?: unknown; allowCopy?: unknown };
type Body = {
  type?: unknown;
  groupId?: unknown;
  email?: unknown;
  maxUses?: unknown;
  expiresDays?: unknown;
  items?: unknown;
};

// Create an invitation link. The raw token is returned once and never stored.
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<Body>(request);
  if (!b || (b.type !== "direct" && b.type !== "group")) return jsonError(400, "Invalid invitation type.");

  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) return jsonError(400, "Enter a valid email address, or leave it empty.");
  const days = parseDays(b.expiresDays, INVITE_DAYS, 7);
  if (!days) return jsonError(400, "Choose a valid expiry.");

  let groupId: string | null = null;
  let maxUses: number | null = 1;
  let items: Record<string, unknown>[] | null = null;

  if (b.type === "group") {
    groupId = typeof b.groupId === "string" && UUID_RE.test(b.groupId) ? b.groupId : null;
    if (!groupId) return jsonError(400, "Choose a group.");
    maxUses =
      b.maxUses === null || b.maxUses === undefined
        ? null
        : typeof b.maxUses === "number" && Number.isInteger(b.maxUses) && b.maxUses >= 1 && b.maxUses <= 50
          ? b.maxUses
          : -1;
    if (maxUses === -1) return jsonError(400, "Uses must be between 1 and 50.");
  } else {
    if (!Array.isArray(b.items) || b.items.length === 0) return jsonError(400, "Pick at least one thing to share.");
    if (b.items.length > 30) return jsonError(400, "An invitation can share at most 30 things.");
    items = [];
    for (const raw of b.items as Item[]) {
      if (!raw || !isShareKind(raw.kind)) return jsonError(400, "That can't be shared.");
      const kind = raw.kind;
      const refId = REF_KINDS.includes(kind) && typeof raw.refId === "string" && UUID_RE.test(raw.refId) ? raw.refId : null;
      if (REF_KINDS.includes(kind) && !refId) return jsonError(400, "Invalid item.");
      const refKey = kind === "district" && typeof raw.refKey === "string" ? raw.refKey.trim().slice(0, 80) : null;
      if (kind === "district" && !refKey) return jsonError(400, "Invalid district.");
      items.push({
        kind,
        ref_id: refId,
        ref_key: refKey,
        permission: raw.permission === "edit" && EDIT_KINDS.includes(kind) ? "edit" : "view",
        allow_copy: raw.allowCopy === true && !SENSITIVE_KINDS.includes(kind),
      });
    }
  }

  const { token, hash } = newToken();
  const r = await sharingRpc(g.admin, "sharing_create_invitation", {
    p_actor: g.caller.id,
    p_hash: hash,
    p_type: b.type,
    p_group: groupId,
    p_email: email || null,
    p_max_uses: maxUses,
    p_expires: expiresIn(days),
    p_items: items,
  });
  if (!r.ok) return r.response;
  // the only time the token leaves the server
  return jsonOk({ id: r.data.id, url: `${appOrigin(request)}/invite/${token}` });
}
