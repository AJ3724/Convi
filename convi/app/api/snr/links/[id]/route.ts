import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Unlink: both copies stay, as plain independent items
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid link.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await snrRpc(g.admin, "snr_unlink", { p_actor: g.caller.id, p_link: id });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
