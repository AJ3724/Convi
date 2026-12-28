import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { isMissingRelation } from "@/lib/auth/roles";
import { requireSharer } from "@/lib/sharing/server";
import { SNR_MIGRATION_MSG, isKind } from "@/lib/snr/kinds";
import { diff, merge, type Snap } from "@/lib/snr/diff";
import { validateSnap } from "@/lib/snr/validate";
import { addNewCadasters, sharedCadasters, snrMessage, snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
type Review = {
  kind: string;
  status: string;
  incoming: boolean;
  base: Snap;
  proposed: Snap;
  current: Snap | null;
  current_hash: string | null;
};

// apply (all or selected changes) | reject (with an optional reason) | withdraw (sender)
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid proposal.");
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{
    action?: unknown;
    mode?: unknown;
    changes?: unknown;
    expectedHash?: unknown;
    reminders?: unknown;
    note?: unknown;
  }>(request, 512 * 1024);
  if (!b) return jsonError(400, "Invalid request.");

  if (b.action === "withdraw") {
    const r = await snrRpc(g.admin, "snr_withdraw_proposal", { p_actor: g.caller.id, p_proposal: id });
    return r.ok ? jsonOk({ ok: true }) : r.response;
  }
  if (b.action === "reject") {
    if (b.note !== undefined && b.note !== null && (typeof b.note !== "string" || b.note.length > 300)) {
      return jsonError(400, "Keep the reason under 300 characters.");
    }
    const r = await snrRpc(g.admin, "snr_reject", {
      p_actor: g.caller.id,
      p_proposal: id,
      p_note: typeof b.note === "string" ? b.note : null,
    });
    return r.ok ? jsonOk({ ok: true }) : r.response;
  }
  if (b.action !== "apply" || (b.mode !== "all" && b.mode !== "selected")) return jsonError(400, "Invalid request.");
  if (typeof b.expectedHash !== "string" || b.expectedHash.length > 64) return jsonError(400, "Invalid request.");

  // the versions come from the database, never from the request
  const { data, error } = await g.admin.rpc("snr_review_for", { p_actor: g.caller.id, p_proposal: id });
  if (error) {
    if (isMissingRelation(error)) return jsonError(503, SNR_MIGRATION_MSG);
    console.error("snr_review_for failed:", error.message);
    return jsonError(500, "Something went wrong. Try again.");
  }
  const rev = data as Review | null;
  if (!rev || !rev.incoming || !isKind(rev.kind) || !rev.current) return jsonError(404, snrMessage("not_found"));
  if (rev.status !== "pending") return jsonError(409, snrMessage(rev.status === "expired" ? "expired" : "not_pending"));
  if (rev.current_hash !== b.expectedHash) return jsonError(409, snrMessage("stale"));
  const kind = rev.kind;

  // Accept all = every change of the proposal, applied onto my version: what I added
  // myself since (places, pages, notes they never had) stays. Accept selected = the
  // chosen changes only. The new common version is the base with the same changes.
  const changes = diff(kind, rev.base, rev.proposed, rev.current);
  const ids = new Set(changes.map((c) => c.id));
  let chosen: Set<string>;
  if (b.mode === "all") {
    chosen = ids;
  } else {
    if (!Array.isArray(b.changes) || b.changes.length === 0) return jsonError(400, snrMessage("nothing_selected"));
    if (b.changes.length > 6000 || !b.changes.every((c) => typeof c === "string" && ids.has(c))) {
      return jsonError(409, snrMessage("stale"));
    }
    chosen = new Set(b.changes as string[]);
  }
  if (chosen.size === 0) return jsonError(400, snrMessage("no_changes"));
  const target = merge(kind, rev.current, rev.base, rev.proposed, chosen);
  const agreed = merge(kind, rev.base, rev.base, rev.proposed, chosen);
  const complete = changes.every((c) => chosen.has(c.id) || c.already);
  const applied = b.mode === "all" ? ["all"] : [...chosen];

  const cadasters = kind === "folder" || kind === "place" ? await sharedCadasters(g.admin) : [];
  const vt = validateSnap(kind, target, { cadasters, current: rev.current });
  if (!vt.ok) return jsonError(400, vt.error);
  const va = validateSnap(kind, agreed, { cadasters, current: rev.base });
  if (!va.ok) return jsonError(400, va.error);

  const r = await snrRpc(g.admin, "snr_apply", {
    p_actor: g.caller.id,
    p_proposal: id,
    p_expected: b.expectedHash,
    p_mode: "selected",
    p_applied: applied,
    p_merged: vt.snap,
    p_agreed: va.snap,
    p_complete: complete,
    p_arm: b.reminders === true,
  });
  if (!r.ok) return r.response;
  if (kind === "folder" || kind === "place") {
    const places = kind === "place" ? [vt.snap.fields] : vt.snap.children.places ?? [];
    await addNewCadasters(g.admin, g.caller.id, places, cadasters);
  }
  return jsonOk({ status: r.data.status, itemId: r.data.item_id, kind: r.data.kind });
}
