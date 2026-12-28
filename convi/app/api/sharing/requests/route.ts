import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { isSection } from "@/lib/sharing/kinds";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

// Ask someone for one section, through a group we share or our direct connection
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ ownerId?: unknown; groupId?: unknown; section?: unknown; note?: unknown }>(request, 4096);
  if (!b || typeof b.ownerId !== "string" || !UUID_RE.test(b.ownerId) || !isSection(b.section)) {
    return jsonError(400, "Invalid request.");
  }
  const groupId = typeof b.groupId === "string" && UUID_RE.test(b.groupId) ? b.groupId : null;
  if (b.groupId != null && !groupId) return jsonError(400, "Invalid group.");
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : null;
  const r = await sharingRpc(g.admin, "sharing_request_access", {
    p_actor: g.caller.id,
    p_owner: b.ownerId,
    p_group: groupId,
    p_section: b.section,
    p_note: note || null,
  });
  return r.ok ? jsonOk({ ok: true, id: r.data.id }) : r.response;
}
