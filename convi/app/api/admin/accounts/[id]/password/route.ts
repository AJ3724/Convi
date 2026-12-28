import { type NextRequest } from "next/server";
import { UUID_RE, audit, jsonError, jsonOk, readJson, requireSuperAdmin } from "@/lib/auth/server";
import { checkPassword, generatePassword } from "@/lib/auth/password";
import { loadProfile, revokeSessions } from "@/lib/auth/adminOps";

export const dynamic = "force-dynamic";

type Body = { password?: unknown; mustChange?: unknown };

// Set a new password, or generate a temporary one (returned once, never stored or logged)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid account id.");
  if (id === g.caller.id) return jsonError(400, "Use Change my password for your own account.");

  const target = await loadProfile(g.admin, id);
  if (!target) return jsonError(404, "Account not found.");
  if (target.role === "super_admin") {
    return jsonError(403, "Another super admin's password can't be reset. Demote them first.");
  }

  const b = await readJson<Body>(request);
  if (!b) return jsonError(400, "Invalid request.");
  const typed = typeof b.password === "string" && b.password !== "" ? b.password : null;
  const mustChange = b.mustChange !== false;
  if (typed) {
    const err = checkPassword(typed, target.email);
    if (err) return jsonError(400, err);
  }
  const password = typed ?? generatePassword();

  const { error } = await g.admin.auth.admin.updateUserById(id, { password });
  if (error) return jsonError(400, error.message);

  const { error: pErr } = await g.admin
    .from("profiles")
    .update({ must_change_password: mustChange })
    .eq("user_id", id);
  if (pErr) return jsonError(500, pErr.message);

  await revokeSessions(g.admin, id);
  await audit(g.admin, g.caller.id, "account.password_reset", id, {
    email: target.email,
    method: typed ? "typed" : "generated",
    must_change_password: mustChange,
  });

  return jsonOk(typed ? { reset: true } : { reset: true, tempPassword: password });
}
