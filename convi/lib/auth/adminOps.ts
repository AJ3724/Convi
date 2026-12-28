import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFILE_COLUMNS, type Profile } from "@/lib/auth/roles";

export const FOREVER = "876000h"; // ~100 years: Supabase's way to block sign-in

export async function loadProfile(admin: SupabaseClient, id: string): Promise<Profile | null> {
  const { data } = await admin.from("profiles").select(PROFILE_COLUMNS).eq("user_id", id).maybeSingle();
  return (data as Profile | null) ?? null;
}

// Number of active super admins other than `exceptId`
export async function otherActiveSuperAdmins(admin: SupabaseClient, exceptId: string) {
  const { count } = await admin
    .from("profiles")
    .select("user_id", { count: "exact", head: true })
    .eq("role", "super_admin")
    .eq("disabled", false)
    .neq("user_id", exceptId);
  return count ?? 0;
}

// Sign the user out on every device. Their ban / password change still applies if this fails.
export async function revokeSessions(admin: SupabaseClient, id: string) {
  const { error } = await admin.rpc("admin_revoke_sessions", { target: id });
  if (error) console.error("revoke sessions failed:", error.message);
  await admin
    .from("act_as_sessions")
    .update({ ended_at: new Date().toISOString() })
    .eq("target_id", id)
    .is("ended_at", null);
}

// Postgres "raise exception" from the last-super-admin trigger
export const isLastSuperAdminError = (m: string) => /at least one active super admin/i.test(m);
