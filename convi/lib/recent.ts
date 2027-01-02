"use client";

import { useSyncExternalStore } from "react";

// "Recently opened" on this device only (localStorage, per signed-in user). Nothing is stored on the server.
export type RecentItem = { href: string; title: string; at: number };

const MAX = 8;
const key = (userId: string) => `convi:recent:${userId}`;
const listeners = new Set<() => void>();
const cache = new Map<string, RecentItem[]>();
const EMPTY: RecentItem[] = [];

function read(userId: string): RecentItem[] {
  if (cache.has(userId)) return cache.get(userId)!;
  let list: RecentItem[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(key(userId)) ?? "[]");
    if (Array.isArray(raw))
      list = raw.filter((r) => r && typeof r.href === "string" && typeof r.title === "string").slice(0, MAX);
  } catch {
    list = [];
  }
  cache.set(userId, list);
  return list;
}

// Only detail screens are worth remembering
export const isRecentPath = (path: string) =>
  /^\/folders\/(single|district\/[^/]+|[0-9a-f-]{36})$/i.test(path) || /^\/notes\/[0-9a-f-]{36}(\/[0-9a-f-]{36})?$/i.test(path);

export function recordRecent(userId: string, href: string, title: string) {
  const t = title.trim();
  if (!t || !isRecentPath(href)) return;
  const list = [{ href, title: t.slice(0, 120), at: Date.now() }, ...read(userId).filter((r) => r.href !== href)].slice(0, MAX);
  cache.set(userId, list);
  try {
    localStorage.setItem(key(userId), JSON.stringify(list));
  } catch {
    /* storage full or blocked: keep it in memory */
  }
  listeners.forEach((l) => l());
}

export function forgetRecent(userId: string, href: string) {
  const list = read(userId).filter((r) => r.href !== href);
  cache.set(userId, list);
  try {
    localStorage.setItem(key(userId), JSON.stringify(list));
  } catch {}
  listeners.forEach((l) => l());
}

export function useRecent(userId: string | null): RecentItem[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (userId ? read(userId) : EMPTY),
    () => EMPTY
  );
}
