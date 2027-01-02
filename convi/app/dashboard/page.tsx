import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isMissingRelation, ROLES_MIGRATION_MSG, type Role } from "@/lib/auth/roles";
import EnableNotifications from "@/components/EnableNotifications";
import PageHeader from "@/components/PageHeader";
import LogoutButton from "@/components/LogoutButton";
import { RoleBadge } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";

const tiles = [
  { href: "/notes", icon: "📖", label: "Notes" },
  { href: "/contacts", icon: "👤", label: "Contacts" },
  { href: "/folders", icon: "📁", label: "Folders" },
  { href: "/emails", icon: "✉️", label: "Emails" },
  { href: "/locations", icon: "🔥", label: "Hot locations" },
  { href: "/map", icon: "🗺", label: "Map builder" },
];

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // own profile through RLS (the role is only used for display here; /admin re-checks it)
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("display_name, role")
    .eq("user_id", user.id)
    .maybeSingle();
  const missing = isMissingRelation(error);
  const name = (profile?.display_name as string | undefined) || user.email?.split("@")[0] || "";
  const role = (profile?.role as Role | undefined) ?? null;

  // invitations addressed to me + access requests to answer (0 when the sharing migration isn't applied yet)
  // plus Send & review: copies and changes waiting, answers not seen yet (0 before that migration)
  const [{ data: pendingCount }, { data: snrCount }] = await Promise.all([
    supabase.rpc("sharing_badge_count"),
    supabase.rpc("snr_badge"),
  ]);
  const pending =
    (typeof pendingCount === "number" ? pendingCount : 0) + (typeof snrCount === "number" ? snrCount : 0);

  const bigBtn =
    "flex min-h-16 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-center text-lg font-medium text-white hover:bg-primary-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  return (
    <main className={pageClass}>
      <PageHeader title="Convi" />

      <section className="flex flex-wrap items-center gap-2" aria-label="Signed in">
        <p className="min-w-0 text-lg">
          Hi, <span className="font-semibold">{name}</span>
        </p>
        {role && <RoleBadge role={role} />}
        <p className="w-full break-all text-sm text-muted">{user.email}</p>
      </section>

      {missing && (
        <p role="alert" className="rounded-xl border border-attn bg-attn-tint p-3 text-sm text-attn-strong">
          {ROLES_MIGRATION_MSG}
        </p>
      )}

      <nav aria-label="Sections" className="grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className={bigBtn}>
            <span aria-hidden>{t.icon}</span> {t.label}
          </Link>
        ))}
        <Link href="/sharing" className={`${bigBtn} col-span-2 relative`}>
          <span aria-hidden>👥</span> Sharing
          {pending > 0 && (
            <span className="ml-1 inline-flex min-w-7 items-center justify-center rounded-full bg-attn px-2 text-base font-bold text-attn-strong">
              {pending}
              <span className="sr-only"> pending invitation{pending === 1 ? "" : "s"}</span>
            </span>
          )}
        </Link>
        {role === "super_admin" && (
          <Link
            href="/admin"
            className="col-span-2 flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-primary px-3 text-lg font-medium text-primary-ink hover:bg-primary-tint"
          >
            <span aria-hidden>🛡</span> Admin
          </Link>
        )}
      </nav>

      <EnableNotifications />

      <LogoutButton className="w-full sm:w-auto" />
    </main>
  );
}
