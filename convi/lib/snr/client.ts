"use client";

import { useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { isMissingRelation } from "@/lib/auth/roles";
import { useMe } from "@/lib/me";
import { useReadOnly } from "@/lib/viewing";
import { clearQueryCache, useCachedQuery } from "@/lib/useCachedQuery";
import { SNR_MIGRATION_MSG, type Kind } from "@/lib/snr/kinds";
import type { Snap } from "@/lib/snr/diff";

export type Prefs = { receive: boolean; push_transfers: boolean; push_proposals: boolean };
export type Person = { user_id: string; name: string };
export type Block = Person & { level: "mute" | "block" };

export type ReceivedTransfer = {
  id: string;
  kind: Kind;
  title: string;
  from_id: string;
  from_name: string;
  message: string | null;
  created_at: string;
  expires_at: string;
  muted: boolean;
};

export type ReceivedProposal = {
  id: string;
  link_id: string;
  kind: Kind;
  title: string;
  from_id: string;
  from_name: string;
  note: string | null;
  created_at: string;
  expires_at: string;
  my_item_id: string;
  my_parent_id: string | null;
  my_scope?: string | null;
  muted: boolean;
};

export type SentStatus =
  | "pending"
  | "accepted"
  | "partially_accepted"
  | "declined"
  | "rejected"
  | "withdrawn"
  | "expired"
  | "cancelled";

export type SentItem = {
  type: "transfer" | "proposal";
  id: string;
  kind: Kind;
  title: string;
  to_name: string;
  message: string | null;
  status: SentStatus;
  decision_note?: string | null;
  unseen?: boolean;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
};

export type LinkInfo = {
  link_id: string;
  kind: Kind;
  item_id: string;
  parent_id: string | null;
  scope?: string | null; // my single-locations list or a district folder
  title: string;
  peer_id: string;
  peer_name: string;
  peer_active: boolean;
  i_sent_it: boolean;
  created_at: string;
  changed: boolean;
  waiting: number;
  outgoing: number;
};

export type SnrOverview = {
  prefs: Prefs;
  blocks: Block[];
  people: Person[];
  received: ReceivedTransfer[];
  proposals: ReceivedProposal[];
  sent: SentItem[];
  links: LinkInfo[];
};

export type Review = {
  id: string;
  link_id: string;
  kind: Kind;
  status: SentStatus;
  incoming: boolean;
  from_name: string;
  to_name: string;
  note: string | null;
  decision_note: string | null;
  applied: string[];
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  base: Snap;
  proposed: Snap;
  item_id: string | null;
  parent_id: string | null;
  scope?: string | null;
  current: Snap | null;
  current_hash: string | null;
  conflict: boolean;
  paused: boolean;
};

export type TransferView = {
  id: string;
  kind: Kind;
  snapshot: Snap;
  message: string | null;
  incoming: boolean;
  from_name: string;
  to_name: string;
  status: SentStatus;
  created_at: string;
  expires_at: string;
  new_item_id: string | null;
  new_parent_id: string | null;
  paused: boolean;
};

export type MyChanges = {
  link_id: string;
  kind: Kind;
  peer_name: string;
  agreed: Snap;
  mine: Snap;
  outgoing: boolean;
};

export type Version = {
  id: string;
  reason: "accepted" | "partially_accepted" | "restore" | "before_restore";
  created_at: string;
  snapshot: Snap;
  from_name: string | null;
};
export type History = { current: Snap; current_hash: string; versions: Version[] };

type Res<T> = { data: T; error: null } | { data: null; error: string };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Res<T>> {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) return { data: null, error: isMissingRelation(error) ? SNR_MIGRATION_MSG : error.message };
  return { data: data as T, error: null };
}

export const snr = {
  overview: () => rpc<SnrOverview | null>("snr_overview"),
  review: (id: string) => rpc<Review | null>("snr_review", { p_proposal: id }),
  transfer: (id: string) => rpc<TransferView | null>("snr_transfer", { p_id: id }),
  myChanges: (link: string) => rpc<MyChanges | null>("snr_my_changes", { p_link: link }),
  history: (kind: Kind, item: string) => rpc<History | null>("snr_history", { p_kind: kind, p_item: item }),
  myLinks: (kind: Kind) => rpc<LinkInfo[]>("snr_my_links", { p_kind: kind }),
  historyItems: (kind: Kind) => rpc<Record<string, number>>("snr_history_items", { p_kind: kind }),
  badge: () => rpc<number>("snr_badge"),
  myScopes: () => rpc<Record<string, string>>("snr_my_scopes"),
};

export const isSnrMigrationMsg = (e: string | null | undefined) => e === SNR_MIGRATION_MSG;

// After any Send & review action: every cached list of links/overview is stale
export function clearSnrCache() {
  clearQueryCache("snr:");
}

export type ItemStates = {
  links: Map<string, LinkInfo[]>;
  history: Record<string, number>;
  reload: () => void;
  enabled: boolean;
};

// Links and history of my items of one kind, for the markers in my own lists.
// Off while viewing someone else's screens or in "Open as user" (the database returns nothing then too).
export function useItemStates(kind: Kind): ItemStates {
  const me = useMe();
  const readOnly = useReadOnly();
  const enabled = me.status === "ready" && !me.acting && !readOnly;
  const q = useCachedQuery<{ links: LinkInfo[]; history: Record<string, number> }>(
    enabled ? `snr:items:${kind}` : null,
    async () => {
      const [l, h] = await Promise.all([snr.myLinks(kind), snr.historyItems(kind)]);
      // before the migration: no markers, and no error on every list
      if (l.error || h.error) return { data: { links: [], history: {} }, error: null };
      return { data: { links: l.data ?? [], history: h.data ?? {} }, error: null };
    }
  );
  const links = useMemo(() => {
    const m = new Map<string, LinkInfo[]>();
    for (const l of q.data?.links ?? []) m.set(l.item_id, [...(m.get(l.item_id) ?? []), l]);
    return m;
  }, [q.data]);
  return { links, history: q.data?.history ?? {}, reload: q.reload, enabled };
}

// The id of my single-locations list or a district folder ("single" | "district:<name>"),
// once it has been sent at least once (null before: nothing can be linked yet)
export function useScopeId(scope: string | null): string | null {
  const me = useMe();
  const readOnly = useReadOnly();
  const enabled = !!scope && me.status === "ready" && !me.acting && !readOnly;
  const q = useCachedQuery<Record<string, string>>(enabled ? "snr:scopes" : null, async () => {
    const r = await snr.myScopes();
    return { data: r.data ?? {}, error: null }; // before the migration: none
  });
  return scope ? q.data?.[scope] ?? null : null;
}

export function daysLeft(at: string) {
  const d = Math.ceil((new Date(at).getTime() - Date.now()) / 86_400_000);
  if (d <= 0) return "Expires today";
  return d === 1 ? "Expires tomorrow" : `Expires in ${d} days`;
}

export const STATUS_LABEL: Record<SentStatus, string> = {
  pending: "Waiting",
  accepted: "Accepted",
  partially_accepted: "Partly accepted",
  declined: "Declined",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  expired: "Expired",
  cancelled: "Cancelled",
};

export const STATUS_TONE: Record<SentStatus, "primary" | "neutral" | "attn" | "danger"> = {
  pending: "attn",
  accepted: "primary",
  partially_accepted: "primary",
  declined: "danger",
  rejected: "danger",
  withdrawn: "neutral",
  expired: "neutral",
  cancelled: "neutral",
};
