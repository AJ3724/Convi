"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { api } from "@/lib/api";
import { cleanName, type CustomCadaster } from "@/lib/areaSearch";
import { collator } from "@/lib/places";
import { isMissingRelation } from "@/lib/auth/roles";
import { useMe } from "@/lib/me";

// Cadasters (villages missing from lib/areas.ts) that users added. One list shared by everyone:
// anyone adds, only the super admin renames or deletes. Cached for the whole session.

export const CADASTER_MIGRATION_MSG =
  "Run supabase/migrations/20270102090000_shared_cadasters.sql in Supabase first.";

type State = { list: CustomCadaster[]; error: string; loaded: boolean };

const EMPTY: State = { list: [], error: "", loaded: false };
let state: State = EMPTY;
let inflight: Promise<void> | null = null;
let signedInAs: string | null = null;
const listeners = new Set<() => void>();

function setState(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function refreshCustomCadasters(): Promise<void> {
  if (inflight) return inflight;
  if (!signedInAs) return Promise.resolve();
  inflight = (async () => {
    const { data, error } = await createClient().from("shared_cadasters").select("id, district, name");
    if (error) {
      setState({ ...state, error: isMissingRelation(error) ? CADASTER_MIGRATION_MSG : error.message, loaded: true });
    } else {
      const list = ((data ?? []) as CustomCadaster[]).sort(
        (a, b) => collator.compare(a.district, b.district) || collator.compare(a.name, b.name)
      );
      setState({ list, error: "", loaded: true });
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function useCustomCadasters(): State {
  const s = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const id = useMe().id;
  useEffect(() => {
    if (!id) return;
    if (id !== signedInAs) {
      signedInAs = id;
      setState(EMPTY);
    }
    if (!state.loaded) refreshCustomCadasters();
  }, [id]);
  return s;
}

// Idempotent: an existing name (any case or spacing) counts as success.
export async function addCustomCadaster(district: string, name: string): Promise<string | null> {
  const n = cleanName(name);
  if (!n) return null;
  const r = await api<{ name: string }>("/api/cadasters", { method: "POST", body: { district, name: n } });
  if (!r.ok) {
    setState({ ...state, error: r.error });
    return r.error;
  }
  await refreshCustomCadasters();
  return null;
}

// Super admin only (the server checks). Every user's places that use the old name follow.
export async function renameCustomCadaster(
  id: string,
  name: string
): Promise<{ error: string } | { name: string; merged: boolean; places: number }> {
  const r = await api<{ name: string; merged: boolean; places: number }>(`/api/cadasters/${id}`, {
    method: "PATCH",
    body: { name: cleanName(name) },
  });
  if (!r.ok) return { error: r.error };
  await refreshCustomCadasters();
  return r.data;
}

export async function deleteCustomCadaster(id: string): Promise<string | null> {
  const r = await api<{ ok: true }>(`/api/cadasters/${id}`, { method: "DELETE" });
  if (!r.ok) return r.error;
  await refreshCustomCadasters();
  return null;
}
