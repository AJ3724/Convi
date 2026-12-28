import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PROFILE_COLUMNS, isMissingRelation, type Profile } from "@/lib/auth/roles";

export type Caller = {
  id: string;
  email: string;
  profile: Profile | null; // null when the migration hasn't been run
  migrationMissing: boolean;
};

// The signed-in user, verified with the Auth server, and their profile read with the
// service key. Roles never come from the JWT or user metadata.
export async function getCaller(): Promise<Caller | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("user_id", user.id)
    .maybeSingle();

  return {
    id: user.id,
    email: user.email ?? "",
    profile: (data as Profile | null) ?? null,
    migrationMissing: isMissingRelation(error),
  };
}

export const jsonError = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export const jsonOk = <T,>(body: T, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// State-changing requests must come from this site (blocks CSRF from other origins)
export function sameOrigin(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Guard =
  | { ok: true; caller: Caller & { profile: Profile }; admin: SupabaseClient }
  | { ok: false; response: NextResponse };

// Every admin endpoint starts with this: same origin, signed in, active super admin in the DB.
export async function requireSuperAdmin(request: NextRequest): Promise<Guard> {
  if (!sameOrigin(request)) return { ok: false, response: jsonError(403, "Cross-site request blocked.") };
  const caller = await getCaller();
  if (!caller) return { ok: false, response: jsonError(401, "Sign in first.") };
  if (caller.migrationMissing) {
    return {
      ok: false,
      response: jsonError(503, "Run the roles_and_accounts SQL migration in Supabase first."),
    };
  }
  const p = caller.profile;
  if (!p || p.disabled || p.role !== "super_admin") {
    return { ok: false, response: jsonError(403, "Not allowed.") };
  }
  return { ok: true, caller: { ...caller, profile: p }, admin: createAdminClient() };
}

// Signed in and active (any role)
export async function requireUser(request: NextRequest) {
  if (!sameOrigin(request)) return { ok: false as const, response: jsonError(403, "Cross-site request blocked.") };
  const caller = await getCaller();
  if (!caller) return { ok: false as const, response: jsonError(401, "Sign in first.") };
  if (caller.profile?.disabled) return { ok: false as const, response: jsonError(403, "This account is disabled.") };
  return { ok: true as const, caller, admin: createAdminClient() };
}

// Never put passwords in details.
export async function audit(
  admin: SupabaseClient,
  actorId: string,
  action: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
) {
  const { error } = await admin
    .from("admin_audit_log")
    .insert({ actor_id: actorId, action, target_id: targetId, details });
  if (error) console.error("audit log write failed:", action, error.message);
}

export async function readJson<T>(request: NextRequest, maxBytes = 64 * 1024): Promise<T | null> {
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > maxBytes) return null;
  try {
    const text = await request.text();
    if (text.length > maxBytes) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
