"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Badge, EmptyState } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cardClass, cx } from "@/components/ui/styles";
import { api } from "@/lib/api";
import {
  viewersOf,
  type ConnectionOverview,
  type GroupMember,
  type GroupOverview,
  type MyInvitation,
  type Overview,
  type RequestIn,
} from "@/lib/sharing/client";
import {
  SECTIONS,
  SECTION_ICON,
  SECTION_LABEL,
  SENSITIVE_SECTIONS,
  SENSITIVE_WARNING,
  sectionList,
  sortSections,
  type Section,
} from "@/lib/sharing/kinds";
import { SectionChips, SectionSwitches } from "@/components/sharing/SectionSwitches";

type Act = (key: string, url: string, body: unknown, done?: string, method?: string) => Promise<boolean>;

function useAct(onChanged: () => void): { busy: string; act: Act } {
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const act: Act = async (key, url, body, done, method = "PUT") => {
    setBusy(key);
    const r = await api(url, { method, body });
    setBusy("");
    if (!r.ok) {
      toast.error(r.error);
      onChanged(); // show the real state again
      return false;
    }
    if (done) toast.success(done);
    onChanged();
    return true;
  };
  return { busy, act };
}

// Turning on contacts or emails: other people's details, so the owner confirms first
function useSensitiveCheck() {
  const dialogs = useDialogs();
  return async (s: Section, on: boolean, who: string) =>
    !on ||
    !SENSITIVE_SECTIONS.includes(s) ||
    dialogs.confirm({
      title: `Let ${who} see your ${SECTION_LABEL[s]}?`,
      message: SENSITIVE_WARNING,
      confirmLabel: `Turn on ${SECTION_LABEL[s]}`,
    });
}

const names = (l: { name: string }[]) => (l.length === 0 ? "nobody" : l.map((x) => x.name).join(", "));

