import { getCaller } from "@/lib/auth/server";
import { ROLES_MIGRATION_MSG } from "@/lib/auth/roles";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { pageClass } from "@/components/ui/styles";

export const dynamic = "force-dynamic";

// Server-side gate for every /admin page. The API routes check again on every call.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const caller = await getCaller();
  const allowed = caller?.profile?.role === "super_admin" && !caller.profile.disabled;

  if (!allowed) {
    return (
      <main className={pageClass}>
        <PageHeader title="Not allowed" back="/dashboard" />
        <div className="space-y-3 rounded-2xl border border-gray-300 p-6 text-center dark:border-gray-700">
          <p className="text-4xl" aria-hidden>
            🔒
          </p>
          <p className="font-semibold">You don&apos;t have access to this page.</p>
          <p className="text-sm text-muted">
            {caller?.migrationMissing ? ROLES_MIGRATION_MSG : "Only the administrator can open the admin area."}
          </p>
          <ButtonLink href="/dashboard" variant="primary">
            Back to home
          </ButtonLink>
        </div>
      </main>
    );
  }
  return <>{children}</>;
}
