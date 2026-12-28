import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer, sharingRpc } from "@/lib/sharing/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Rename (owner only)
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid group.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ name?: unknown }>(request, 4096);
  if (typeof b?.name !== "string") return jsonError(400, "Use a name of 1 to 60 characters.");
  const r = await sharingRpc(g.admin, "sharing_rename_group", { p_actor: g.caller.id, p_group: id, p_name: b.name });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}

// Delete (owner only): members, the group's shares and its links go with it
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid group.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const r = await sharingRpc(g.admin, "sharing_delete_group", { p_actor: g.caller.id, p_group: id });
  return r.ok ? jsonOk({ ok: true }) : r.response;
}