// "My access settings": what other people may see of MY data. Each person controls only their own.
export default function AccessSettings({
  overview: o,
  invitations,
  onChanged,
}: {
  overview: Overview;
  invitations: MyInvitation[];
  onChanged: () => void;
}) {
  const dialogs = useDialogs();
  const { busy, act } = useAct(onChanged);
  const anyOn = o.groups.some((g) => g.members.some((m) => m.i_show.length)) || o.connections.some((c) => c.i_show.length);
  const links = invitations.filter((i) => i.type === "direct" && i.status === "pending");

  async function allOff() {
    const ok = await dialogs.confirm({
      title: "Turn everything off?",
      message: "Nobody, in any group or connection, can see anything of yours any more, starting right now (also on screens they have open). Groups and connections stay; you can turn things on again later.",
      confirmLabel: "Turn everything off",
      danger: true,
    });
    if (ok) await act("off", "/api/sharing/access/off", {}, "Everything is off. Nobody sees your data.", "POST");
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        You decide, per section, who can open your screens. Everything starts <strong>off</strong>. People only ever look;
        they can&apos;t change anything of yours. Your reminders and notifications are never shown to anyone.
      </p>

      {o.requests_in.length > 0 && <Requests list={o.requests_in} onChanged={onChanged} />}

      <WhoSeesWhat o={o} />

      {anyOn && (
        <Button variant="dangerSolid" size="lg" className="w-full" onClick={allOff} loading={busy === "off"}>
          ⛔ Turn everything off
        </Button>
      )}

      {o.groups.length === 0 && o.connections.length === 0 && (
        <EmptyState icon="🔒" title="Nobody to share with yet.">
          Invite a person, or create a group in the Groups tab, then come back here to choose what they may see.
        </EmptyState>
      )}

      {o.groups.map((g) => (
        <GroupAccessCard key={g.id} g={g} act={act} busy={busy} />
      ))}
      {o.connections.map((c) => (
        <ConnectionCard key={c.peer_id} c={c} act={act} busy={busy} />
      ))}

      {links.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Invitation links you sent</h2>
          <ul className="space-y-2">
            {links.map((i) => (
              <InviteRow key={i.invitation_id} i={i} act={act} busy={busy} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function WhoSeesWhat({ o }: { o: Overview }) {
  const rows = SECTIONS.map((s) => ({ s, v: viewersOf(o, s) })).filter((r) => r.v.length > 0);
  return (
    <section className={cx(cardClass, "space-y-2 p-3")} aria-labelledby="who-sees">
      <h2 id="who-sees" className="font-semibold">
        Who can see my data right now
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nobody. All your sections are private.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map(({ s, v }) => (
            <li key={s}>
              <span aria-hidden>{SECTION_ICON[s]} </span>
              <strong>{SECTION_LABEL[s]}</strong>:{" "}
              {[...new Set(v.map((x) => x.name))].join(", ")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Requests({ list, onChanged }: { list: RequestIn[]; onChanged: () => void }) {
  const dialogs = useDialogs();
  const { busy, act } = useAct(onChanged);

  async function approve(r: RequestIn) {
    let scope: "everyone" | "only" | null = null;
    if (r.mode === "same") {
      const c = await dialogs.choose({
        title: `Give ${SECTION_LABEL[r.section]} to everyone in "${r.group_name}"?`,
        message: `${r.requester_name} asked. Your group is set to "Same for everyone". "Only ${r.requester_name}" switches the group to "Different per member"; everyone else keeps exactly what they have now.`,
        confirmLabel: "Everyone in the group",
        altLabel: `Only ${r.requester_name}`,
      });
      if (c === "cancel") return;
      scope = c === "ok" ? "everyone" : "only";
    }
    if (SENSITIVE_SECTIONS.includes(r.section)) {
      const ok = await dialogs.confirm({ title: `Share your ${SECTION_LABEL[r.section]}?`, message: SENSITIVE_WARNING, confirmLabel: "Approve" });
      if (!ok) return;
    }
    await act(`req:${r.id}`, `/api/sharing/requests/${r.id}`, { action: "approve", scope }, "Approved. They can see it now.", "PATCH");
  }

  async function decline(r: RequestIn) {
    const ok = await dialogs.confirm({
      title: "Decline this request?",
      message: `${r.requester_name} can ask again after 24 hours.`,
      confirmLabel: "Decline",
    });
    if (ok) await act(`req:${r.id}`, `/api/sharing/requests/${r.id}`, { action: "decline" }, "Declined.", "PATCH");
  }

  return (
    <section className="space-y-2" aria-labelledby="requests-in">
      <h2 id="requests-in" className="font-semibold">
        Access requests <Badge tone="amber">{list.length}</Badge>
      </h2>
      {list.map((r) => (
        <div key={r.id} className={cx(cardClass, "space-y-2 border-amber-400 p-3")}>
          <p>
            <strong>{r.requester_name}</strong> asks to see your{" "}
            <strong>
              {SECTION_ICON[r.section]} {SECTION_LABEL[r.section]}
            </strong>
            {r.group_name ? <> (group &quot;{r.group_name}&quot;)</> : " (direct)"}.
          </p>
          {r.note && <p className="break-words text-sm italic text-muted">&ldquo;{r.note}&rdquo;</p>}
          <div className="flex gap-2">
            <Button variant="primary" className="flex-1" onClick={() => approve(r)} loading={busy === `req:${r.id}`}>
              Approve
            </Button>
            <Button className="flex-1" onClick={() => decline(r)} disabled={busy === `req:${r.id}`}>
              Decline
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function GroupAccessCard({ g, act, busy }: { g: GroupOverview; act: Act; busy: string }) {
  const dialogs = useDialogs();
  const sensitiveOk = useSensitiveCheck();
  const s = g.settings;
  const url = `/api/sharing/access/groups/${g.id}`;
  const late = g.members.filter((m) => s.late.includes(m.id));
  const current = g.members.filter((m) => !s.late.includes(m.id));
  const anyOn = g.members.some((m) => m.i_show.length > 0);
  const [open, setOpen] = useState<string | null>(null);

  async function toggleSame(sec: Section, on: boolean) {
    if (!(await sensitiveOk(sec, on, `everyone in "${g.name}"`))) return;
    const next = on ? [...s.sections, sec] : s.sections.filter((x) => x !== sec);
    await act(`g:${g.id}:${sec}`, url, { action: "sections", sections: next });
  }

  async function toggleCell(m: GroupMember, sec: Section, on: boolean) {
    if (!(await sensitiveOk(sec, on, m.name))) return;
    await act(`c:${g.id}:${m.id}:${sec}`, url, { action: "cell", member: m.id, section: sec, on });
  }

  async function toPerMember() {
    await act(`mode:${g.id}`, url, { action: "mode", mode: "per_member" }, "Now different per member. Everyone kept what they had.");
  }

  // Per member -> same: everyone gets every section anyone has now. Say exactly who gains what.
  async function toSame() {
    const target = sortSections([...new Set(g.members.flatMap((m) => m.i_show))]);
    const gains = g.members
      .map((m) => ({ m, add: target.filter((x) => !m.i_show.includes(x)) }))
      .filter((x) => x.add.length > 0);
    const ok = await dialogs.confirm({
      title: "Same for everyone?",
      message: (
        <div className="space-y-2 text-left">
          <p>Everyone in &quot;{g.name}&quot; will see: <strong>{sectionList(target)}</strong>.</p>
          {gains.length > 0 ? (
            <>
              <p>These people gain access:</p>
              <ul className="list-disc space-y-1 pl-5">
                {gains.map(({ m, add }) => (
                  <li key={m.id}>
                    <strong>{m.name}</strong>: {sectionList(add)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Nobody gains or loses anything.</p>
          )}
        </div>
      ),
      confirmLabel: gains.length ? "Yes, give them access" : "Switch",
      danger: gains.length > 0,
    });
    if (ok) await act(`mode:${g.id}`, url, { action: "mode", mode: "same", sections: target }, "Now the same for everyone.");
  }

  async function applyToNew(on: boolean) {
    if (on) {
      const ok = await dialogs.confirm({
        title: "Apply to people who join later?",
        message: `Anyone who joins "${g.name}" from now on, including through an open invitation link, will immediately see: ${sectionList(s.sections)}, and whatever you turn on later.`,
        confirmLabel: "Yes, apply to new members",
        danger: true,
      });
      if (!ok) return;
    }
    await act(`new:${g.id}`, url, { action: "options", applyToNew: on });
  }

  async function off() {
    const ok = await dialogs.confirm({
      title: `Turn everything off in "${g.name}"?`,
      message: "Nobody in this group sees anything of yours any more, starting right now.",
      confirmLabel: "Turn off",
      danger: true,
    });
    if (ok) await act(`off:${g.id}`, url, { action: "off" }, "Nothing of yours is visible in this group now.");
  }

  return (
    <section className={cx(cardClass, "space-y-3 p-3")} aria-label={`Access in group ${g.name}`}>
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">👥 {g.name}</h3>
        <span className="text-xs text-muted">
          {g.members.length} other member{g.members.length === 1 ? "" : "s"}
        </span>
      </div>

      {g.members.length === 0 ? (
        <p className="text-sm text-muted">Nobody else is in this group yet. Invite people from the Groups tab.</p>
      ) : (
        <>
          <div role="radiogroup" aria-label="Who sees what" className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-zinc-800">
            {(["same", "per_member"] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={s.mode === m}
                disabled={busy === `mode:${g.id}`}
                onClick={() => (s.mode === m ? undefined : m === "same" ? toSame() : toPerMember())}
                className={cx(
                  "min-h-11 rounded-lg px-2 text-sm font-medium",
                  s.mode === m ? "bg-white shadow dark:bg-zinc-950" : "text-muted"
                )}
              >
                {m === "same" ? "Same for everyone" : "Different per member"}
              </button>
            ))}
          </div>

          {s.mode === "same" ? (
            <>
              <SectionSwitches
                label={`What everyone in ${g.name} can see of mine`}
                value={s.sections}
                onToggle={toggleSame}
                busy={SECTIONS.find((x) => busy === `g:${g.id}:${x}`) ?? null}
              />
              <p className="text-xs text-muted">
                Can see this now: {names(current)}
                {late.length > 0 ? `. Not: ${names(late)} (joined later)` : ""}.
              </p>
              {late.map((m) => (
                <div key={m.id} className="flex items-center gap-2 rounded-xl bg-gray-100 p-2 text-sm dark:bg-zinc-900">
                  <span className="min-w-0 flex-1">
                    <strong>{m.name}</strong> joined later and sees nothing of yours.
                  </span>
                  <Button
                    onClick={() => act(`inc:${g.id}:${m.id}`, url, { action: "include", member: m.id }, `${m.name} now sees the same as everyone.`)}
                    loading={busy === `inc:${g.id}:${m.id}`}
                  >
                    Include
                  </Button>
                </div>
              ))}
              <label className="flex min-h-11 items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0"
                  checked={s.apply_to_new}
                  disabled={busy === `new:${g.id}`}
                  onChange={(e) => applyToNew(e.target.checked)}
                />
                <span>
                  Apply to people who join later
                  <span className="block text-xs text-muted">
                    Off: new members see nothing of yours until you include them.
                  </span>
                </span>
              </label>
            </>
          ) : (
            <>
              <p className="text-xs text-muted">Tap a person to choose what they can see. New members start with everything off.</p>
              <ul className="space-y-2">
                {g.members.map((m) => (
                  <li key={m.id} className="rounded-xl border border-gray-200 dark:border-gray-800">
                    <button
                      type="button"
                      aria-expanded={open === m.id}
                      onClick={() => setOpen(open === m.id ? null : m.id)}
                      className="flex min-h-12 w-full items-center gap-2 px-3 text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{m.name}</span>
                        <span className="block truncate text-xs text-muted">Sees: {sectionList(m.i_show)}</span>
                      </span>
                      <span aria-hidden className={cx("text-muted transition-transform", open === m.id && "rotate-180")}>
                        ▾
                      </span>
                    </button>
                    {open === m.id && (
                      <div className="border-t border-gray-200 p-3 dark:border-gray-800">
                        <SectionChips
                          who={m.name}
                          value={m.i_show}
                          onToggle={(sec, on) => toggleCell(m, sec, on)}
                          busy={SECTIONS.find((x) => busy === `c:${g.id}:${m.id}:${x}`) ?? null}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-6 w-6 shrink-0"
              checked={s.allow_copy}
              disabled={busy === `copy:${g.id}`}
              onChange={(e) => act(`copy:${g.id}`, url, { action: "options", allowCopy: e.target.checked })}
            />
            <span>
              Let them copy into their own account
              <span className="block text-xs text-muted">Folders, maps, hot locations and notes. Never contacts or emails.</span>
            </span>
          </label>

          {anyOn && (
            <Button variant="danger" className="w-full" onClick={off} loading={busy === `off:${g.id}`}>
              Turn everything off in this group
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function ConnectionCard({ c, act, busy }: { c: ConnectionOverview; act: Act; busy: string }) {
  const dialogs = useDialogs();
  const sensitiveOk = useSensitiveCheck();
  const url = `/api/sharing/access/direct/${c.peer_id}`;

  async function toggle(sec: Section, on: boolean) {
    if (!(await sensitiveOk(sec, on, c.name))) return;
    await act(`d:${c.peer_id}:${sec}`, url, { action: "set", section: sec, on });
  }

  async function disconnect() {
    const ok = await dialogs.confirm({
      title: `Disconnect from ${c.name}?`,
      message: `${c.name} stops seeing anything of yours, and you stop seeing anything of theirs, right away. Groups you share are not affected. To connect again, one of you sends a new invitation.`,
      confirmLabel: "Disconnect",
      danger: true,
    });
    if (ok) await act(`dc:${c.peer_id}`, url, undefined, "Disconnected.", "DELETE");
  }

  return (
    <section className={cx(cardClass, "space-y-3 p-3")} aria-label={`Access with ${c.name}`}>
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-semibold">👤 {c.name}</h3>
        <Badge tone="gray">Direct</Badge>
        {!c.active && <Badge tone="red">Disabled</Badge>}
      </div>
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">What {c.name} can see of mine</h4>
        <SectionSwitches
          label={`What ${c.name} can see of mine`}
          value={c.i_show}
          onToggle={toggle}
          busy={SECTIONS.find((x) => busy === `d:${c.peer_id}:${x}`) ?? null}
        />
      </div>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-6 w-6 shrink-0"
          checked={c.allow_copy}
          disabled={busy === `dcopy:${c.peer_id}`}
          onChange={(e) => act(`dcopy:${c.peer_id}`, url, { action: "options", allowCopy: e.target.checked })}
        />
        <span>
          Let {c.name} copy into their own account
          <span className="block text-xs text-muted">Folders, maps, hot locations and notes. Never contacts or emails.</span>
        </span>
      </label>
      <div className="space-y-1">
        <h4 className="text-sm font-semibold">What I can see of {c.name}&apos;s</h4>
        <p className="text-sm text-muted">{sectionList(c.they_show)} ({c.name} decides this)</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {c.i_show.length > 0 && (
          <Button variant="danger" onClick={() => act(`doff:${c.peer_id}`, url, { action: "off" }, `${c.name} sees nothing of yours now.`)} loading={busy === `doff:${c.peer_id}`}>
            Turn all off
          </Button>
        )}
        <Button variant="danger" onClick={disconnect} loading={busy === `dc:${c.peer_id}`}>
          Disconnect
        </Button>
      </div>
    </section>
  );
}

function InviteRow({ i, act, busy }: { i: MyInvitation; act: Act; busy: string }) {
  const dialogs = useDialogs();
  async function revoke() {
    const ok = await dialogs.confirm({
      title: "Revoke this invitation link?",
      message: "The link stops working at once.",
      confirmLabel: "Revoke",
      danger: true,
    });
    if (ok) await act(`inv:${i.invitation_id}`, `/api/sharing/invitations/${i.invitation_id}`, undefined, "Link revoked.", "DELETE");
  }
  return (
    <li className={cx(cardClass, "flex items-center gap-2 p-3 text-sm")}>
      <div className="min-w-0 flex-1">
        <p className="truncate">{i.locked_email ? `For ${i.locked_email}` : "Anyone with the link"}</p>
        <p className="text-xs text-muted">
          Will see: {sectionList(i.sections)} · until {new Date(i.expires_at).toLocaleDateString()}
        </p>
      </div>
      <Button variant="danger" onClick={revoke} loading={busy === `inv:${i.invitation_id}`}>
        Revoke
      </Button>
    </li>
  );
}
