"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { hardNavigate } from "@/lib/session";
import { ROLE_LABEL, type Account, type Role } from "@/lib/auth/roles";
import { checkPassword, generatePassword, MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import PageHeader from "@/components/PageHeader";
import PasswordField from "@/components/PasswordField";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Avatar, Badge, EmptyState, ErrorText, ListSkeleton, RoleBadge, SectionLabel } from "@/components/ui/Display";
import { Checkbox, SegmentedControl } from "@/components/ui/Controls";
import { ListRow } from "@/components/ui/List";
import { SearchField, SelectField, TextField } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cx, pageClass } from "@/components/ui/styles";
import { copyText } from "@/lib/places";

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString() : "never");
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "never");

/* ---------- a temporary password, shown once ---------- */

function OnceSecret({ secret, email, onClose }: { secret: string | null; email: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Sheet
      open={!!secret}
      onClose={onClose}
      dismissable={false}
      title="Temporary password"
      description={`For ${email}. It is shown only now: it isn't saved anywhere and can't be shown again.`}
      footer={
        <Button variant="primary" className="flex-1" onClick={onClose}>
          I&apos;ve saved it
        </Button>
      }
    >
      <p className="select-all break-all rounded-xl border border-line bg-ground p-4 text-center font-mono text-xl tracking-wide text-ink">
        {secret}
      </p>
      <Button
        className="w-full"
        icon={copied ? "check" : "copy"}
        onClick={async () => {
          if (!secret) return;
          await copyText(secret);
          setCopied(true);
        }}
      >
        {copied ? "Copied" : "Copy password"}
      </Button>
      <p className="text-sm text-muted">
        Give it to the person privately. They will be asked to choose their own password when they sign in.
      </p>
    </Sheet>
  );
}

/* ---------- password choice used by create and reset ---------- */

type PwMode = "generate" | "type";

function PasswordChoice({
  mode,
  setMode,
  value,
  setValue,
  email,
  mustChange,
  setMustChange,
  error,
}: {
  mode: PwMode;
  setMode: (m: PwMode) => void;
  value: string;
  setValue: (v: string) => void;
  email: string;
  mustChange: boolean;
  setMustChange: (v: boolean) => void;
  error?: string | null;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-semibold text-ink-2">Password</legend>
      <SegmentedControl
        label="Password"
        mode="radio"
        value={mode}
        onChange={setMode}
        items={[
          { id: "generate", label: "Generate" },
          { id: "type", label: "Type one" },
        ]}
      />
      {mode === "generate" && <p className="text-[13px] text-muted">A temporary password is made and shown once.</p>}
      {mode === "type" && (
        <>
          <PasswordField
            label="New password"
            value={value}
            onChange={setValue}
            autoComplete="new-password"
            error={error ?? (value ? checkPassword(value, email) : null)}
            hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          />
          <Button icon="refresh" onClick={() => setValue(generatePassword())}>
            Suggest one
          </Button>
        </>
      )}
      <Checkbox checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} label="Require a password change at next login" />
    </fieldset>
  );
}

/* ---------- create account ---------- */

function CreateSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (email: string, temp: string | null) => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("user");
  const [mode, setMode] = useState<PwMode>("generate");
  const [pw, setPw] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const emailErr = touched && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? "Enter a valid email." : null;
  const nameErr = touched && !name.trim() ? "Enter a name." : null;

  function reset() {
    setEmail("");
    setName("");
    setRole("user");
    setMode("generate");
    setPw("");
    setMustChange(true);
    setError("");
    setTouched(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    setError("");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !name.trim()) return;
    if (mode === "type" && checkPassword(pw, email)) return;
    setBusy(true);
    const r = await api<{ id: string; tempPassword?: string }>("/api/admin/accounts", {
      method: "POST",
      body: {
        email: email.trim(),
        displayName: name.trim(),
        role,
        password: mode === "type" ? pw : undefined,
        mustChange,
      },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onCreated(email.trim().toLowerCase(), r.data.tempPassword ?? null);
    reset();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Create account"
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-account" variant="primary" className="flex-1" loading={busy} loadingText="Creating...">
            Create account
          </Button>
        </>
      }
    >
      <form id="create-account" onSubmit={submit} className="space-y-3" noValidate>
        <TextField
          data-autofocus
          label="Email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailErr}
        />
        <TextField label="Display name" value={name} onChange={(e) => setName(e.target.value)} error={nameErr} />
        <SelectField label="Role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="user">{ROLE_LABEL.user}</option>
          <option value="super_admin">{ROLE_LABEL.super_admin}</option>
        </SelectField>
        <PasswordChoice
          mode={mode}
          setMode={setMode}
          value={pw}
          setValue={setPw}
          email={email}
          mustChange={mustChange}
          setMustChange={setMustChange}
          error={touched && mode === "type" ? checkPassword(pw, email) : null}
        />
        <ErrorText>{error}</ErrorText>
      </form>
    </Sheet>
  );
}

