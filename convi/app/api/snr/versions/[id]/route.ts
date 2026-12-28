import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Restore one of my item's earlier versions (the current one is kept in the history)
export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid version.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ expectedHash?: unknown }>(request, 1024);
  if (typeof b?.expectedHash !== "string" || b.expectedHash.length > 64) return jsonError(400, "Invalid request.");
  const r = await snrRpc(g.admin, "snr_restore", { p_actor: g.caller.id, p_version: id, p_expected: b.expectedHash });
  return r.ok ? jsonOk({ kind: r.data.kind, itemId: r.data.item_id }) : r.response;
}
