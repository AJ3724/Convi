"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROFILE_COLUMNS, isMissingRelation, type Profile } from "@/lib/auth/roles";
import { readActAsCookie } from "@/lib/auth/actAs";

export type Acting = { id: string; email: string; name: string; expiresAt: string };

export type Me = {
  status: "loading" | "ready" | "signedOut";
  id: string | null;
  email: string;
  profile: Profile | null;
  migrationMissing: boolean;
  acting: Acting | null;
};

const INITIAL: Me = { status: "loading", id: null, email: "", profile: null, migrationMissing: false, acting: null };
let me: Me = INITIAL;
let started = false;
const listeners = new Set<() => void>();

const set = (m: Me) => {
  me = m;
  listeners.forEach((l) => l());
};

async function load() {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return set({ ...INITIAL, status: "signedOut" });

  const [{ data: p, error }, acting] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("user_id", user.id).maybeSingle(),
    readActAsCookie()
      ? fetch("/api/admin/act-as", { cache: "no-store" })
          .then((r) => (r.ok ? (r.json() as Promise<{ acting: Acting | null }>) : { acting: null }))
          .then((j) => j.acting)
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  set({
    status: "ready",
    id: user.id,
    email: user.email ?? "",
    profile: (p as Profile | null) ?? null,
    migrationMissing: isMissingRelation(error),
    acting,
  });
}

export function refreshMe() {
  return load();
}

// The signed-in user, their profile (role badge, name) and act-as state. Loaded once per page load.
export function useMe(): Me {
  const m = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => me,
    () => INITIAL
  );
  useEffect(() => {
    if (!started) {
      started = true;
      load();
    }
  }, []);
  return m;
}

// The id whose data the pages are showing (the acted-as user, else me): used to key local caches
// and to filter "my" lists (RLS also returns rows other people shared with me).
export const dataOwnerId = (m: Me) => m.acting?.id ?? m.id;

// dataOwnerId of the current session, or null while it loads
export function useOwnerId(): string | null {
  return dataOwnerId(useMe());
}
