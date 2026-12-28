import { type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { UUID_RE, audit, getCaller, jsonError, jsonOk, readJson, requireSuperAdmin, sameOrigin } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ACT_AS_COOKIE, ACT_AS_MINUTES } from "@/lib/auth/actAs";
import { loadProfile } from "@/lib/auth/adminOps";

export const dynamic = "force-dynamic";

const cookieOpts = {
  httpOnly: false, // the browser client reads it to send the x-act-as header
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: ACT_AS_MINUTES * 60,
};

// Who am I acting as right now? (null when not acting or the session expired)
export async function GET() {
  const caller = await getCaller();
  const jar = await cookies();
  const target = jar.get(ACT_AS_COOKIE)?.value;
  if (!caller || !target || !UUID_RE.test(target) || caller.profile?.role !== "super_admin") {
    return jsonOk({ acting: null });
  }
  const admin = createAdminClient();
  const { data } = await admin
    .from("act_as_sessions")
    .select("id, expires_at")
    .eq("actor_id", caller.id)
    .eq("target_id", target)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) {
    jar.delete(ACT_AS_COOKIE);
    return jsonOk({ acting: null });
  }
  const p = await loadProfile(admin, target);
  return jsonOk({
    acting: p
      ? { id: p.user_id, email: p.email, name: p.display_name, expiresAt: data.expires_at }
      : null,
  });
}

// Start (or renew) acting as a user
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const b = await readJson<{ userId?: unknown }>(request);
  const id = typeof b?.userId === "string" ? b.userId : "";
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid account id.");
  if (id === g.caller.id) return jsonError(400, "That's your own account.");
  const target = await loadProfile(g.admin, id);
  if (!target) return jsonError(404, "Account not found.");

  const now = new Date();
  const expires = new Date(now.getTime() + ACT_AS_MINUTES * 60_000).toISOString();

  // end any other open session of mine, then open this one
  await g.admin
    .from("act_as_sessions")
    .update({ ended_at: now.toISOString() })
    .eq("actor_id", g.caller.id)
    .is("ended_at", null);
  const { error } = await g.admin
    .from("act_as_sessions")
    .insert({ actor_id: g.caller.id, target_id: id, expires_at: expires });
  if (error) return jsonError(500, error.message);

  await audit(g.admin, g.caller.id, "act_as.start", id, { email: target.email });
  (await cookies()).set(ACT_AS_COOKIE, id, cookieOpts);
  return jsonOk({ acting: { id, email: target.email, name: target.display_name, expiresAt: expires } });
}

// Stop acting
export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request blocked.");
  const jar = await cookies();
  const target = jar.get(ACT_AS_COOKIE)?.value ?? null;
  jar.delete(ACT_AS_COOKIE);
  const caller = await getCaller();
  if (caller && caller.profile?.role === "super_admin") {
    const admin = createAdminClient();
    const { data } = await admin
      .from("act_as_sessions")
      .update({ ended_at: new Date().toISOString() })
      .eq("actor_id", caller.id)
      .is("ended_at", null)
      .select("target_id");
    for (const r of (data ?? []) as { target_id: string }[]) {
      await audit(admin, caller.id, "act_as.end", r.target_id, {});
    }
    if (!data?.length && target) await audit(admin, caller.id, "act_as.end", target, { note: "already expired" });
  }
  return jsonOk({ acting: null });
}
