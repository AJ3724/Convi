import { type NextRequest } from "next/server";
import { EMAIL_RE, audit, jsonError, jsonOk, readJson, requireSuperAdmin } from "@/lib/auth/server";
import { PROFILE_COLUMNS, isRole, type Account, type Profile } from "@/lib/auth/roles";
import { checkPassword, generatePassword } from "@/lib/auth/password";

export const dynamic = "force-dynamic";

// List every account
export async function GET(request: NextRequest) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;

  const [{ data: profiles, error }, users] = await Promise.all([
    g.admin.from("profiles").select(PROFILE_COLUMNS).order("created_at"),
    g.admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (error) return jsonError(500, error.message);

  const lastSeen = new Map(
    (users.data?.users ?? []).map((u) => [u.id, u.last_sign_in_at ?? null] as const)
  );
  const accounts: Account[] = ((profiles ?? []) as Profile[]).map((p) => ({
    ...p,
    last_sign_in_at: lastSeen.get(p.user_id) ?? null,
  }));
  return jsonOk({ accounts, me: g.caller.id });
}

type CreateBody = {
  email?: unknown;
  displayName?: unknown;
  role?: unknown;
  password?: unknown; // typed by the super admin; omitted = generate one
  mustChange?: unknown;
};

// Create an account
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;

  const b = await readJson<CreateBody>(request);
  if (!b) return jsonError(400, "Invalid request.");
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  const displayName = typeof b.displayName === "string" ? b.displayName.trim().slice(0, 80) : "";
  const role = isRole(b.role) ? b.role : "user";
  const typed = typeof b.password === "string" && b.password !== "" ? b.password : null;
  const mustChange = b.mustChange !== false;

  if (!EMAIL_RE.test(email) || email.length > 254) return jsonError(400, "Enter a valid email.");
  if (!displayName) return jsonError(400, "Enter a name.");
  if (typed) {
    const err = checkPassword(typed, email);
    if (err) return jsonError(400, err);
  }
  const password = typed ?? generatePassword();

  const { data, error } = await g.admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  });
  if (error || !data.user) {
    const taken = /already|registered|exists/i.test(error?.message ?? "");
    return jsonError(taken ? 409 : 400, taken ? "An account with that email already exists." : error?.message ?? "Could not create the account.");
  }

  const id = data.user.id;
  // The trigger created the profile; upsert in case the trigger is missing
  const { error: pErr } = await g.admin.from("profiles").upsert({
    user_id: id,
    email,
    display_name: displayName,
    role,
    must_change_password: mustChange,
    created_by: g.caller.id,
  });
  if (pErr) {
    await g.admin.auth.admin.deleteUser(id);
    return jsonError(500, `Could not save the profile: ${pErr.message}`);
  }

  await audit(g.admin, g.caller.id, "account.create", id, {
    email,
    display_name: displayName,
    role,
    password: typed ? "typed" : "generated",
    must_change_password: mustChange,
  });

  // A generated password is returned once and never stored or logged
  return jsonOk({ id, ...(typed ? {} : { tempPassword: password }) }, 201);
}
