import { type NextRequest } from "next/server";
import {
  EMAIL_RE,
  UUID_RE,
  audit,
  jsonError,
  jsonOk,
  readJson,
  requireSuperAdmin,
} from "@/lib/auth/server";
import { isRole, type Profile } from "@/lib/auth/roles";
import {
  FOREVER,
  isLastSuperAdminError,
  loadProfile,
  otherActiveSuperAdmins,
  revokeSessions,
} from "@/lib/auth/adminOps";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type PatchBody = {
  displayName?: unknown;
  email?: unknown;
  role?: unknown;
  disabled?: unknown;
};

// Edit name, email, role, or disable / enable
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid account id.");

  const target = await loadProfile(g.admin, id);
  if (!target) return jsonError(404, "Account not found.");
  const b = await readJson<PatchBody>(request);
  if (!b) return jsonError(400, "Invalid request.");
  const self = id === g.caller.id;

  const changes: Partial<Profile> = {};
  const before: Partial<Profile> = {};

  if (b.displayName !== undefined) {
    const name = typeof b.displayName === "string" ? b.displayName.trim().slice(0, 80) : "";
    if (!name) return jsonError(400, "Enter a name.");
    if (name !== target.display_name) {
      changes.display_name = name;
      before.display_name = target.display_name;
    }
  }

  let newEmail: string | null = null;
  if (b.email !== undefined) {
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email) || email.length > 254) return jsonError(400, "Enter a valid email.");
    if (email !== target.email.toLowerCase()) {
      newEmail = email;
      changes.email = email;
      before.email = target.email;
    }
  }

  if (b.role !== undefined) {
    if (!isRole(b.role)) return jsonError(400, "Unknown role.");
    if (b.role !== target.role) {
      if (self) return jsonError(400, "You can't change your own role. Promote someone else first.");
      if (target.role === "super_admin" && (await otherActiveSuperAdmins(g.admin, id)) === 0) {
        return jsonError(400, "This is the last super admin.");
      }
      changes.role = b.role;
      before.role = target.role;
    }
  }

  if (b.disabled !== undefined) {
    if (typeof b.disabled !== "boolean") return jsonError(400, "Invalid request.");
    if (b.disabled !== target.disabled) {
      if (self && b.disabled) return jsonError(400, "You can't disable your own account.");
      if (
        b.disabled &&
        target.role === "super_admin" &&
        (await otherActiveSuperAdmins(g.admin, id)) === 0
      ) {
        return jsonError(400, "This is the last super admin.");
      }
      changes.disabled = b.disabled;
      before.disabled = target.disabled;
    }
  }

  if (Object.keys(changes).length === 0) return jsonOk({ changed: false });

  // Auth first (email, ban), then the profile
  const authUpdate: { email?: string; email_confirm?: boolean; ban_duration?: string; user_metadata?: object } = {};
  if (newEmail) {
    authUpdate.email = newEmail;
    authUpdate.email_confirm = true;
  }
  if (changes.disabled !== undefined) authUpdate.ban_duration = changes.disabled ? FOREVER : "none";
  if (changes.display_name) authUpdate.user_metadata = { display_name: changes.display_name };

  if (Object.keys(authUpdate).length > 0) {
    const { error } = await g.admin.auth.admin.updateUserById(id, authUpdate);
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      return jsonError(taken ? 409 : 400, taken ? "Another account already uses that email." : error.message);
    }
  }

  const { error } = await g.admin.from("profiles").update(changes).eq("user_id", id);
  if (error) {
    // undo the ban change so auth and profile stay in step
    if (authUpdate.ban_duration) {
      await g.admin.auth.admin.updateUserById(id, {
        ban_duration: target.disabled ? FOREVER : "none",
      });
    }
    return jsonError(400, isLastSuperAdminError(error.message) ? "This is the last super admin." : error.message);
  }

  if (changes.disabled) await revokeSessions(g.admin, id);

  const action =
    changes.disabled === true
      ? "account.disable"
      : changes.disabled === false
      ? "account.enable"
      : changes.role
      ? changes.role === "super_admin"
        ? "account.promote"
        : "account.demote"
      : "account.edit";
  await audit(g.admin, g.caller.id, action, id, { email: target.email, before, after: changes });

  return jsonOk({ changed: true });
}

type DeleteBody = { confirm?: unknown };

// Delete the account and ALL of its data
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid account id.");
  if (id === g.caller.id) return jsonError(400, "You can't delete your own account.");

  const target = await loadProfile(g.admin, id);
  if (!target) return jsonError(404, "Account not found.");
  const b = await readJson<DeleteBody>(request);
  if (typeof b?.confirm !== "string" || b.confirm.trim().toLowerCase() !== target.email.toLowerCase()) {
    return jsonError(400, "Type the account's email exactly to confirm.");
  }
  if (target.role === "super_admin" && (await otherActiveSuperAdmins(g.admin, id)) === 0) {
    return jsonError(400, "This is the last super admin.");
  }

  // Block sign-in first, so nothing new is written while deleting
  await g.admin.auth.admin.updateUserById(id, { ban_duration: FOREVER });
  await revokeSessions(g.admin, id);

  const { error: dErr } = await g.admin.rpc("admin_delete_user_data", { target: id });
  if (dErr) return jsonError(500, `Could not delete the data: ${dErr.message}. The account is now blocked from signing in.`);

  const { error } = await g.admin.auth.admin.deleteUser(id);
  if (error) {
    return jsonError(
      500,
      isLastSuperAdminError(error.message) ? "This is the last super admin." : error.message
    );
  }

  await audit(g.admin, g.caller.id, "account.delete", id, {
    email: target.email,
    display_name: target.display_name,
    role: target.role,
  });
  return jsonOk({ deleted: true });
}
