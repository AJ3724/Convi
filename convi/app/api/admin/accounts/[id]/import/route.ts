import { type NextRequest } from "next/server";
import { UUID_RE, audit, jsonError, jsonOk, readJson, requireSuperAdmin } from "@/lib/auth/server";
import { importUserData, type ExportFile } from "@/lib/auth/userData";
import { loadProfile } from "@/lib/auth/adminOps";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX = 5 * 1024 * 1024;

// Import a data.json export into this account (adds rows with new ids, never overwrites)
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin(request);
  if (!g.ok) return g.response;
  const { id } = await params;
  if (!UUID_RE.test(id)) return jsonError(400, "Invalid account id.");
  const target = await loadProfile(g.admin, id);
  if (!target) return jsonError(404, "Account not found.");

  const file = await readJson<ExportFile>(request, MAX);
  if (!file) return jsonError(400, "That file isn't valid JSON, or it's larger than 5 MB.");
  if (file.format !== "convi-export" || file.version !== 1 || typeof file.tables !== "object" || !file.tables) {
    return jsonError(400, "That isn't a Convi data.json export.");
  }

  let result;
  try {
    result = await importUserData(g.admin, id, file);
  } catch (e) {
    return jsonError(500, `Import failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  await audit(g.admin, g.caller.id, "account.import", id, {
    email: target.email,
    from: file.account?.email ?? null,
    inserted: result.inserted,
    skipped: result.skipped,
  });
  return jsonOk(result);
}
