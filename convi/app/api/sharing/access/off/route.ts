import { type NextRequest } from "next/server";
import { jsonOk } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

// "Turn everything off": nobody sees anything of mine any more (groups and connections)
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_access_off_all", { p_actor: g.caller.id });
  return r.ok ? jsonOk({ ok: true, removed: r.data.removed }) : r.response;
}
