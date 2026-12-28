"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { cleanName, type CustomCadaster } from "@/lib/areaSearch";
import { collator, dbError } from "@/lib/places";
import { dataOwnerId, useMe } from "@/lib/me";

// The user's own cadasters (villages missing from lib/areas.ts), cached for the whole session.

type State = { list: CustomCadaster[]; error: string; loaded: boolean };

const EMPTY: State = { list: [], error: "", loaded: false };
let state: State = EMPTY;
let inflight: Promise<void> | null = null;
// whose list this is (me, or the account an admin opened); never someone who shares with me
let owner: string | null = null;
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
  const who = owner;
  if (!who) return Promise.resolve();
  inflight = (async () => {
    // only my own rows: RLS also lets through cadasters of people who share their Folders with me
    const { data, error } = await createClient()
      .from("custom_cadasters")
      .select("id, district, name")
      .eq("user_id", who);
    if (error) setState({ ...state, error: dbError(error.message), loaded: true });
    else {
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
  const id = dataOwnerId(useMe());
  useEffect(() => {
    if (!id) return;
    if (id !== owner) {
      owner = id;
      setState(EMPTY);
    }
    if (!state.loaded) refreshCustomCadasters();
  }, [id]);
  return s;
}

const isDuplicate = (e: { code?: string }) => e.code === "23505";

// Idempotent: an existing name (any case or spacing) counts as success.
export async function addCustomCadaster(district: string, name: string): Promise<string | null> {
  const n = cleanName(name);
  if (!n) return null;
  const { error } = await createClient().from("custom_cadasters").insert({ district, name: n });
  if (error && !isDuplicate(error)) {
    const msg = dbError(error.message);
    setState({ ...state, error: msg });
    return msg;
  }
  await refreshCustomCadasters();
  return null;
}

export async function renameCustomCadaster(id: string, name: string): Promise<string | null> {
  const { error } = await createClient()
    .from("custom_cadasters")
    .update({ name: cleanName(name) })
    .eq("id", id);
  if (error) {
    return isDuplicate(error) ? "You already have a cadaster with that name." : dbError(error.message);
  }
  await refreshCustomCadasters();
  return null;
}

export async function deleteCustomCadaster(id: string): Promise<string | null> {
  const { error } = await createClient().from("custom_cadasters").delete().eq("id", id);
  if (error) return dbError(error.message);
  await refreshCustomCadasters();
  return null;
}
