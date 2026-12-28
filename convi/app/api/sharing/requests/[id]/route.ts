import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// The owner approves or declines; the person who asked can cancel.
// Body: {action: "approve", scope?: "everyone"|"only"} | {action: "decline"} | {action: "cancel"}
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid request.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ action?: unknown; scope?: unknown }>(request, 1024);
  const action = b?.action;
  if (action === "cancel") {
    const r = await sharingRpc(g.admin, "sharing_cancel_request", { p_actor: g.caller.id, p_request: id });
    return r.ok ? jsonOk({ ok: true }) : r.response;
  }
  if (action !== "approve" && action !== "decline") return jsonError(400, "Invalid request.");
  const scope = b?.scope === "everyone" || b?.scope === "only" ? b.scope : null;
  const r = await sharingRpc(g.admin, "sharing_answer_request", {
    p_actor: g.caller.id,
    p_request: id,
    p_approve: action === "approve",
    p_scope: scope,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
