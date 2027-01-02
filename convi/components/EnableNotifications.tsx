"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useMe } from "@/lib/me";
import { Switch } from "@/components/ui/Controls";
import { IconBadge } from "@/components/ui/Icon";
import { ErrorText } from "@/components/ui/Display";

type Status = "checking" | "unsupported" | "off" | "on" | "denied" | "working";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function EnableNotifications() {
  const supabase = useMemo(() => createClient(), []);
  const [status, setStatus] = useState<Status>("checking");
  const [error, setError] = useState("");
  const me = useMe();

  useEffect(() => {
    async function check() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        return setStatus("unsupported");
      }
      if (Notification.permission === "denied") return setStatus("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setStatus(sub ? "on" : "off");
    }
    check().catch(() => setStatus("unsupported"));
  }, []);

  async function enable() {
    setError("");
    setStatus("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setStatus("denied");

      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!
          ),
        });
      }

      const json = sub.toJSON();
      const { error } = await supabase.from("push_subscriptions").upsert(
        {
          endpoint: json.endpoint!,
          p256dh: json.keys!.p256dh,
          auth: json.keys!.auth,
        },
        { onConflict: "endpoint" }
      );
      if (error) throw new Error(error.message);
      setStatus("on");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("off");
    }
  }

  async function disable() {
    setError("");
    setStatus("working");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        if (error) throw new Error(error.message);
        await sub.unsubscribe();
      }
      setStatus("off");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("on");
    }
  }

  if (status === "checking") return null;
  // while viewing someone else's data, this device must not subscribe to their reminders
  if (me.acting) return null;

  const sub =
    status === "unsupported"
      ? "Not supported here. On iPhone, add Convi to the Home Screen first."
      : status === "denied"
        ? "Blocked. Allow notifications in the site settings, then reload."
        : status === "on"
          ? "On for this device"
          : status === "working"
            ? "Working..."
            : "Off for this device";

  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex min-h-16 items-center gap-3 px-4 py-2.5">
        <IconBadge name="bell" tone="neutral" size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink">Reminder notifications</p>
          <p className="text-[13px] text-muted">{sub}</p>
        </div>
        <Switch
          label="Reminder notifications on this device"
          checked={status === "on"}
          disabled={status === "unsupported" || status === "denied" || status === "working"}
          onChange={(v) => (v ? enable() : disable())}
        />
      </div>
      {error && (
        <div className="border-t border-divider px-4 py-2.5">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </div>
  );
}
