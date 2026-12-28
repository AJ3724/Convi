"use client";

import { useEffect, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import { isMissingRelation } from "@/lib/auth/roles";
import { SHARING_MIGRATION_MSG, type Permission, type ShareKind } from "@/lib/sharing/kinds";

// Typed wrappers around the browser-callable sharing functions (each scoped to auth.uid()).

export type Access = {
  access: "owner" | Permission;
  owner_id: string;
  owner_name?: string;
  allow_copy?: boolean;
};

export type IncomingShare = {
  grant_id: string;
  owner_id: string;
  owner_name: string;
  kind: ShareKind;
  ref_id: string | null;
  ref_key: string | null;
  title: string;
  permission: Permission;
  allow_copy: boolean;
  group_id: string | null;
  group_name: string | null;
  expires_at: string | null;
  created_at: string;
};

export type OutgoingShare = {
  grant_id: string;
  kind: ShareKind;
  ref_id: string | null;
  ref_key: string | null;
  title: string | null;
  grantee_user_id: string | null;
  grantee_name: string | null;
  grantee_group_id: string | null;
  group_name: string | null;
  permission: Permission;
  allow_copy: boolean;
  expires_at: string | null;
  expired: boolean;
  created_at: string;
};

export type MyGroup = {
  group_id: string;
  name: string;
  my_role: "owner" | "admin" | "member";
  owner_id: string;
  owner_name: string;
  member_count: number;
  created_at: string;
};

export type GroupShare = {
  grant_id: string;
  owner_id: string;
  owner_name: string;
  kind: ShareKind;
  ref_id: string | null;
  ref_key: string | null;
  title: string;
  permission: Permission;
  allow_copy: boolean;
  expires_at: string | null;
  hidden_from: string[];
  can_manage: boolean;
  mine: boolean;
};

export type RosterMember = { member_id: string; name: string; role: "owner" | "admin" | "member"; joined_at: string };
export type Person = { user_id: string; name: string; connected: boolean };
export type InviteItem = { kind: ShareKind; title: string | null; permission: Permission; allow_copy: boolean };

export type MyInvitation = {
  invitation_id: string;
  type: "direct" | "group";
  group_id: string | null;
  group_name: string | null;
  locked_email: string | null;
  max_uses: number | null;
  use_count: number;
  status: "pending" | "accepted" | "declined" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
  items: InviteItem[];
};

export type InvitationForMe = {
  invitation_id: string;
  type: "direct" | "group";
  inviter_name: string;
  group_name: string | null;
  expires_at: string;
  items: InviteItem[];
};

type Res<T> = { data: T; error: null } | { data: null; error: string };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Res<T>> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) return { data: null, error: isMissingRelation(error) ? SHARING_MIGRATION_MSG : error.message };
  return { data: data as T, error: null };
}

export const sharing = {
  sharedWithMe: () => rpc<IncomingShare[]>("shared_with_me"),
  myShares: () => rpc<OutgoingShare[]>("my_shares"),
  myGroups: () => rpc<MyGroup[]>("my_groups"),
  roster: (groupId: string) => rpc<RosterMember[]>("group_roster", { p_group: groupId }),
  // needs 20261231090000_sharing_member_access.sql
  groupShares: (groupId: string) => rpc<GroupShare[]>("group_shares", { p_group: groupId }),
  people: () => rpc<Person[]>("sharing_people"),
  myInvitations: () => rpc<MyInvitation[]>("my_invitations"),
  invitationsForMe: () => rpc<InvitationForMe[]>("invitations_for_me"),
};

export const isMigrationMsg = (e: string | null | undefined) => e === SHARING_MIGRATION_MSG;

// My access to one container. Before the sharing migration is applied everything is "owner"
// (nothing can be shared yet), so the existing screens keep working unchanged.
export function useShareAccess(kind: ShareKind, refId: string | null, refKey: string | null = null, ownerId: string | null = null) {
  const supabase = useMemo(() => createClient(), []);
  const key = `access:${kind}:${refId ?? ""}:${refKey ?? ""}:${ownerId ?? ""}`;
  const q = useCachedQuery<Access | { access: null }>(refId || ownerId ? key : null, async () => {
    const { data, error } = await supabase.rpc("share_access", {
      p_kind: kind,
      p_ref: refId,
      p_key: refKey,
      p_owner: ownerId,
    });
    if (error) {
      if (isMissingRelation(error)) return { data: { access: "owner", owner_id: ownerId ?? "" }, error: null };
      return { data: null, error: error.message };
    }
    return { data: (data as Access | null) ?? { access: null }, error: null };
  });
  const a = q.data;

  // Something shared with me: re-check when the tab comes back and every minute, so a revoked
  // share disappears from an open screen too (the database already refuses it on every request).
  const sharedNow = a?.access === "view" || a?.access === "edit";
  const reload = q.reload;
  useEffect(() => {
    if (!sharedNow) return;
    const again = () => {
      if (document.visibilityState === "visible") reload();
    };
    const t = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [sharedNow, reload]);

  return {
    loading: a === undefined && !q.error,
    error: q.error,
    access: a ? a.access : undefined, // undefined while loading, null = no access
    info: a && a.access ? (a as Access) : null,
    reload: q.reload,
  };
}

export const permissionLabel = (p: Permission) => (p === "edit" ? "Can edit" : "View only");

export function expiryText(at: string | null) {
  if (!at) return "No expiry";
  const d = new Date(at);
  return d.getTime() <= Date.now()
    ? "Expired"
    : `Until ${d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
}
