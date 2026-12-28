"use client";

import { createClient } from "@/lib/supabase/client";
import { isMissingRelation } from "@/lib/auth/roles";
import { SHARING_MIGRATION_MSG, type Section } from "@/lib/sharing/kinds";

// Typed wrappers around the browser-callable sharing functions (each scoped to auth.uid()).

export type Role = "owner" | "admin" | "member";
export type Mode = "same" | "per_member";

export type GroupMember = {
  id: string;
  name: string;
  role: Role;
  joined_at: string;
  active: boolean;
  i_show: Section[]; // what this member sees of mine in this group
  they_show: Section[]; // what I see of theirs in this group
};

export type GroupOverview = {
  id: string;
  name: string;
  my_role: Role;
  owner_id: string;
  settings: { mode: Mode; sections: Section[]; apply_to_new: boolean; allow_copy: boolean; late: string[] };
  members: GroupMember[]; // everyone but me
};

export type ConnectionOverview = {
  peer_id: string;
  name: string;
  since: string;
  active: boolean;
  i_show: Section[];
  allow_copy: boolean;
  they_show: Section[];
};

export type RequestIn = {
  id: string;
  requester_id: string;
  requester_name: string;
  group_id: string | null;
  group_name: string | null;
  section: Section;
  note: string | null;
  created_at: string;
  mode: Mode | "direct";
};

export type RequestOut = {
  id: string;
  owner_id: string;
  owner_name: string;
  group_id: string | null;
  group_name: string | null;
  section: Section;
  status: "pending" | "approved" | "declined" | "cancelled";
  created_at: string;
  decided_at: string | null;
};

export type Overview = {
  me: string;
  groups: GroupOverview[];
  connections: ConnectionOverview[];
  requests_in: RequestIn[];
  requests_out: RequestOut[];
};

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
  sections: Section[];
  allow_copy: boolean;
};

export type InvitationForMe = {
  invitation_id: string;
  type: "direct" | "group";
  inviter_name: string;
  group_name: string | null;
  expires_at: string;
  sections: Section[];
  allow_copy: boolean;
};

type Res<T> = { data: T; error: null } | { data: null; error: string };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Res<T>> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) return { data: null, error: isMissingRelation(error) ? SHARING_MIGRATION_MSG : error.message };
  return { data: data as T, error: null };
}

export const sharing = {
  overview: () => rpc<Overview | null>("sharing_overview"),
  myInvitations: () => rpc<MyInvitation[]>("my_invitations"),
  invitationsForMe: () => rpc<InvitationForMe[]>("invitations_for_me"),
};

export const isMigrationMsg = (e: string | null | undefined) => e === SHARING_MIGRATION_MSG;

// People who can see a section of mine, and through what
export type Viewer = { id: string; name: string; via: string };

export function viewersOf(o: Overview, section: Section): Viewer[] {
  const out: Viewer[] = [];
  for (const g of o.groups) {
    for (const m of g.members) if (m.i_show.includes(section)) out.push({ id: m.id, name: m.name, via: g.name });
  }
  for (const c of o.connections) if (c.i_show.includes(section)) out.push({ id: c.peer_id, name: c.name, via: "direct" });
  return out;
}

// Everyone whose screens I can open, with every section and where each comes from
export type SharedOwner = {
  id: string;
  name: string;
  sections: Section[];
  scopes: { groupId: string | null; label: string; sections: Section[] }[];
};

export function sharedOwners(o: Overview): SharedOwner[] {
  const map = new Map<string, SharedOwner>();
  const add = (id: string, name: string, groupId: string | null, label: string, sections: Section[]) => {
    const cur = map.get(id) ?? { id, name, sections: [], scopes: [] };
    cur.scopes.push({ groupId, label, sections });
    for (const s of sections) if (!cur.sections.includes(s)) cur.sections.push(s);
    map.set(id, cur);
  };
  for (const c of o.connections) if (c.active) add(c.peer_id, c.name, null, "Direct", c.they_show);
  for (const g of o.groups) for (const m of g.members) if (m.active) add(m.id, m.name, g.id, g.name, m.they_show);
  return [...map.values()].sort((a, b) => b.sections.length - a.sections.length || a.name.localeCompare(b.name));
}

export function expiryText(at: string | null) {
  if (!at) return "No expiry";
  const d = new Date(at);
  return d.getTime() <= Date.now()
    ? "Expired"
    : `Until ${d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
}
