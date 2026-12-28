import { type NextRequest } from "next/server";
import { UUID_RE, audit, jsonError, requireUser } from "@/lib/auth/server";
import { exportUserData } from "@/lib/auth/userData";
import { loadProfile } from "@/lib/auth/adminOps";
import { makeZip, toCsv } from "@/lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Download an account's data as a ZIP (data.json + one CSV per table).
// Anyone can export their own; only a super admin can export someone else's (?user=<id>).
export async function GET(request: NextRequest) {
  const g = await requireUser(request);
  if (!g.ok) return g.response;
  const { caller, admin } = g;

  const requested = request.nextUrl.searchParams.get("user");
  const targetId = requested ?? caller.id;
  if (!UUID_RE.test(targetId)) return jsonError(400, "Invalid account id.");
  const forOther = targetId !== caller.id;
  if (forOther && (caller.profile?.role !== "super_admin" || caller.profile.disabled)) {
    return jsonError(403, "Not allowed.");
  }

  const target = forOther ? await loadProfile(admin, targetId) : caller.profile;
  if (forOther && !target) return jsonError(404, "Account not found.");

  let file;
  try {
    file = await exportUserData(admin, targetId, {
      email: target?.email ?? caller.email,
      display_name: target?.display_name ?? "",
    });
  } catch (e) {
    return jsonError(500, `Export failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  const files = [
    { name: "data.json", content: JSON.stringify(file, null, 2) },
    ...Object.entries(file.tables).map(([t, rows]) => ({ name: `csv/${t}.csv`, content: toCsv(rows) })),
    {
      name: "README.txt",
      content:
        "Convi data export\r\n\r\ndata.json is the complete export (it can be imported back by the administrator).\r\n" +
        "The csv folder has one spreadsheet per data type, for reading in Excel or Google Sheets.\r\n",
    },
  ];
  const zip = makeZip(files);

  await audit(admin, caller.id, forOther ? "account.export" : "self.export", targetId, {
    email: file.account.email,
    rows: Object.fromEntries(Object.entries(file.tables).map(([t, r]) => [t, r.length])),
  });

  const day = new Date().toISOString().slice(0, 10);
  const who = (file.account.email.split("@")[0] || "account").replace(/[^a-z0-9._-]/gi, "_");
  return new Response(zip as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="convi-${who}-${day}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
