import { type NextRequest } from "next/server";
import { jsonOk } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

// I've seen the answers to my proposals (clears them from the badge)
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await snrRpc(g.admin, "snr_mark_seen", { p_actor: g.caller.id });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
