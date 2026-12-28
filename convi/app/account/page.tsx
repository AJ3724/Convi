"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useMe } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton, RoleBadge } from "@/components/ui/Display";
import { buttonClass, cardClass, pageClass } from "@/components/ui/styles";

type Access = { id: string; started_at: string; ended_at: string | null; expires_at: string };

const fmt = (s: string) => new Date(s).toLocaleString();

function duration(a: Access) {
  const end = new Date(a.ended_at ?? (new Date(a.expires_at) < new Date() ? a.expires_at : Date.now()));
  const min = Math.max(1, Math.round((end.getTime() - new Date(a.started_at).getTime()) / 60000));
  return `${min} min`;
}

export default function AccountPage() {
  const m = useMe();
  const supabase = useMemo(() => createClient(), []);
  const [history, setHistory] = useState<Access[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!m.id || m.acting) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from("act_as_sessions")
        .select("id, started_at, ended_at, expires_at")
        .eq("target_id", m.id!)
        .order("started_at", { ascending: false })
        .limit(50);
      if (!active) return;
      if (error) setError(error.message);
      setHistory((data ?? []) as Access[]);
    })();
    return () => {
      active = false;
    };
  }, [m.id, m.acting, supabase]);

  return (
    <main className={pageClass}>
      <PageHeader title="My account" back="/dashboard" />

      {m.status === "loading" ? (
        <ListSkeleton rows={3} />
      ) : (
        <>
          <section className={`${cardClass} space-y-1 p-4`} aria-label="Profile">
            <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
              {m.profile?.display_name || m.email}
              {m.profile && <RoleBadge role={m.profile.role} />}
            </p>
            <p className="break-all text-sm text-muted">{m.email}</p>
            {m.profile && <p className="text-xs text-muted">Member since {new Date(m.profile.created_at).toLocaleDateString()}</p>}
          </section>

          <div className="grid gap-2 sm:grid-cols-2">
            <ButtonLink href="/account/password">🔑 Change password</ButtonLink>
            {/* plain link: the browser downloads the ZIP */}
            <a
              href={m.acting ? `/api/export?user=${m.acting.id}` : "/api/export"}
              className={buttonClass("secondary")}
              download
            >
              ⬇ {m.acting ? "Download this user's data" : "Download my data"}
            </a>
          </div>
          <p className="text-xs text-muted">
            The download is a ZIP with a complete data.json and one spreadsheet (CSV) per data type.
          </p>

          {m.profile?.role !== "super_admin" && (
            <section className="space-y-3" aria-labelledby="access-h">
              <h2 id="access-h" className="text-lg font-semibold">
                Administrator access
              </h2>
              <p className="rounded-xl bg-gray-100 p-3 text-sm dark:bg-zinc-900">
                The administrator of this app can open your account to view and edit your data, for example to
                help you or fix a problem. Every time this happens it is recorded and listed here.
              </p>
              <ErrorText>{error}</ErrorText>
              {history === null ? (
                <ListSkeleton rows={2} className="h-12" />
              ) : history.length === 0 ? (
                <EmptyState icon="🔒" title="Your account has never been opened by the administrator." />
              ) : (
                <ul className="space-y-2">
                  {history.map((a) => (
                    <li key={a.id} className={`${cardClass} p-3 text-sm`}>
                      Opened {fmt(a.started_at)} · {duration(a)}
                      {!a.ended_at && new Date(a.expires_at) > new Date() && (
                        <span className="ml-2 font-medium text-red-600 dark:text-red-400">open now</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
