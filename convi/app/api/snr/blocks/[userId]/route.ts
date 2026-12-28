import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ userId: string }> };

// Mute (no push, no badge), block (they can't send me anything), or clear
export async function PUT(request: NextRequest, { params }: Ctx) {
  const { userId } = await params;
  if (!UUID_RE.test(userId)) return jsonError(400, "Invalid person.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ level?: unknown }>(request, 1024);
  if (!b || (b.level !== null && b.level !== "mute" && b.level !== "block")) return jsonError(400, "Invalid request.");
  const r = await snrRpc(g.admin, "snr_set_block", { p_actor: g.caller.id, p_other: userId, p_level: b.level });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
