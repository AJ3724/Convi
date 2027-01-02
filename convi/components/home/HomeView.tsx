"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useMe, useOwnerId } from "@/lib/me";
import { useRecent } from "@/lib/recent";
import { placeHref } from "@/lib/places";
import EnableNotifications from "@/components/EnableNotifications";
import { SearchField } from "@/components/ui/Field";
import { ListGroup, ListRow, Tile } from "@/components/ui/List";
import { Banner, Badge, SectionLabel, Skeleton } from "@/components/ui/Display";
import type { IconName } from "@/components/ui/Icon";

type Counts = Partial<Record<"folders" | "books" | "contacts" | "saved_maps" | "email_people" | "hot_locations", number>>;

const TILES: { href: string; icon: IconName; name: string; table: keyof Counts; unit: [string, string] }[] = [
  { href: "/folders", icon: "folder", name: "Folders", table: "folders", unit: ["folder", "folders"] },
  { href: "/notes", icon: "notes", name: "Notes", table: "books", unit: ["book", "books"] },
  { href: "/contacts", icon: "contacts", name: "Contacts", table: "contacts", unit: ["contact", "contacts"] },
  { href: "/map", icon: "map", name: "Maps", table: "saved_maps", unit: ["map", "maps"] },
  { href: "/emails", icon: "emails", name: "Emails", table: "email_people", unit: ["person", "people"] },
  { href: "/locations", icon: "flame", name: "Hot locations", table: "hot_locations", unit: ["spot", "spots"] },
];

type Reminder = { bubble_id: string; remind_at: string; is_sent: boolean; content: string; href: string };

