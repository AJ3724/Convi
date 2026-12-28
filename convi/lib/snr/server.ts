import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jsonError, type Caller } from "@/lib/auth/server";
import { isMissingRelation } from "@/lib/auth/roles";
import { pushToUser } from "@/lib/push";
import { KIND_LABEL, SNR_MIGRATION_MSG, type Kind } from "@/lib/snr/kinds";
import { DISTRICTS } from "@/lib/areas";
import { findCadaster, type CustomCadaster } from "@/lib/areaSearch";

const MESSAGES: Record<string, [number, string]> = {
  forbidden: [403, "You can't do that."],
  not_found: [404, "That no longer exists."],
  not_pending: [409, "This was already answered or withdrawn."],
  expired: [410, "This has expired."],
  // one neutral answer for: not connected, not receiving, blocked, disabled, inbox full
  cannot_send: [400, "This person can't receive this right now."],
  unavailable: [409, "This is paused: one of the two accounts isn't available right now."],
  already_sent: [409, "You already sent this to them. Wait for their answer, or withdraw it."],
  already_linked: [409, "You're already linked with them on this item. Use “Send my changes” instead."],
  too_many_pending: [429, "You have 30 things waiting for an answer. Withdraw some, or wait."],
  too_many_today: [429, "That's the limit for today. Try again tomorrow."],
  no_changes: [400, "Nothing has changed since your last exchange."],
  stale: [409, "This item changed since you opened this screen (maybe in another tab). Reload and check again."],
  unlinked: [409, "These copies are no longer linked."],
  nothing_selected: [400, "Choose at least one change."],
  bad_snapshot: [400, "The content isn't valid, so nothing was changed."],
  bad_kind: [400, "That can't be sent yet: run supabase/migrations/20270104090000_send_and_review_containers.sql in Supabase."],
  bad_note: [400, "That note is too long."],
  bad_request: [400, "Invalid request."],
};

export type SnrResult = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; response: ReturnType<typeof jsonError> };

// Calls one of the service-role snr_* functions and maps its {ok, code} answer
export async function snrRpc(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<SnrResult> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    if (isMissingRelation(error)) return { ok: false, code: "migration", response: jsonError(503, SNR_MIGRATION_MSG) };
    console.error(`${fn} failed:`, error.message);
    return { ok: false, code: "error", response: jsonError(500, "Something went wrong. Try again.") };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok !== true) {
    const code = typeof r.code === "string" ? r.code : "forbidden";
    const [status, msg] = MESSAGES[code] ?? [400, "That didn't work."];
    return { ok: false, code, response: jsonError(status, msg) };
  }
  return { ok: true, data: r };
}

export const snrMessage = (code: string) => MESSAGES[code]?.[1] ?? "That didn't work.";


export const senderName = (c: Caller) => c.profile?.display_name?.trim() || "Someone";

// A push to the recipient only (they opted in for this type and haven't muted the sender:
// the database decided that and returned push: true). Failures never fail the request.
export async function notify(
  admin: SupabaseClient,
  to: string,
  type: "transfer" | "proposal",
  from: string,
  kind: Kind,
  title: string
) {
  try {
    await pushToUser(admin, to, {
      title: type === "transfer" ? `📨 ${from} sent you something` : `✏️ ${from} sent you changes`,
      body: `${KIND_LABEL[kind]}: ${title}`.slice(0, 140),
      url: "/sharing?tab=received",
    });
  } catch (e) {
    console.error("push failed:", e instanceof Error ? e.message : e);
  }
}


// The shared cadaster list (for the usual spelling when applying places)
export async function sharedCadasters(admin: SupabaseClient): Promise<CustomCadaster[]> {
  const { data, error } = await admin.from("shared_cadasters").select("id, district, name").limit(5000);
  if (error) return []; // before the cadaster migration: the built-in list only
  return (data ?? []) as CustomCadaster[];
}

// Places that came in with a cadaster the list doesn't know yet add it to the shared list
export async function addNewCadasters(
  admin: SupabaseClient,
  actor: string,
  pairs: { district?: unknown; cadaster?: unknown }[],
  known?: CustomCadaster[]
) {
  const list = known ?? (await sharedCadasters(admin));
  const done = new Set<string>();
  for (const p of pairs.slice(0, 50)) {
    const d = typeof p.district === "string" ? p.district : "";
    const c = typeof p.cadaster === "string" ? p.cadaster.trim() : "";
    const key = `${d}|${c.toLowerCase()}`;
    if (!c || !DISTRICTS.includes(d) || done.has(key) || findCadaster(d, c, list)) continue;
    done.add(key);
    const { error } = await admin.rpc("cadaster_add", { p_actor: actor, p_district: d, p_name: c });
    if (error) {
      console.warn("cadaster_add:", error.message);
      return;
    }
  }
}
