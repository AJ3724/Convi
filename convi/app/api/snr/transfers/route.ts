import { type NextRequest } from "next/server";
import { UUID_RE, jsonError, jsonOk, readJson } from "@/lib/auth/server";
import { requireSharer } from "@/lib/sharing/server";
import { isKind, type Kind } from "@/lib/snr/kinds";
import { notify, senderName, snrMessage, snrRpc } from "@/lib/snr/server";

export const dynamic = "force-dynamic";

// Send one or more of my items to one person I'm connected with
export async function POST(request: NextRequest) {
  const g = await requireSharer(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ to?: unknown; items?: unknown; message?: unknown }>(request, 8192);
  if (!b || typeof b.to !== "string" || !UUID_RE.test(b.to)) return jsonError(400, "Choose a person.");
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20) return jsonError(400, "Choose 1 to 20 items.");
  const items: { kind: Kind; id: string; title: string }[] = [];
  for (const it of b.items as unknown[]) {
    const x = it as { kind?: unknown; id?: unknown; title?: unknown };
    if (!isKind(x?.kind) || typeof x.id !== "string" || !UUID_RE.test(x.id)) return jsonError(400, "Invalid item.");
    items.push({ kind: x.kind, id: x.id, title: typeof x.title === "string" ? x.title.slice(0, 200) : "" });
  }
  if (b.message !== undefined && b.message !== null && (typeof b.message !== "string" || b.message.length > 500)) {
    return jsonError(400, "Keep the message under 500 characters.");
  }
  const message = typeof b.message === "string" ? b.message : null;

  const sent: string[] = [];
  const failed: { id: string; error: string }[] = [];
  let push = false;
  for (const it of items) {
    const r = await snrRpc(g.admin, "snr_send", {
      p_actor: g.caller.id,
      p_to: b.to,
      p_kind: it.kind,
      p_item: it.id,
      p_message: message,
    });
    if (r.ok) {
      sent.push(String(r.data.id));
      push = push || r.data.push === true;
    } else {
      if (r.code === "migration" || r.code === "error") return r.response;
      failed.push({ id: it.id, error: snrMessage(r.code) });
    }
  }
  if (sent.length === 0) return jsonError(400, failed[0]?.error ?? "Nothing was sent.");
  if (push) {
    const first = items.find((i) => !failed.some((f) => f.id === i.id))!;
    const title = sent.length > 1 ? `${first.title || "an item"} and ${sent.length - 1} more` : first.title || "an item";
    await notify(g.admin, b.to, "transfer", senderName(g.caller), first.kind, title);
  }
  return jsonOk({ sent: sent.length, failed });
}
