"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PageHeader from "@/components/PageHeader";
import SnrItemBar from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useOwnerId } from "@/lib/me";
import { useReadOnly } from "@/lib/viewing";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { Checkbox, SegmentedControl } from "@/components/ui/Controls";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { cx, inputClass, pageClass } from "@/components/ui/styles";

type One<T> = T | T[] | null;
type BubbleType = "text" | "link" | "task" | "reminder";

type Bubble = {
  id: string;
  type: BubbleType;
  content: string;
  position: number;
  task_details: One<{ is_done: boolean; due_at: string | null }>;
  reminder_details: One<{ remind_at: string; is_sent: boolean }>;
  link_details: One<{
    url: string;
    title: string | null;
    favicon_url: string | null;
    description: string | null;
  }>;
};

// PostgREST may return a 1-to-1 relation as an object or an array
const one = <T,>(x: One<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

const input = inputClass;

// Bubble types differ by a small tinted icon and a label, not by loud colours
const TYPE_META: Record<BubbleType, { icon: IconName; label: string }> = {
  text: { icon: "text", label: "Note" },
  link: { icon: "link", label: "Link" },
  task: { icon: "task", label: "Task" },
  reminder: { icon: "bell", label: "Reminder" },
};

export default function EditorPage() {
  const { bookId, pageId } = useParams<{ bookId: string; pageId: string }>();
  const supabase = useMemo(() => createClient(), []);

  const dialogs = useDialogs();
  const toast = useToast();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  // composer state
  const [type, setType] = useState<BubbleType>("text");
  const [content, setContent] = useState("");
  const [desc, setDesc] = useState("");
  const [when, setWhen] = useState("");
  // this device's clock, for "due" reminders (ticks every minute)
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  // read only while viewing someone else's notes (their reminders are never shown or added)
  const readOnly = useReadOnly();
  // only a page of the shown owner (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const q = useCachedQuery<{ title: string | null; bubbles: Bubble[] }>(owner ? `notes:page:${pageId}` : null, async () => {
    const [p, b] = await Promise.all([
      supabase.from("pages").select("title").eq("id", pageId).eq("book_id", bookId).eq("user_id", owner!).maybeSingle(),
      supabase
        .from("bubbles")
        .select("*, task_details(*), reminder_details(*), link_details(*)")
        .eq("page_id", pageId)
        .eq("user_id", owner!)
        .order("position"),
    ]);
    const err = p.error ?? b.error;
    if (err) return { data: null, error: err.message };
    return {
      data: {
        title: p.data?.title ?? null,
        bubbles: (b.data ?? []) as Bubble[],
      },
      error: null,
    };
  });
  const pageTitle = q.data?.title ?? "";
  const bubbles = q.data?.bubbles ?? [];
  const load = q.reload;
  const snrStates = useItemStates("page");
  const types: BubbleType[] = ["text", "link", "task", "reminder"];
  const setBubbles = (f: (l: Bubble[]) => Bubble[]) => q.mutate((d) => ({ ...d, bubbles: f(d.bubbles) }));

  // report a failed save instead of silently losing it
  const check = (e: { message: string } | null) => {
    if (e) toast.error(`Couldn't save: ${e.message}`);
    return !e;
  };

  async function renamePage(value: string) {
    const t = value.trim() || "Untitled";
    if (readOnly || t === pageTitle) return;
    const { error } = await supabase.from("pages").update({ title: t }).eq("id", pageId);
    if (check(error)) q.mutate((d) => ({ ...d, title: t }));
  }

  async function addBubble(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const text = content.trim();
    if (!text) return;
    if (type === "reminder" && !when) {
      return setError("Pick a date and time for the reminder.");
    }

    let linkInfo: { url: string; host: string } | null = null;
    if (type === "link") {
      try {
        const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
        linkInfo = { url, host: new URL(url).hostname };
      } catch {
        return setError("That doesn't look like a valid link.");
      }
    }

    const position = bubbles.length ? Math.max(...bubbles.map((b) => b.position)) + 1 : 0;

    setAdding(true);
    const { data: b, error: bErr } = await supabase
      .from("bubbles")
      .insert({ page_id: pageId, type, content: text, position })
      .select("id")
      .single();
    if (bErr || !b) {
      setAdding(false);
      return setError(bErr?.message ?? "Could not save bubble");
    }

    let detailsError: string | undefined;

    if (type === "task") {
      const { error } = await supabase.from("task_details").insert({
        bubble_id: b.id,
        due_at: when ? new Date(when).toISOString() : null,
      });
      detailsError = error?.message;
    }
    if (type === "reminder") {
      const { error } = await supabase.from("reminder_details").insert({
        bubble_id: b.id,
        remind_at: new Date(when).toISOString(),
      });
      detailsError = error?.message;
    }
    if (type === "link" && linkInfo) {
      const { error } = await supabase.from("link_details").insert({
        bubble_id: b.id,
        url: linkInfo.url,
        title: linkInfo.host,
        favicon_url: `https://www.google.com/s2/favicons?domain=${linkInfo.host}&sz=64`,
        description: desc.trim() || null,
      });
      detailsError = error?.message;
    }

    setAdding(false);
    if (detailsError) {
      // don't leave a half-saved bubble behind
      await supabase.from("bubbles").delete().eq("id", b.id);
      return setError(detailsError);
    }
    setContent("");
    setDesc("");
    setWhen("");
    load();
  }

  async function saveText(b: Bubble, value: string) {
    if (value === b.content) return;
    const { error } = await supabase.from("bubbles").update({ content: value }).eq("id", b.id);
    if (check(error)) setBubbles((list) => list.map((x) => (x.id === b.id ? { ...x, content: value } : x)));
  }

  async function saveDescription(b: Bubble, value: string) {
    const v = value.trim() || null;
    if ((one(b.link_details)?.description ?? null) === v) return;
    const { error } = await supabase.from("link_details").update({ description: v }).eq("bubble_id", b.id);
    if (check(error)) load();
  }

  async function toggleTask(b: Bubble, done: boolean) {
    const { error } = await supabase.from("task_details").update({ is_done: done }).eq("bubble_id", b.id);
    if (check(error)) load();
  }

  async function removeBubble(b: Bubble) {
    const ok = await dialogs.confirm({
      title: "Delete this bubble?",
      message: b.content.length > 80 ? `${b.content.slice(0, 80)}…` : b.content,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("bubbles").delete().eq("id", b.id);
    if (check(error)) setBubbles((l) => l.filter((x) => x.id !== b.id));
  }

  const needsDate = type === "task" || type === "reminder";

  if (q.data && q.data.title === null) {
    return (
      <main className={pageClass}>
        <PageHeader title="Page not found" back={`/notes/${bookId}`} />
        <EmptyState
          icon="file"
          title="This page doesn't exist or was deleted."
          action={<ButtonLink href={`/notes/${bookId}`}>Back to the book</ButtonLink>}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-var(--nav-h))] w-full max-w-3xl flex-col">
      <div className="flex-1 space-y-4 px-4 pt-2 pb-6 sm:px-6 lg:px-10 lg:pt-6">
        <PageHeader
          back={`/notes/${bookId}`}
          title={
            <input
              key={pageTitle}
              defaultValue={pageTitle}
              readOnly={readOnly}
              onBlur={(e) => renamePage(e.target.value)}
              className="-ml-1 min-h-11 w-full rounded-lg bg-transparent px-1 text-2xl font-bold tracking-[-0.02em] outline-none focus:bg-surface focus:ring-3 focus:ring-primary/20"
              aria-label="Page title"
            />
          }
        />

        <ErrorText>{q.error || error}</ErrorText>

        {!readOnly && q.data && (
          <SnrItemBar kind="page" id={pageId} title={pageTitle || "Untitled"} states={snrStates} onItemChanged={load} />
        )}

        {q.loading && <ListSkeleton rows={3} />}

        <ul role="list" className="space-y-2.5">
          {bubbles.map((b) => {
            const task = one(b.task_details);
            const reminder = one(b.reminder_details);
            const link = one(b.link_details);
            const meta = TYPE_META[b.type];
            const due = !!reminder && !reminder.is_sent && now > 0 && new Date(reminder.remind_at).getTime() <= now;

            return (
              <li key={b.id} className="rounded-2xl border border-line bg-surface px-4 pt-2 pb-3">
                <div className="flex min-h-9 items-center gap-2">
                  <span
                    aria-hidden
                    className={cx(
                      "inline-flex h-6 w-6 items-center justify-center rounded-md",
                      b.type === "reminder" && due ? "bg-attn-tint text-attn-strong" : "bg-divider text-ink-2"
                    )}
                  >
                    <Icon name={meta.icon} size={14} />
                  </span>
                  <span className="text-xs font-semibold tracking-wide text-muted uppercase">{meta.label}</span>
                  <span className="ml-auto" />
                  {!readOnly && (
                    <IconButton icon="trash" label="Delete bubble" onClick={() => removeBubble(b)} className="-mr-2 text-muted hover:text-danger" />
                  )}
                </div>

                <div className="flex items-start gap-2">
                  {b.type === "task" && (
                    <Checkbox
                      className="-ml-2.5 -mt-1.5"
                      checked={task?.is_done ?? false}
                      disabled={readOnly}
                      onChange={(e) => toggleTask(b, e.target.checked)}
                      aria-label={task?.is_done ? "Mark as not done" : "Mark as done"}
                    />
                  )}
                  {b.type === "link" && link?.favicon_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={link.favicon_url} alt="" className="mt-0.5 h-5 w-5 shrink-0 rounded" />
                  )}

                  <div className="min-w-0 flex-1">
                    {b.type === "link" && link ? (
                      <>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block min-h-11 truncate text-[15px] font-semibold text-primary-ink hover:underline"
                        >
                          {link.title ?? link.url}
                          <span className="block truncate text-[13px] font-normal text-muted">{link.url}</span>
                        </a>
                        <textarea
                          defaultValue={link.description ?? ""}
                          onBlur={(e) => saveDescription(b, e.target.value)}
                          readOnly={readOnly}
                          placeholder={readOnly ? "" : "Add a description"}
                          rows={Math.max(1, (link.description ?? "").split("\n").length)}
                          aria-label="Link description"
                          className="mt-1 w-full resize-none bg-transparent text-[15px] text-ink-2 outline-none placeholder:text-muted"
                        />
                      </>
                    ) : (
                      <textarea
                        defaultValue={b.content}
                        onBlur={(e) => saveText(b, e.target.value)}
                        readOnly={readOnly}
                        aria-label={`${meta.label} text`}
                        rows={Math.max(1, b.content.split("\n").length)}
                        className={cx(
                          "w-full resize-none bg-transparent text-base text-ink outline-none",
                          task?.is_done && "text-muted line-through"
                        )}
                      />
                    )}

                    {task?.due_at && (
                      <p className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
                        <Icon name="calendar" size={14} />
                        Due {new Date(task.due_at).toLocaleString()}
                      </p>
                    )}
                    {reminder && (
                      <p className={cx("mt-0.5 flex items-center gap-1 text-[13px]", due ? "font-semibold text-attn" : "text-muted")}>
                        <Icon name="clock" size={14} />
                        {new Date(reminder.remind_at).toLocaleString()}
                        {reminder.is_sent ? " · sent" : due ? " · due" : ""}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {!q.loading && bubbles.length === 0 && !q.error && (
            <EmptyState icon="text" title="Empty page">
              {readOnly ? null : "Write below to add the first note."}
            </EmptyState>
          )}
        </ul>
      </div>

      {/* Composer: sticks above the bottom bar */}
      {!readOnly && (
        <form
          onSubmit={addBubble}
          className="sticky bottom-[var(--nav-h)] z-20 space-y-2.5 border-t border-line bg-surface px-4 pt-3 pb-3 sm:px-6 lg:rounded-t-2xl lg:border-x lg:px-5"
        >
          <SegmentedControl
            label="Bubble type"
            mode="radio"
            value={type}
            onChange={setType}
            items={types.map((t) => ({ id: t, label: TYPE_META[t].label }))}
          />

          {needsDate && (
            <input
              type="datetime-local"
              className={input}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              aria-label={type === "task" ? "Due date (optional)" : "Remind at"}
            />
          )}

          {type === "link" && (
            <input
              className={input}
              placeholder="Description (optional)"
              aria-label="Link description (optional)"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          )}

          <div className="flex gap-2">
            <input
              aria-label="Bubble text"
              className={cx(input, "min-w-0 flex-1")}
              placeholder={
                type === "link"
                  ? "Paste a link"
                  : type === "task"
                    ? "What needs doing?"
                    : type === "reminder"
                      ? "Remind me to..."
                      : "Write a note"
              }
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <Button type="submit" variant="primary" size="lg" className="shrink-0" loading={adding} disabled={!content.trim()}>
              Add
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}
