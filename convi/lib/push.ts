import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendNotification, setVapidDetails } from "web-push";

export type PushPayload = { title: string; body: string; url: string };
type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

let configured: boolean | null = null;
// false when the VAPID keys aren't set (push is then simply skipped)
export function pushReady(): boolean {
  if (configured !== null) return configured;
  const subject = process.env.VAPID_SUBJECT;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !pub || !priv) return (configured = false);
  setVapidDetails(subject, pub, priv);
  return (configured = true);
}

export async function subscriptionsOf(admin: SupabaseClient, userIds: string[]) {
  const byUser = new Map<string, Sub[]>();
  if (!userIds.length) return { byUser, error: null as string | null };
  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (error) return { byUser, error: error.message };
  for (const s of (data ?? []) as Sub[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
  return { byUser, error: null as string | null };
}

// Sends to every device of ONE user; removes devices that are gone. Returns how many got it.
export async function pushToDevices(admin: SupabaseClient, subs: Sub[], payload: PushPayload): Promise<number> {
  if (!pushReady()) return 0;
  const body = JSON.stringify(payload);
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
        delivered++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
      }
    })
  );
  return delivered;
}

export async function pushToUser(admin: SupabaseClient, userId: string, payload: PushPayload): Promise<number> {
  const { byUser, error } = await subscriptionsOf(admin, [userId]);
  if (error) return 0;
  return pushToDevices(admin, byUser.get(userId) ?? [], payload);
}
