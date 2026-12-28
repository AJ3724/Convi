"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ViewingContext } from "@/lib/viewing";

// Stale-while-revalidate for page data. Going back to a page shows the last data at once
// and refreshes it in the background. The cache lives in memory only: login, logout and
// act-as do a full page load, so one account's data never shows for another.

type Result<T> = { data: T; error: null } | { data: null; error: string };
type Entry = { data: unknown; at: number };

const cache = new Map<string, Entry>();

export function clearQueryCache(prefix = "") {
  for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
}

type State<T> = { key: string; data: T | undefined; error: string; loading: boolean };

export function useCachedQuery<T>(rawKey: string | null, fetcher: () => Promise<Result<T>>) {
  // while looking at someone else's screens, their data is cached apart from mine
  const viewing = useContext(ViewingContext);
  const key = rawKey && viewing ? `view:${viewing.ownerId}:${rawKey}` : rawKey;
  const fetchRef = useRef(fetcher);
  useEffect(() => {
    fetchRef.current = fetcher;
  });

  const fromCache = (k: string | null): State<T> => {
    const hit = k ? cache.get(k) : undefined;
    return { key: k ?? "", data: hit?.data as T | undefined, error: "", loading: !hit };
  };
  const [state, setState] = useState<State<T>>(() => fromCache(key));
  // a new key (e.g. another folder) starts from its own cached data
  const current = state.key === (key ?? "") ? state : fromCache(key);

  const reload = useCallback(async () => {
    if (!key) return;
    const r = await fetchRef.current();
    if (r.error !== null) {
      setState((s) => ({ ...(s.key === key ? s : fromCache(key)), key, error: r.error!, loading: false }));
      return;
    }
    cache.set(key, { data: r.data, at: Date.now() });
    setState({ key, data: r.data, error: "", loading: false });
    // fromCache only reads the module cache
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Update the data in place (after a save or delete) without refetching everything
  const mutate = useCallback(
    (update: (d: T) => T) => {
      if (!key) return;
      setState((s) => {
        const base = s.key === key ? s : fromCache(key);
        if (base.data === undefined) return base;
        const data = update(base.data);
        cache.set(key, { data, at: Date.now() });
        return { ...base, key, data };
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );

  const setError = useCallback((error: string) => setState((s) => ({ ...s, error })), []);

  return { data: current.data, error: current.error, loading: current.loading, reload, mutate, setError };
}
