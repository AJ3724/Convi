"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useMe } from "@/lib/me";
import PageHeader from "@/components/PageHeader";
import { Avatar, Badge, Card, ErrorText, ListSkeleton, RoleBadge } from "@/components/ui/Display";
import { ListGroup, ListRow } from "@/components/ui/List";
import { pageClass } from "@/components/ui/styles";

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
          <Card className="flex items-center gap-4 p-4" aria-label="Profile">
            <Avatar name={m.profile?.display_name || m.email} size={44} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-ink">
                <span className="break-words">{m.profile?.display_name || m.email}</span>
                {m.profile && <RoleBadge role={m.profile.role} />}
              </p>
              <p className="break-all text-sm text-muted">{m.email}</p>
              {m.profile && (
                <p className="text-[13px] text-muted">Member since {new Date(m.profile.created_at).toLocaleDateString()}</p>
              )}
            </div>
          </Card>

          <ListGroup>
            <ListRow icon="key" iconTone="neutral" title="Change password" href="/account/password" />
            <ListRow
              icon="download"
              iconTone="neutral"
              title={m.acting ? "Download this user's data" : "Download my data"}
              sub="ZIP with data.json and one CSV per type"
              href={m.acting ? `/api/export?user=${m.acting.id}` : "/api/export"}
              download
            />
          </ListGroup>

          {m.profile?.role !== "super_admin" && (
            <ListGroup label="Administrator access">
              <li className="px-4 py-3 text-[13px] text-muted">
                The administrator can open your account to help you. Every visit is listed here.
              </li>
              {error && (
                <li className="px-4 py-3">
                  <ErrorText>{error}</ErrorText>
                </li>
              )}
              {history === null ? (
                <li className="px-4 py-3">
                  <div className="h-5 w-1/2 animate-pulse rounded-md bg-divider" />
                </li>
              ) : history.length === 0 ? (
                <ListRow icon="lock" iconTone="neutral" title="Never opened" />
              ) : (
                history.map((a) => (
                  <ListRow
                    key={a.id}
                    icon="eye"
                    iconTone={!a.ended_at && new Date(a.expires_at) > new Date() ? "danger" : "neutral"}
                    title={fmt(a.started_at)}
                    sub={duration(a)}
                    value={!a.ended_at && new Date(a.expires_at) > new Date() ? <Badge tone="danger">Open now</Badge> : undefined}
                  />
                ))
              )}
            </ListGroup>
          )}
        </>
      )}
    </main>
  );
}
