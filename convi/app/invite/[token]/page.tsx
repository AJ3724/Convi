"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { cardClass, cx, pageClass } from "@/components/ui/styles";
import { api } from "@/lib/api";
import { hardNavigate } from "@/lib/session";
import { useMe } from "@/lib/me";
import { permissionLabel, type InviteItem } from "@/lib/sharing/client";
import { KIND_ICON, KIND_LABEL, TOKEN_RE } from "@/lib/sharing/kinds";

type Preview = {
  id: string;
  type: "direct" | "group";
  inviter_name: string;
  group_name: string | null;
  member_count: number;
  expires_at: string;
  locked: boolean;
  items: InviteItem[];
};

// Opening a link never grants anything: it shows who invites and exactly what, then asks.
// (Logged-out visitors are sent to /login by the proxy and come back here afterwards.)
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const me = useMe();
  const valid = TOKEN_RE.test(token);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState(valid ? "" : "This invitation isn't valid or has expired.");
  const [busy, setBusy] = useState<"" | "accept" | "decline">("");
  const [done, setDone] = useState<"" | "accepted" | "declined">("");

  useEffect(() => {
    if (!valid || me.status !== "ready" || me.acting) return;
    let alive = true;
    api<Preview>("/api/sharing/invite", { method: "POST", body: { token, action: "preview" } }).then((r) => {
      if (!alive) return;
      if (r.ok) setPreview(r.data);
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [token, valid, me.status, me.acting]);

  async function respond(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    const r = await api("/api/sharing/invite", { method: "POST", body: { token, action: accept ? "accept" : "decline" } });
    setBusy("");
    if (!r.ok) return setError(r.error);
    setDone(accept ? "accepted" : "declined");
  }

  return (
    <main className={pageClass}>
      <PageHeader title="Invitation" back="/dashboard" />

      {me.acting ? (
        <EmptyState icon="🔒" title={`Exit "Open as user" first.`}>
          Invitations can only be answered by the account owner themselves.
        </EmptyState>
      ) : done === "accepted" ? (
        <EmptyState
          icon="✅"
          title={preview?.type === "group" ? `You joined "${preview.group_name}".` : "Accepted."}
          action={
            <Button variant="primary" onClick={() => hardNavigate("/sharing")}>
              Open Sharing
            </Button>
          }
        >
          You&apos;ll find it under Sharing → Shared with me.
        </EmptyState>
      ) : done === "declined" ? (
        <EmptyState icon="👋" title="Invitation declined." action={<ButtonLink href="/dashboard">Home</ButtonLink>} />
      ) : error ? (
        <EmptyState icon="🔗" title={error} action={<ButtonLink href="/dashboard">Home</ButtonLink>}>
          Ask the person who invited you for a new link. Links expire, can be used a limited number of times, and some
          only work for one specific account.
        </EmptyState>
      ) : !preview ? (
        <ListSkeleton rows={2} className="h-24" />
      ) : (
        <section className={cx(cardClass, "space-y-4 p-4")}>
          <p className="text-lg">
            <strong>{preview.inviter_name}</strong>{" "}
            {preview.type === "group" ? (
              <>
                invites you to join the group <strong>{preview.group_name}</strong> ({preview.member_count} member
                {preview.member_count === 1 ? "" : "s"}).
              </>
            ) : (
              <>wants to share this with you:</>
            )}
          </p>

          {preview.type === "group" ? (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Members see each other&apos;s names.</li>
              <li>You&apos;ll see what members choose to share with the group, and you choose what you share.</li>
              <li>Nothing of yours is shared by joining. You can leave at any time.</li>
            </ul>
          ) : (
            <ul className="space-y-2">
              {preview.items.map((it, i) => (
                <li key={i} className="rounded-xl bg-gray-100 p-3 dark:bg-zinc-800">
                  <p className="font-medium">
                    {KIND_ICON[it.kind]} {it.title ?? KIND_LABEL[it.kind]}
                  </p>
                  <p className="text-sm text-muted">
                    {KIND_LABEL[it.kind]} · {permissionLabel(it.permission)}
                    {it.allow_copy ? " · you may copy it to your account" : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <p className="text-xs text-muted">Valid until {new Date(preview.expires_at).toLocaleString()}.</p>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button variant="primary" size="lg" className="flex-1" onClick={() => respond(true)} loading={busy === "accept"}>
              Accept
            </Button>
            <Button size="lg" className="flex-1" onClick={() => respond(false)} disabled={!!busy}>
              Decline
            </Button>
          </div>
        </section>
      )}

      <p className="text-center text-xs text-muted">
        Don&apos;t have a Convi account? Accounts are created by the administrator only. Ask the person who invited you.
      </p>
    </main>
  );
}
