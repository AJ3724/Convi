import { createBrowserClient } from "@supabase/ssr";
import { readActAsCookie } from "@/lib/auth/actAs";

// The browser client is a singleton, so the act-as header is fixed for the page's
// lifetime. Starting or ending act-as reloads the page to pick up the change.
export function createClient() {
  const actAs = readActAsCookie();
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    actAs ? { global: { headers: { "x-act-as": actAs } } } : undefined
  );
}
