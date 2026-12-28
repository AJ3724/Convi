// Shared by client and server code

export type Role = "user" | "super_admin";

export type Profile = {
  user_id: string;
  email: string;
  display_name: string;
  role: Role;
  disabled: boolean;
  must_change_password: boolean;
  created_at: string;
  created_by: string | null;
};

export const PROFILE_COLUMNS =
  "user_id, email, display_name, role, disabled, must_change_password, created_at, created_by";

export const ROLE_LABEL: Record<Role, string> = {
  user: "User",
  super_admin: "Super admin",
};

export const isRole = (v: unknown): v is Role => v === "user" || v === "super_admin";

export const ROLES_MIGRATION_MSG =
  "Accounts aren't set up in the database yet. Run supabase/migrations/20261229090000_roles_and_accounts.sql in the Supabase SQL editor.";

// PostgREST / Postgres codes for "table or function doesn't exist"
export const isMissingRelation = (e: { code?: string; message?: string } | null | undefined) =>
  !!e &&
  (e.code === "PGRST205" ||
    e.code === "42P01" ||
    e.code === "PGRST202" ||
    e.code === "42883" ||
    /schema cache|does not exist/i.test(e.message ?? ""));

// One row of the /admin account list
export type Account = Profile & { last_sign_in_at: string | null };

export type AuditEntry = {
  id: number;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_id: string | null;
  target_email: string | null;
  details: Record<string, unknown>;
  created_at: string;
};
