"use client";

import { createClient } from "@/lib/supabase/client";
import { readActAsCookie } from "@/lib/auth/actAs";

// Log out on this device only. Also stops this device's reminder notifications, so the
// next person who signs in here doesn't receive them.
export async function logout() {
  const supabase = createClient();
  if (readActAsCookie()) {
    await fetch("/api/admin/act-as", { method: "DELETE" }).catch(() => undefined);
  }
  try {
    const reg = await navigator.serviceWorker?.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe();
    }
  } catch {
    // push isn't available here: nothing to clean up
  }
  await supabase.auth.signOut({ scope: "local" });
  hardNavigate("/login");
}

// A full page load instead of client navigation: used when the signed-in identity changes
// (login, logout, act-as), so no cached data or browser client of the previous identity survives.
export function hardNavigate(path: string) {
  window.location.assign(path);
}
