import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { isKind } from "@/lib/snr/kinds";
import { notify, senderName, snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

// "Send my changes": my current version of a linked item goes to the other side for review.
// The version is built by the database from my item, never taken from the request.
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ linkId?: unknown; note?: unknown; kind?: unknown; title?: unknown }>(request, 4096);
  if (!b || typeof b.linkId !== "string" || !UUID_RE.test(b.linkId)) return jsonError(400, "Invalid item.");
  if (b.note !== undefined && b.note !== null && (typeof b.note !== "string" || b.note.length > 500)) {
    return jsonError(400, "Keep the note under 500 characters.");
  }
  const r = await snrRpc(g.admin, "snr_propose", {
    p_actor: g.caller.id,
    p_link: b.linkId,
    p_note: typeof b.note === "string" ? b.note : null,
  });
  if (!r.ok) return r.response;
  if (r.data.push === true && typeof r.data.to === "string" && isKind(b.kind)) {
    await notify(g.admin, r.data.to, "proposal", senderName(g.caller), b.kind,
      typeof b.title === "string" ? b.title.slice(0, 200) : "an item");
  }
  return jsonOk({ id: r.data.id });
}
