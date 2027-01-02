import { getCaller } from "@/lib/auth/server";
import { ROLES_MIGRATION_MSG } from "@/lib/auth/roles";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Display";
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
        <EmptyState
          icon="lock"
          title="You don't have access to this page"
          action={
            <ButtonLink href="/dashboard" variant="primary">
              Back to home
            </ButtonLink>
          }
        >
          {caller?.migrationMissing ? ROLES_MIGRATION_MSG : "Only the administrator can open the admin area."}
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
