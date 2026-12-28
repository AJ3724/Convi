import { type NextRequest } from "next/server";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { audit, jsonError, jsonOk, readJson, requireUser } from "@/lib/auth/server";
import { checkPassword } from "@/lib/auth/password";
import { ACCESS_COOKIE } from "@/lib/auth/accessCookie";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Body = { current?: unknown; next?: unknown; signOutOthers?: unknown; keep?: unknown };

// Change my own password
export async function POST(request: NextRequest) {
  const g = await requireUser(request);
  if (!g.ok) return g.response;
  const { caller, admin } = g;

  const b = await readJson<Body>(request);

  // Keep the password the administrator set: only clears the "must change" flag
  if (b?.keep === true) {
    if (!caller.profile?.must_change_password) return jsonError(400, "Nothing to confirm.");
    const { error: kErr } = await admin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("user_id", caller.id);
    if (kErr) return jsonError(500, kErr.message);
    await audit(admin, caller.id, "self.password_kept", caller.id, {});
    (await cookies()).delete(ACCESS_COOKIE);
    return jsonOk({ changed: false });
  }

  const next = typeof b?.next === "string" ? b.next : "";
  const current = typeof b?.current === "string" ? b.current : "";
  const err = checkPassword(next, caller.email);
  if (err) return jsonError(400, err);

  // After a temporary password the user just signed in with it, so it isn't asked again
  const forced = Boolean(caller.profile?.must_change_password);
  if (!forced) {
    if (!current) return jsonError(400, "Enter your current password.");
    if (current === next) return jsonError(400, "Choose a password different from the current one.");
    // Check the current password with a throwaway client that keeps no session
    const probe = createPlainClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { error } = await probe.auth.signInWithPassword({ email: caller.email, password: current });
    if (error) {
      return jsonError(
        /rate|too many/i.test(error.message) ? 429 : 400,
        /rate|too many/i.test(error.message)
          ? "Too many attempts. Wait a minute and try again."
          : "Your current password is incorrect."
      );
    }
    await probe.auth.signOut({ scope: "local" });
  }

  const { error } = await admin.auth.admin.updateUserById(caller.id, { password: next });
  if (error) return jsonError(400, error.message);

  if (caller.profile) {
    const { error: pErr } = await admin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("user_id", caller.id);
    if (pErr) return jsonError(500, pErr.message);
  }

  if (b?.signOutOthers === true) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "others" });
  }

  await audit(admin, caller.id, "self.password_change", caller.id, { forced });

  // make the proxy re-read the profile on the next request
  (await cookies()).delete(ACCESS_COOKIE);
  return jsonOk({ changed: true });
}
