import { type NextRequest } from "next/server";
import { jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ receive?: unknown; pushTransfers?: unknown; pushProposals?: unknown }>(request, 1024);
  if (!b || typeof b.receive !== "boolean" || typeof b.pushTransfers !== "boolean" || typeof b.pushProposals !== "boolean") {
    return jsonError(400, "Invalid request.");
  }
  const r = await snrRpc(g.admin, "snr_set_prefs", {
    p_actor: g.caller.id,
    p_receive: b.receive,
    p_push_transfers: b.pushTransfers,
    p_push_proposals: b.pushProposals,
  });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
