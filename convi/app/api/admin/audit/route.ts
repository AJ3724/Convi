import { type NextRequest } from "next/server";
import { jsonError, jsonOk, requireSuperAdmin } from "@/lib/auth/server";
import type { AuditEntry } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

const PAGE = 50;

type Row = Omit<AuditEntry, "actor_email" | "target_email">;

// Audit log, newest first. ?before=<id> loads the next page.
export async function GET(request: NextRequest) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;

  const before = Number(request.nextUrl.searchParams.get("before"));
  let q = g.admin
    .from("admin_audit_log")
    .select("id, actor_id, action, target_id, details, created_at")
    .order("id", { ascending: false })
    .limit(PAGE + 1);
  if (Number.isInteger(before) && before > 0) q = q.lt("id", before);

  const { data, error } = await q;
  if (error) return jsonError(500, error.message);
  const rows = (data ?? []) as Row[];
  const page = rows.slice(0, PAGE);

  // Names for the people involved, in one query
  const ids = [...new Set(page.flatMap((r) => [r.actor_id, r.target_id]).filter((x): x is string => !!x))];
  const emails = new Map<string, string>();
  if (ids.length) {
    const { data: ps } = await g.admin.from("profiles").select("user_id, email").in("user_id", ids);
    for (const p of (ps ?? []) as { user_id: string; email: string }[]) emails.set(p.user_id, p.email);
  }

  const entries: AuditEntry[] = page.map((r) => ({
    ...r,
    actor_email: r.actor_id ? emails.get(r.actor_id) ?? null : null,
    target_email:
      (r.target_id ? emails.get(r.target_id) : null) ??
      (typeof r.details?.email === "string" ? r.details.email : null),
  }));
  return jsonOk({ entries, more: rows.length > PAGE });
}
