import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";
import { accessArgs } from "@/lib/sharing/accessArgs";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ peerId: string }> };

// What a connected person may see of MY data. Body: {action: "set"|"sections"|"options"|"off", ...}
export async function PUT(request: NextRequest, { params }: Ctx) {
  const { peerId } = await params;
  if (!UUID_RE.test(peerId)) return jsonError(400, "Invalid person.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const a = accessArgs("direct", await readJson<Record<string, unknown>>(request, 4096));
  if (!a) return jsonError(400, "Invalid request.");
  const r = await sharingRpc(g.admin, "sharing_direct_access", {
    p_actor: g.caller.id,
    p_peer: peerId,
    p_action: a.action,
    p_args: a.args,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}

// Disconnect: access ends in both directions
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { peerId } = await params;
  if (!UUID_RE.test(peerId)) return jsonError(400, "Invalid person.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_disconnect", { p_actor: g.caller.id, p_peer: peerId });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
