import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isMissingRelation, ROLES_MIGRATION_MSG } from "@/lib/auth/roles";
import HomeView from "@/components/home/HomeView";
import { pageClass } from "@/components/ui/styles";
import UserMenu from "@/components/UserMenu";
import Logo from "@/components/shell/Logo";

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
  const name = ((profile?.display_name as string | undefined) || user.email?.split("@")[0] || "").split(" ")[0];

  // invitations addressed to me + access requests to answer (0 when the sharing migration isn't applied yet)
  // plus Send & review: copies and changes waiting, answers not seen yet (0 before that migration)
  const [{ data: pendingCount }, { data: snrCount }] = await Promise.all([
    supabase.rpc("sharing_badge_count"),
    supabase.rpc("snr_badge"),
  ]);

  return (
    <main className={pageClass}>
      {/* phone: logo and account; desktop has them in the sidebar */}
      <div className="flex min-h-14 items-center justify-between pt-[env(safe-area-inset-top)] lg:hidden">
        <Logo />
        <UserMenu />
      </div>
      <HomeView
        name={name}
        missingMsg={missing ? ROLES_MIGRATION_MSG : null}
        sharingCount={typeof pendingCount === "number" ? pendingCount : 0}
        snrCount={typeof snrCount === "number" ? snrCount : 0}
      />
    </main>
  );
}
