import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { TOKEN_RE } from "@/lib/sharing/kinds";
import { hashToken, requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

const NEUTRAL = "This invitation isn't valid or has expired.";

// Preview, accept or decline an invitation. The token travels in the body (not the URL of
// this API) and is only ever hashed. Every invalid, expired, revoked, used-up or
// wrong-account token gets the same answer; failed tokens count towards a rate limit.
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ token?: unknown; invitationId?: unknown; action?: unknown }>(request, 2048);
  const action = b?.action;
  if (action !== "preview" && action !== "accept" && action !== "decline") return jsonError(400, "Invalid request.");

  let hash: string | null = null;
  let id: string | null = null;
  if (typeof b?.token === "string") {
    if (!TOKEN_RE.test(b.token)) return jsonError(404, NEUTRAL);
    hash = hashToken(b.token);
  } else if (typeof b?.invitationId === "string" && UUID_RE.test(b.invitationId)) {
    id = b.invitationId; // only works for invitations locked to this account's email
  } else {
    return jsonError(404, NEUTRAL);
  }

  const r =
    action === "preview"
      ? await sharingRpc(g.admin, "sharing_preview", { p_actor: g.caller.id, p_hash: hash, p_id: id })
      : await sharingRpc(g.admin, "sharing_respond", {
          p_actor: g.caller.id,
          p_hash: hash,
          p_id: id,
          p_accept: action === "accept",
        });
  if (!r.ok) return r.response;
  return jsonOk(r.data);
}
