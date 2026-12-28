"use client";

import PageHeader from "@/components/PageHeader";
import SharedBanner from "@/components/sharing/SharedBanner";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";
import { useShareAccess, type Access } from "@/lib/sharing/client";
import type { ShareKind } from "@/lib/sharing/kinds";

// Frame for a screen that shows something another person shared with me: checks access,
// shows whose it is, and renders the content only when access is confirmed.
export default function SharedView({
  kind,
  ownerId,
  refId = null,
  refKey = null,
  title,
  children,
}: {
  kind: ShareKind;
  ownerId: string;
  refId?: string | null;
  refKey?: string | null;
  title: string;
  children: (info: Access) => React.ReactNode;
}) {
  const acc = useShareAccess(kind, refId, refKey, ownerId);
  const shared = acc.info && acc.info.access !== "owner" ? acc.info : null;

  return (
    <main className={pageClass}>
      <PageHeader title={title} back="/sharing" />
      <ErrorText>{acc.error}</ErrorText>
      {acc.loading && <ListSkeleton rows={3} />}
      {acc.access === null && (
        <EmptyState
          icon="🔒"
          title="This isn't shared with you (any more)."
          action={<ButtonLink href="/sharing">Back to Sharing</ButtonLink>}
        >
          The owner may have stopped sharing it, or the share expired.
        </EmptyState>
      )}
      {acc.access === "owner" && (
        <EmptyState icon="🙂" title="This is your own." action={<ButtonLink href="/dashboard">Home</ButtonLink>} />
      )}
      {shared && (
        <>
          <SharedBanner info={shared} kind={kind} refId={refId} refKey={refKey} />
          {children(shared)}
        </>
      )}
    </main>
  );
}