const greeting = (h: number) => (h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function HomeView({
  name,
  missingMsg,
  sharingCount,
  snrCount,
}: {
  name: string;
  missingMsg: string | null;
  sharingCount: number;
  snrCount: number;
}) {
  const me = useMe();
  const owner = useOwnerId();
  const supabase = useMemo(() => createClient(), []);
  const recent = useRecent(me.acting ? null : me.id);
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState<Counts>({});
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  // the greeting and "due" depend on this device's clock
  useEffect(() => {
    const tick = () => {
      setHour(new Date().getHours());
      setNow(Date.now());
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  // section counts (only my own rows, never what others share with me)
  useEffect(() => {
    if (!owner) return;
    let live = true;
    Promise.all(
      TILES.map((t) =>
        supabase
          .from(t.table)
          .select("id", { count: "exact", head: true })
          .eq("user_id", owner)
          .then((r) => [t.table, r.error ? undefined : (r.count ?? 0)] as const)
      )
    ).then((list) => live && setCounts(Object.fromEntries(list.filter(([, n]) => n !== undefined)) as Counts));
    return () => {
      live = false;
    };
  }, [owner, supabase]);

  // today's reminders on this device's calendar day
  useEffect(() => {
    if (!owner) return;
    let live = true;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    supabase
      .from("reminder_details")
      .select("bubble_id, remind_at, is_sent, bubbles(content, page_id, pages(book_id))")
      .eq("user_id", owner)
      .gte("remind_at", start.toISOString())
      .lt("remind_at", end.toISOString())
      .order("remind_at")
      .limit(10)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) return setReminders([]);
        type Row = {
          bubble_id: string;
          remind_at: string;
          is_sent: boolean;
          bubbles: { content: string; page_id: string; pages: { book_id: string } | { book_id: string }[] | null } | null;
        };
        setReminders(
          ((data ?? []) as unknown as Row[]).flatMap((r) => {
            const b = Array.isArray(r.bubbles) ? r.bubbles[0] : r.bubbles;
            const page = b ? (Array.isArray(b.pages) ? b.pages[0] : b.pages) : null;
            if (!b || !page) return [];
            return [
              {
                bubble_id: r.bubble_id,
                remind_at: r.remind_at,
                is_sent: r.is_sent,
                content: b.content,
                href: `/notes/${page.book_id}/${b.page_id}`,
              },
            ];
          })
        );
      });
    return () => {
      live = false;
    };
  }, [owner, supabase]);

  const showSharing = !me.acting;
  const attention =
    (showSharing ? sharingCount + snrCount : 0) > 0 || (reminders?.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          {hour === null ? "Hello" : greeting(hour)}
          {name ? `, ${name}` : ""}
        </h1>
        <p className="min-h-5 text-sm text-muted">
          {now > 0 && new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </div>

      {missingMsg && <Banner tone="attn">{missingMsg}</Banner>}

      <SearchField value={q} onChange={setQ} label="Search everything" placeholder="Search places, notes, contacts..." />

      {q.trim().length >= 2 ? (
        <HomeSearch q={q.trim()} owner={owner} />
      ) : (
        <>
          {attention && (
            <ListGroup label="Needs your attention">
              {showSharing && snrCount > 0 && (
                <ListRow
                  icon="inbox"
                  iconTone="attn"
                  title="Send & review"
                  sub="Copies or changes waiting for you"
                  value={<Badge tone="attn">{snrCount}</Badge>}
                  href="/sharing?tab=received"
                />
              )}
              {showSharing && sharingCount > 0 && (
                <ListRow
                  icon="userPlus"
                  iconTone="attn"
                  title="Invitations and requests"
                  value={<Badge tone="attn">{sharingCount}</Badge>}
                  href="/sharing"
                />
              )}
              {reminders?.map((r) => {
                const due = !r.is_sent && now > 0 && new Date(r.remind_at).getTime() <= now;
                return (
                  <ListRow
                    key={r.bubble_id}
                    icon="bell"
                    iconTone={due ? "attn" : "neutral"}
                    title={<span className="line-clamp-2">{r.content || "Reminder"}</span>}
                    sub={<span className={due ? "font-semibold text-attn" : undefined}>Today {time(r.remind_at)}</span>}
                    href={r.href}
                  />
                );
              })}
            </ListGroup>
          )}

          <section aria-labelledby="sections-h" className="space-y-2">
            <SectionLabel id="sections-h">Sections</SectionLabel>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {TILES.map((t) => {
                const n = counts[t.table];
                return (
                  <Tile
                    key={t.href}
                    href={t.href}
                    icon={t.icon}
                    name={t.name}
                    tone="neutral"
                    sub={n === undefined ? " " : `${n} ${n === 1 ? t.unit[0] : t.unit[1]}`}
                  />
                );
              })}
            </div>
          </section>

          {recent.length > 0 && (
            <ListGroup label="Recent">
              {recent.slice(0, 5).map((r) => (
                <ListRow
                  key={r.href}
                  icon={r.href.startsWith("/notes") ? "notes" : r.href.includes("district") ? "pin" : "folder"}
                  iconTone="neutral"
                  title={r.title}
                  sub={r.href.startsWith("/notes") ? (r.href.split("/").length > 3 ? "Page" : "Book") : "Folders"}
                  href={r.href}
                />
              ))}
            </ListGroup>
          )}

          <EnableNotifications />
        </>
      )}
    </div>
  );
}

type Hit = { key: string; icon: IconName; title: string; sub: string; href: string; external?: boolean };

// One search box over my own data (names and titles). Read-only, a few results per section.
function HomeSearch({ q, owner }: { q: string; owner: string | null }) {
  const supabase = useMemo(() => createClient(), []);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [term, setTerm] = useState(q);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!owner) return;
    let live = true;
    // PostgREST filter syntax: keep only safe characters
    const safe = term.replace(/[%*,()\\"']/g, " ").trim();
    if (!safe) return;
    const like = `%${safe}%`;
    const L = 4;
    const run = async () => {
      const [places, books, pages, contacts, people, links, hot] = await Promise.all([
        supabase.from("places").select("id, name, destination, cadaster, folder_id").eq("user_id", owner).or(`name.ilike.${like},destination.ilike.${like}`).limit(L),
        supabase.from("books").select("id, title").eq("user_id", owner).ilike("title", like).limit(L),
        supabase.from("pages").select("id, title, book_id").eq("user_id", owner).ilike("title", like).limit(L),
        supabase.from("contacts").select("id, name").eq("user_id", owner).ilike("name", like).limit(L),
        supabase.from("email_people").select("id, name, description").eq("user_id", owner).or(`name.ilike.${like},description.ilike.${like}`).limit(L),
        supabase.from("saved_links").select("id, title, url").eq("user_id", owner).or(`title.ilike.${like},url.ilike.${like}`).limit(L),
        supabase.from("hot_locations").select("id, name, description").eq("user_id", owner).or(`name.ilike.${like},description.ilike.${like}`).limit(L),
      ]);
      if (!live) return;
      type R = Record<string, string | null>;
      const rows = (r: { data: unknown }) => ((r.data ?? []) as R[]);
      const out: Hit[] = [
        ...rows(places).map((p) => ({
          key: `p${p.id}`,
          icon: "pin" as const,
          title: p.name ?? "",
          sub: [p.destination, p.cadaster].filter(Boolean).join(" · ") || "Place",
          href: placeHref({ id: p.id!, folder_id: p.folder_id }),
        })),
        ...rows(books).map((b) => ({ key: `b${b.id}`, icon: "notes" as const, title: b.title ?? "", sub: "Notes book", href: `/notes/${b.id}` })),
        ...rows(pages).map((p) => ({ key: `g${p.id}`, icon: "file" as const, title: p.title || "Untitled page", sub: "Notes page", href: `/notes/${p.book_id}/${p.id}` })),
        ...rows(contacts).map((c) => ({ key: `c${c.id}`, icon: "contacts" as const, title: c.name ?? "", sub: "Contact", href: "/contacts" })),
        ...rows(people).map((e) => ({ key: `e${e.id}`, icon: "emails" as const, title: e.name ?? "", sub: e.description || "Emails", href: "/emails" })),
        ...rows(links).map((l) => ({ key: `l${l.id}`, icon: "link" as const, title: l.title ?? "", sub: "Saved link", href: l.url ?? "#", external: true })),
        ...rows(hot).map((h) => ({ key: `h${h.id}`, icon: "flame" as const, title: h.name ?? "", sub: h.description || "Hot location", href: "/locations" })),
      ];
      setHits(out);
    };
    run();
    return () => {
      live = false;
    };
  }, [term, owner, supabase]);

  if (hits === null) return <Skeleton className="h-40 rounded-2xl" />;
  if (hits.length === 0)
    return (
      <p className="rounded-2xl border border-line bg-surface px-4 py-6 text-center text-sm text-muted">
        Nothing matches &quot;{q}&quot;.
      </p>
    );
  return (
    <ListGroup label="Results">
      {hits.map((h) => (
        <ListRow key={h.key} icon={h.icon} iconTone="neutral" title={h.title} sub={h.sub} href={h.href} external={h.external} />
      ))}
    </ListGroup>
  );
}
