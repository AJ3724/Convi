import Logo from "@/components/shell/Logo";
import AppLink from "@/components/AppLink";
import { Icon } from "@/components/ui/Icon";

// Centered card on the ground colour: sign in, password change, invitation
export default function AuthCard({
  title,
  sub,
  back,
  children,
  wide = false,
}: {
  title: string;
  sub?: React.ReactNode;
  back?: { href: string; label: string };
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className={wide ? "w-full max-w-md" : "w-full max-w-sm"}>
        <div className="mb-6 flex items-center justify-between">
          <Logo size={32} />
          {back && (
            <AppLink href={back.href} className="-mr-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-ink-2 hover:bg-divider">
              <Icon name="chevronLeft" size={18} />
              {back.label}
            </AppLink>
          )}
        </div>
        <section className="space-y-5 rounded-2xl border border-line bg-surface p-5 sm:p-7">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">{title}</h1>
            {sub && <p className="text-sm text-muted">{sub}</p>}
          </div>
          {children}
        </section>
      </div>
    </main>
  );
}
