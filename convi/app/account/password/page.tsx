"use client";

import { useState } from "react";
import { useMe } from "@/lib/me";
import { api } from "@/lib/api";
import { hardNavigate } from "@/lib/session";
import { safeNext } from "@/lib/sharing/kinds";
import { checkPassword, generatePassword, MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import AuthCard from "@/components/shell/AuthCard";
import { Checkbox } from "@/components/ui/Controls";
import PasswordField from "@/components/PasswordField";
import { Button } from "@/components/ui/Button";
import { Banner, ErrorText, ListSkeleton } from "@/components/ui/Display";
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
    <AuthCard
      title={forced ? "Choose your password" : "Change password"}
      back={forced ? undefined : { href: "/account", label: "Account" }}
    >
      {m.status === "loading" ? (
        <ListSkeleton rows={3} />
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {forced && <Banner tone="attn">The administrator set your password. Choose your own, or keep it.</Banner>}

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
            variant="ghost"
            icon="key"
            className="-ml-2"
            onClick={() => {
              const p = generatePassword(16);
              setNext(p);
              setAgain(p);
              toast.info("Strong password filled in. Tap the eye to see it, and save it in your password manager.");
            }}
          >
            Suggest a strong password
          </Button>

          <Checkbox label="Sign out my other devices" checked={others} onChange={(e) => setOthers(e.target.checked)} />

          <ErrorText>{error}</ErrorText>

          <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} loadingText="Saving...">
            Change password
          </Button>
          {forced && (
            <Button size="lg" className="w-full" onClick={keep} disabled={busy}>
              Keep my current password
            </Button>
          )}
          {forced && <LogoutButton className="w-full" variant="ghost" />}
        </form>
      )}
    </AuthCard>
  );
}
