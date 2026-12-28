import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jsonError, requireUser, type Caller } from "@/lib/auth/server";
import { ACT_AS_COOKIE } from "@/lib/auth/actAs";
import { isMissingRelation } from "@/lib/auth/roles";
import { SHARING_MIGRATION_MSG } from "@/lib/sharing/kinds";

type Guard =
  | { ok: true; caller: Caller; admin: SupabaseClient }
  | { ok: false; response: ReturnType<typeof jsonError> };

// Every sharing write starts here: same origin, signed in, active, and NOT in "Open as user"
// mode (sharing is the owner's own decision, so an administrator can't make it for them).
export async function requireSharer(request: NextRequest): Promise<Guard> {
  const g = await requireUser(request);
  if (!g.ok) return g;
  if (g.caller.migrationMissing || !g.caller.profile) {
    return { ok: false, response: jsonError(503, "Run the roles_and_accounts SQL migration in Supabase first.") };
  }
  if ((await cookies()).get(ACT_AS_COOKIE)?.value) {
    return { ok: false, response: jsonError(403, "Exit \"Open as user\" to manage sharing.") };
  }
  return g;
}

const MESSAGES: Record<string, [number, string]> = {
  forbidden: [403, "You can't do that."],
  not_found: [404, "That share no longer exists."],
  not_owner: [403, "You can only share your own things."],
  not_member: [400, "That person isn't a member of this group."],
  not_connected: [400, "You can only share directly with people you're connected to. Send them an invitation link instead."],
  bad_kind: [400, "That can't be shared."],
  bad_permission: [400, "That permission isn't available for this item."],
  no_copy: [400, "Contacts and emails can't be offered for copying."],
  bad_expiry: [400, "Choose a valid expiry."],
  bad_recipient: [400, "Choose a person or a group."],
  bad_name: [400, "Use a name of 1 to 60 characters."],
  bad_role: [400, "Invalid role."],
  bad_email: [400, "Enter a valid email address, or leave it empty."],
  bad_uses: [400, "Uses must be between 1 and 50."],
  bad_type: [400, "Invalid invitation type."],
  no_items: [400, "Pick at least one thing to share."],
  too_many_items: [400, "An invitation can share at most 30 things."],
  too_many_groups: [400, "You can own at most 20 groups."],
  too_many_grants: [400, "You have reached the limit of 300 active shares."],
  too_many_invitations: [400, "You have 20 pending invitations. Revoke some first."],
  owner_cannot_leave: [400, "Transfer the group to another member first, or delete it."],
  same_user: [400, "Choose another member."],
  not_pending: [400, "This invitation is no longer pending."],
  // the same neutral answer for every invalid, expired, revoked, used or wrong-account link
  invalid: [404, "This invitation isn't valid or has expired."],
  own: [400, "This is your own invitation. Send the link to the person you want to invite."],
  member: [400, "You're already a member of this group."],
  rate: [429, "Too many attempts. Wait 15 minutes and try again."],
  full: [400, "This group is full (50 members)."],
};

export type RpcResult = { ok: true; data: Record<string, unknown> } | { ok: false; response: ReturnType<typeof jsonError> };

// Calls one of the service-role sharing_* functions and maps its {ok, code} answer
export async function sharingRpc(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) {
    if (isMissingRelation(error)) return { ok: false, response: jsonError(503, SHARING_MIGRATION_MSG) };
    console.error(`${fn} failed:`, error.message);
    return { ok: false, response: jsonError(500, "Something went wrong. Try again.") };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.ok !== true) {
    const code = typeof r.code === "string" ? r.code : "forbidden";
    const [status, msg] = MESSAGES[code] ?? [400, "That didn't work."];
    return { ok: false, response: jsonError(status, msg) };
  }
  return { ok: true, data: r };
}

// A new invitation token: shown once; only its SHA-256 is stored
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

// Where invitation links point. A deployment-specific *.vercel.app address is protected by
// Vercel (visitors get the Vercel login), so links always use the production address:
// NEXT_PUBLIC_APP_URL if set, else Vercel's production domain, else the current site (local dev).
export function appOrigin(request: NextRequest) {
  const set = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (set && /^https?:\/\/[^/]+/.test(set)) return set.replace(/\/+$/, "");
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod) return `https://${prod.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return request.nextUrl.origin;
}

export const expiresIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export function parseDays(v: unknown, allowed: readonly number[], fallback: number | null): number | null | undefined {
  if (v === undefined) return fallback;
  if (v === null) return null;
  return typeof v === "number" && allowed.includes(v) ? v : undefined;
}
