"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import AuthCard from "@/components/shell/AuthCard";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Banner, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { IconBadge } from "@/components/ui/Icon";
import { SECTION_ICON_NAME } from "@/components/ui/sectionIcons";
import { api } from "@/lib/api";
import { hardNavigate } from "@/lib/session";
import { useMe } from "@/lib/me";
import { SECTION_LABEL, TOKEN_RE, sortSections, type Section } from "@/lib/sharing/kinds";

type Preview = {
  id: string;
  type: "direct" | "group";
  inviter_name: string;
  group_name: string | null;
  member_count: number;
  expires_at: string;
  locked: boolean;
  sections: Section[]; // direct: what the inviter lets you open
  allow_copy: boolean;
  group_access: { name: string; sections: Section[] }[]; // group: shown to people who join later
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

  const home = <ButtonLink href="/dashboard" className="w-full">Home</ButtonLink>;

  return (
    <AuthCard
      wide
      title={
        done === "accepted"
          ? preview?.type === "group"
            ? `You joined ${preview.group_name}`
            : "Accepted"
          : done === "declined"
            ? "Invitation declined"
            : "Invitation"
      }
      sub={!done && !error && !me.acting ? "Accounts are created by the administrator." : undefined}
    >
      {me.acting ? (
        <Banner tone="danger" title={`Exit "Open as user" first.`}>
          Only the account owner can answer an invitation.
        </Banner>
      ) : done === "accepted" ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">Their screens are in Sharing. Nothing of yours is visible until you turn it on.</p>
          <Button variant="primary" size="lg" className="w-full" onClick={() => hardNavigate("/sharing")}>
            Open Sharing
          </Button>
        </div>
      ) : done === "declined" ? (
        home
      ) : error ? (
        <div className="space-y-4">
          <Banner tone="attn" title={error}>
            Ask for a new link. Links expire, have a use limit, and some work for one account only.
          </Banner>
          {home}
        </div>
      ) : !preview ? (
        <ListSkeleton rows={2} />
      ) : (
        <div className="space-y-5">
          <p className="text-[17px] leading-snug text-ink">
            <strong>{preview.inviter_name}</strong>{" "}
            {preview.type === "group" ? (
              <>
                invites you to <strong>{preview.group_name}</strong>
                <span className="text-muted">
                  {" "}
                  · {preview.member_count} member{preview.member_count === 1 ? "" : "s"}
                </span>
              </>
            ) : (
              <>wants to connect with you.</>
            )}
          </p>

          {preview.type === "group" ? (
            <div className="space-y-3">
              <ul className="space-y-1.5 text-sm text-ink-2">
                <li>Members see each other&apos;s names.</li>
                <li>Joining shows nothing of yours. Each member chooses what others may open.</li>
                <li>You can leave at any time; access then ends both ways.</li>
              </ul>
              {preview.group_access.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-ink-2">You&apos;ll be able to open</p>
                  <ul className="divide-y divide-divider rounded-xl border border-line">
                    {preview.group_access.map((g, i) => (
                      <li key={i} className="px-3.5 py-2.5 text-sm">
                        <span className="font-semibold text-ink">{g.name}</span>
                        <span className="text-muted"> · {sortSections(g.sections).map((s) => SECTION_LABEL[s]).join(", ")}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-ink-2">You&apos;ll be able to open, read-only</p>
              {preview.sections.length === 0 ? (
                <p className="rounded-xl bg-ground px-3.5 py-3 text-sm text-muted">Nothing yet. They can turn sections on later.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-2">
                  {sortSections(preview.sections).map((s) => (
                    <li key={s} className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold">
                      <IconBadge name={SECTION_ICON_NAME[s]} size={32} />
                      {SECTION_LABEL[s]}
                    </li>
                  ))}
                </ul>
              )}
              {preview.allow_copy && <p className="text-sm text-muted">You may copy things into your own account.</p>}
              <p className="text-[13px] text-muted">Accepting shows them nothing of yours.</p>
            </div>
          )}

          <p className="text-[13px] text-muted">Valid until {new Date(preview.expires_at).toLocaleString()}</p>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button size="lg" className="flex-1" onClick={() => respond(false)} disabled={!!busy}>
              Decline
            </Button>
            <Button variant="primary" size="lg" className="flex-1" onClick={() => respond(true)} loading={busy === "accept"}>
              Accept
            </Button>
          </div>
        </div>
      )}
    </AuthCard>
  );
}
