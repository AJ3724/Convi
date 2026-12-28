"use client";

import { useState } from "react";
import { useMe } from "@/lib/me";
import { api } from "@/lib/api";
import { hardNavigate } from "@/lib/session";
import { safeNext } from "@/lib/sharing/kinds";
import { checkPassword, generatePassword, MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import PageHeader from "@/components/PageHeader";
import PasswordField from "@/components/PasswordField";
import { Button } from "@/components/ui/Button";
import { ErrorText, ListSkeleton } from "@/components/ui/Display";
import { pageClass } from "@/components/ui/styles";
import { useToast } from "@/components/ui/Toast";
import LogoutButton from "@/components/LogoutButton";

export default function ChangePasswordPage() {
  const m = useMe();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [others, setOthers] = useState(true);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const forced = Boolean(m.profile?.must_change_password);
  const policyErr = next ? checkPassword(next, m.email) : null;
  const matchErr = again && again !== next ? "The two passwords don't match." : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError("");
    if (!forced && !current) return setError("Enter your current password.");
    if (checkPassword(next, m.email) || next !== again) return;
    setBusy(true);
    const r = await api<{ changed: boolean }>("/api/account/password", {
      method: "POST",
      body: { current, next, signOutOthers: others },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success("Password changed.");
    hardNavigate(safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/dashboard");
  }

  async function keep() {
    setError("");
    setBusy(true);
    const r = await api<{ changed: boolean }>("/api/account/password", { method: "POST", body: { keep: true } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success("You'll keep using the password you were given.");
    hardNavigate(safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/dashboard");
  }

  return (
    <main className={pageClass}>
      <PageHeader title="Change password" back={forced ? undefined : "/account"} />

      {m.status === "loading" ? (
        <ListSkeleton rows={3} className="h-14" />
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {forced && (
            <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              You signed in with a password set by the administrator. Choose your own password, or keep the one you
              were given.
            </p>
          )}

          {!forced && (
            <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
          )}
          <PasswordField
            label="New password"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            error={touched || next.length >= MIN_PASSWORD_LENGTH ? policyErr : null}
            hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          />
          <PasswordField
            label="Repeat new password"
            value={again}
            onChange={setAgain}
            autoComplete="new-password"
            error={touched || again.length >= next.length ? matchErr : null}
          />
          <Button
            onClick={() => {
              const p = generatePassword(16);
              setNext(p);
              setAgain(p);
              toast.info("Strong password filled in. Tap Show to see it, and save it in your password manager.");
            }}
          >
            🎲 Suggest a strong password
          </Button>

          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="h-6 w-6" checked={others} onChange={(e) => setOthers(e.target.checked)} />
            Sign out my other devices
          </label>

          <ErrorText>{error}</ErrorText>

          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} loadingText="Saving...">
            Change password
          </Button>
          {forced && (
            <Button size="lg" className="w-full" onClick={keep} disabled={busy}>
              Keep my current password
            </Button>
          )}
          {forced && <LogoutButton className="w-full" />}
        </form>
      )}
    </main>
  );
}
