import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jsonError } from "@/lib/auth/server";
import { isMissingRelation } from "@/lib/auth/roles";

export const CADASTER_MIGRATION_MSG = "Run supabase/migrations/20270102090000_shared_cadasters.sql in Supabase first.";

const MESSAGES: Record<string, [number, string]> = {
  forbidden: [403, "Only the super admin can change shared cadasters."],
  bad_name: [400, "Use a name of 1 to 80 characters."],
  not_found: [404, "That cadaster no longer exists."],
  too_many: [429, "You added 30 cadasters today. Try again tomorrow."],
};

export async function cadasterRpc(
  admin: SupabaseClient,
  fn: string,
  args: Record<string, unknown>
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: ReturnType<typeof jsonError> }> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    if (isMissingRelation(error)) return { ok: false, response: jsonError(503, CADASTER_MIGRATION_MSG) };
    console.error(`${fn} failed:`, error.message);
    return { ok: false, response: jsonError(500, "Something went wrong. Try again.") };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok !== true) {
    const [status, msg] = MESSAGES[typeof r.code === "string" ? r.code : "forbidden"] ?? [400, "That didn't work."];
    return { ok: false, response: jsonError(status, msg) };
  }
  return { ok: true, data: r };
}
