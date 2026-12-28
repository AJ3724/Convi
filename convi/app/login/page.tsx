"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hardNavigate } from "@/lib/session";
import { safeNext } from "@/lib/sharing/kinds";
import { TextField } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { ErrorText } from "@/components/ui/Display";

// One message for every failure, so the page never reveals whether an email has an account
const GENERIC = "Email or password is incorrect.";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [fails, setFails] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reason") === "disabled") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after mount
      setNotice("This account has been disabled. Contact the administrator.");
    } else if (safeNext(params.get("next"))) {
      setNotice(
        "Sign in to see your invitation. No account yet? Accounts are created by the administrator only: ask the person who invited you."
      );
    }
  }, []);

  // countdown while backing off after repeated failures
  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [waitUntil]);
  const wait = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (Date.now() < waitUntil) return;
    setLoading(true);
    setError("");
    setNotice("");

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });

    if (error) {
      const n = fails + 1;
      setFails(n);
      if (n >= 3) {
        const until = Date.now() + Math.min(60, 5 * 2 ** (n - 3)) * 1000;
        setWaitUntil(until);
        setNow(Date.now());
      }
      setError(/rate|too many/i.test(error.message) ? "Too many attempts. Wait a minute and try again." : GENERIC);
      setLoading(false);
      return;
    }

    // full load: the proxy checks disabled / must-change and nothing from a previous account stays in memory
    // back to the invitation that sent us here, if any (only /invite/<token> is accepted)
    hardNavigate(safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/dashboard");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-gray-300 p-5 sm:p-6 dark:border-gray-700"
        noValidate
      >
        <div>
          <h1 className="text-3xl font-bold">Convi</h1>
          <p className="text-sm text-muted">Sign in to your hub</p>
        </div>

        {notice && (
          <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            {notice}
          </p>
        )}

        <TextField
          label="Email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="Password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <ErrorText>{error}</ErrorText>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          loading={loading}
          loadingText="Signing in..."
          disabled={!email.trim() || !password || wait > 0}
        >
          {wait > 0 ? `Try again in ${wait}s` : "Sign in"}
        </Button>

        <p className="text-xs text-muted">
          Forgot your password? Ask the administrator to reset it for you.
        </p>
      </form>
    </main>
  );
}