/* ---------- one account: details and actions ---------- */

function AccountSheet({
  account,
  me,
  onClose,
  onChanged,
  onSecret,
}: {
  account: Account | null;
  me: string;
  onClose: () => void;
  onChanged: () => void;
  onSecret: (email: string, secret: string) => void;
}) {
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [panel, setPanel] = useState<"main" | "edit" | "password">("main");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<PwMode>("generate");
  const [pw, setPw] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const a = account;
  const self = a?.user_id === me;

  useEffect(() => {
    if (!a) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form when another account is opened
    setPanel("main");
    setName(a.display_name);
    setEmail(a.email);
    setMode("generate");
    setPw("");
    setMustChange(true);
    setError("");
  }, [a]);

  if (!a) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  async function run(label: string, url: string, method: string, body?: unknown, ok?: string) {
    setBusy(label);
    setError("");
    const r = await api<Record<string, unknown>>(url, { method, body });
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      toast.error(r.error);
      return null;
    }
    if (ok) toast.success(ok);
    onChanged();
    return r.data;
  }

  const base = `/api/admin/accounts/${a.user_id}`;

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Enter a name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Enter a valid email.");
    const r = await run("edit", base, "PATCH", { displayName: name.trim(), email: email.trim() }, "Account updated.");
    if (r) setPanel("main");
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    const pwErr = mode === "type" ? checkPassword(pw, a!.email) : null;
    if (pwErr) return setError(pwErr);
    const r = await run(
      "password",
      `${base}/password`,
      "POST",
      { password: mode === "type" ? pw : undefined, mustChange },
      "Password reset. They have been signed out everywhere."
    );
    if (!r) return;
    setPanel("main");
    if (typeof r.tempPassword === "string") onSecret(a!.email, r.tempPassword);
  }

  async function toggleDisabled() {
    if (!a!.disabled) {
      const ok = await dialogs.confirm({
        title: `Disable ${a!.display_name || a!.email}?`,
        message: "They are signed out everywhere and can't sign in. Their data is kept. You can enable the account again at any time.",
        confirmLabel: "Disable",
        danger: true,
      });
      if (!ok) return;
    }
    await run("disable", base, "PATCH", { disabled: !a!.disabled }, a!.disabled ? "Account enabled." : "Account disabled.");
  }

  async function changeRole(role: Role) {
    const promote = role === "super_admin";
    const ok = await dialogs.confirm({
      title: promote ? "Make super admin?" : "Remove super admin?",
      message: promote
        ? `${a!.email} will be able to manage every account, open anyone's data and see the audit log.`
        : `${a!.email} becomes a normal user.`,
      confirmLabel: promote ? "Make super admin" : "Demote",
      danger: promote,
    });
    if (ok) await run("role", base, "PATCH", { role }, promote ? "Promoted to super admin." : "Demoted to user.");
  }

  async function openAs() {
    const ok = await dialogs.confirm({
      title: `Open ${a!.display_name || a!.email}'s account?`,
      message:
        "You'll see and can edit their notes, contacts, folders, places and maps until you tap Exit. This is recorded in the audit log and shown to them in their account history.",
      confirmLabel: "Open their data",
    });
    if (!ok) return;
    const r = await run("actas", "/api/admin/act-as", "POST", { userId: a!.user_id });
    if (r) hardNavigate("/dashboard");
  }

  async function importFile(f: File) {
    if (f.size > 5 * 1024 * 1024) return toast.error("That file is larger than 5 MB.");
    let body: unknown;
    try {
      body = JSON.parse(await f.text());
    } catch {
      return toast.error("That file isn't valid JSON. Use the data.json from inside an export ZIP.");
    }
    const ok = await dialogs.confirm({
      title: `Import into ${a!.email}?`,
      message: "The rows are added to this account with new ids. Nothing that already exists is changed or replaced.",
      confirmLabel: "Import",
    });
    if (!ok) return;
    setBusy("import");
    const r = await api<{ inserted: Record<string, number>; skipped: Record<string, number>; errors: string[] }>(
      `${base}/import`,
      { method: "POST", body }
    );
    setBusy(null);
    if (!r.ok) return toast.error(r.error);
    const added = Object.values(r.data.inserted).reduce((x, y) => x + y, 0);
    const skipped = Object.values(r.data.skipped).reduce((x, y) => x + y, 0);
    toast.success(`Imported ${added} rows${skipped ? `, ${skipped} skipped` : ""}.`);
    if (r.data.errors.length) setError(`Some rows were skipped: ${r.data.errors.slice(0, 3).join(" · ")}`);
  }

  async function remove() {
    const choice = await dialogs.choose({
      title: `Delete ${a!.email}?`,
      message:
        "This permanently deletes the account AND all of its data: notes, contacts, folders, places, maps and reminders. Everything they shared stops being shared, and groups they own are deleted. It can't be undone.\n\nYou can export the data first, or disable the account instead, which keeps everything.",
      confirmLabel: "Continue to delete",
      altLabel: "Disable instead",
      danger: true,
    });
    if (choice === "alt") {
      if (!a!.disabled) await run("disable", base, "PATCH", { disabled: true }, "Account disabled.");
      return;
    }
    if (choice !== "ok") return;
    const ok = await dialogs.typedConfirm({
      title: "Type the email to delete",
      message: "Last check. Everything this account owns is deleted.",
      expected: a!.email,
      label: `Type ${a!.email}`,
      confirmLabel: "Delete forever",
      danger: true,
    });
    if (!ok) return;
    const r = await run("delete", base, "DELETE", { confirm: a!.email }, "Account and data deleted.");
    if (r) onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={a.display_name || a.email}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <span className="break-all">{a.email}</span>
          <RoleBadge role={a.role} />
          {a.disabled ? <Badge tone="danger">Disabled</Badge> : <Badge tone="primary">Active</Badge>}
          {a.must_change_password && <Badge tone="attn">Must change password</Badge>}
        </span>
      }
    >
      <p className="text-[13px] text-muted">
        Created {day(a.created_at)} · Last sign-in {when(a.last_sign_in_at)}
      </p>
      <ErrorText>{error}</ErrorText>

      {panel === "edit" && (
        <form onSubmit={saveEdit} className="space-y-3">
          <TextField data-autofocus label="Display name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label="Email" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setPanel("main")}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={busy === "edit"}>
              Save
            </Button>
          </div>
        </form>
      )}

      {panel === "password" && (
        <form onSubmit={savePassword} className="space-y-3">
          <PasswordChoice
            mode={mode}
            setMode={setMode}
            value={pw}
            setValue={setPw}
            email={a.email}
            mustChange={mustChange}
            setMustChange={setMustChange}
          />
          <p className="text-[13px] text-muted">Existing passwords can&apos;t be seen: they are stored encrypted. You can only set a new one.</p>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setPanel("main")}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1" loading={busy === "password"}>
              Reset password
            </Button>
          </div>
        </form>
      )}

      {panel === "main" && (
        <div className="space-y-4">
          {!self && (
            <Button variant="primary" size="lg" icon="eye" className="w-full" onClick={openAs} loading={busy === "actas"}>
              Open as this user
            </Button>
          )}
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            <ListRow icon="edit" iconTone="neutral" title="Edit name or email" onClick={() => setPanel("edit")} />
            {!self && a.role !== "super_admin" && (
              <ListRow icon="key" iconTone="neutral" title="Reset password" onClick={() => setPanel("password")} />
            )}
            {self && <ListRow icon="key" iconTone="neutral" title="Change my password" href="/account/password" />}
            {!self && (
              <ListRow
                icon="shield"
                iconTone="neutral"
                title={a.role === "super_admin" ? "Demote to user" : "Make super admin"}
                sub={busy === "role" ? "Working…" : undefined}
                disabled={busy === "role"}
                onClick={() => changeRole(a.role === "super_admin" ? "user" : "super_admin")}
              />
            )}
            <ListRow icon="download" iconTone="neutral" title="Export data" sub="ZIP" href={`/api/export?user=${a.user_id}`} download />
            <ListRow
              icon="upload"
              iconTone="neutral"
              title="Import data.json"
              sub={busy === "import" ? "Importing…" : "Adds rows, never replaces"}
              disabled={busy === "import"}
              onClick={() => fileRef.current?.click()}
            />
          </ul>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Choose a data.json file to import"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) importFile(f);
            }}
          />
          {!self && (
            <div className="space-y-2 border-t border-divider pt-4">
              <p className="px-1 text-[13px] font-semibold uppercase tracking-[0.06em] text-danger">Danger zone</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button variant="danger" icon={a.disabled ? "check" : "ban"} onClick={toggleDisabled} loading={busy === "disable"}>
                  {a.disabled ? "Enable account" : "Disable account"}
                </Button>
                <Button variant="danger" icon="trash" onClick={remove} loading={busy === "delete"}>
                  Delete account and data
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

/* ---------- page ---------- */

export default function AdminPage() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ email: string; value: string } | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const r = await api<{ accounts: Account[]; me: string }>("/api/admin/accounts");
    if (!r.ok) return setError(r.error);
    setError("");
    setAccounts(r.data.accounts);
    setMe(r.data.me);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after an await inside load(), not synchronously
    load();
  }, [load]);

  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (accounts ?? [])
        .filter((a) => !q || a.email.toLowerCase().includes(q) || a.display_name.toLowerCase().includes(q))
        .sort((x, y) => Number(x.disabled) - Number(y.disabled) || x.email.localeCompare(y.email)),
    [accounts, q]
  );
  const open = accounts?.find((a) => a.user_id === openId) ?? null;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Admin"
        sub={accounts ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}` : undefined}
        actions={
          <>
            <ButtonLink href="/admin/audit" icon="history" aria-label="Audit log">
              <span className="hidden sm:inline">Audit log</span>
            </ButtonLink>
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              Create
            </Button>
          </>
        }
      />

      <SearchField label="Search accounts" placeholder="Search name or email" value={search} onChange={setSearch} />

      <ErrorText>{error}</ErrorText>

      {accounts === null ? (
        !error && <ListSkeleton rows={4} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon="sharing"
          title={accounts.length ? "No account matches your search" : "No accounts yet"}
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              Create account
            </Button>
          }
        />
      ) : (
        <section className="space-y-2" aria-labelledby="accounts">
          <SectionLabel id="accounts">Accounts</SectionLabel>
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            {shown.map((a) => (
              <ListRow
                key={a.user_id}
                className={cx(a.disabled && "opacity-70")}
                icon={<Avatar name={a.display_name || a.email} tone={a.role === "super_admin" ? "primary" : "neutral"} />}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words">{a.display_name || a.email}</span>
                    {a.user_id === me && <Badge tone="primary">You</Badge>}
                    <RoleBadge role={a.role} />
                    {a.disabled && <Badge tone="danger">Disabled</Badge>}
                    {a.must_change_password && <Badge tone="attn">Temp password</Badge>}
                  </span>
                }
                sub={
                  <>
                    <span className="block break-all">{a.email}</span>
                    <span className="block">Last sign-in {when(a.last_sign_in_at)}</span>
                  </>
                }
                onClick={() => setOpenId(a.user_id)}
              />
            ))}
          </ul>
        </section>
      )}

      <CreateSheet
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(email, temp) => {
          setCreating(false);
          toast.success(`Account created for ${email}.`);
          if (temp) setSecret({ email, value: temp });
          load();
        }}
      />
      {open && (
        <AccountSheet
          account={open}
          me={me}
          onClose={() => setOpenId(null)}
          onChanged={load}
          onSecret={(email, value) => setSecret({ email, value })}
        />
      )}
      <OnceSecret secret={secret?.value ?? null} email={secret?.email ?? ""} onClose={() => setSecret(null)} />
    </main>
  );
}
