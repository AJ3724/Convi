"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { DISTRICTS } from "@/lib/areas";
import { ListSkeleton } from "@/components/ui/Display";
import { type Kind } from "@/lib/snr/kinds";
import { Checkbox } from "@/components/ui/Controls";
import { SearchField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { KIND_ICON_NAME } from "@/components/ui/sectionIcons";
import { MAX_SEND, sendKey, type SendItem } from "@/components/snr/SendSheet";

// Browse and tick what to send: my folders (also the single-locations list and district
// folders), notes books and pages, saved maps, email people, contacts and hot locations.
// Only my own rows (the browser reads them with my session, through the usual RLS).

type Section = { id: string; label: string; items: SendItem[]; open: boolean };

const count = (rel: unknown) => (Array.isArray(rel) ? Number((rel[0] as { count?: number } | undefined)?.count ?? 0) : 0);
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? "" : "s"}`;

async function loadSections(owner: string): Promise<{ sections: Section[]; error: string }> {
  const db = createClient();
  const [folders, places, books, pages, maps, people, contacts, hot] = await Promise.all([
    db.from("folders").select("id, name, places(count)").eq("user_id", owner).order("position").order("created_at"),
    db.from("places").select("district, folder_id").eq("user_id", owner).limit(10000),
    db.from("books").select("id, title, pages(count)").eq("user_id", owner).order("position").order("created_at"),
    db.from("pages").select("id, title, books(title)").eq("user_id", owner).order("position").limit(2000),
    db.from("saved_maps").select("id, name, stops").eq("user_id", owner).order("updated_at", { ascending: false }),
    db.from("email_people").select("id, name").eq("user_id", owner).order("name"),
    db.from("contacts").select("id, name").eq("user_id", owner).order("name"),
    db.from("hot_locations").select("id, name").eq("user_id", owner).order("name"),
  ]);
  const error = [folders, places, books, pages, maps, people, contacts, hot].find((r) => r.error)?.error?.message ?? "";

  const placeRows = (places.data ?? []) as { district: string | null; folder_id: string | null }[];
  const singles = placeRows.filter((p) => !p.folder_id).length;
  const byDistrict = new Map<string, number>();
  for (const p of placeRows) if (p.district) byDistrict.set(p.district, (byDistrict.get(p.district) ?? 0) + 1);

  const lists: SendItem[] = [
    { kind: "folder", id: "", scope: "single", title: "Single locations", meta: n(singles, "place") },
    ...DISTRICTS.filter((d) => byDistrict.get(d)).map<SendItem>((d) => ({
      kind: "folder",
      id: "",
      scope: `district:${d}`,
      title: `${d} (district)`,
      meta: n(byDistrict.get(d) ?? 0, "place"),
    })),
  ];
  const rows = <T,>(r: { data: unknown }) => (r.data ?? []) as T[];
  const sections: Section[] = [
    {
      id: "folders",
      label: "Folders",
      open: true,
      items: [
        ...rows<{ id: string; name: string; places: unknown }>(folders).map<SendItem>((f) => ({
          kind: "folder",
          id: f.id,
          title: f.name,
          meta: n(count(f.places), "place"),
        })),
        ...lists,
      ],
    },
    {
      id: "books",
      label: "Notes books",
      open: true,
      items: rows<{ id: string; title: string; pages: unknown }>(books).map((b) => ({
        kind: "book" as Kind,
        id: b.id,
        title: b.title,
        meta: n(count(b.pages), "page"),
      })),
    },
    {
      id: "maps",
      label: "Saved maps",
      open: true,
      items: rows<{ id: string; name: string; stops: unknown }>(maps).map((m) => ({
        kind: "saved_map" as Kind,
        id: m.id,
        title: m.name || "Untitled map",
        meta: n(Array.isArray(m.stops) ? m.stops.length : 0, "stop"),
      })),
    },
    {
      id: "pages",
      label: "Single notes pages",
      open: false,
      items: rows<{ id: string; title: string | null; books: unknown }>(pages).map((p) => {
        const book = Array.isArray(p.books) ? (p.books[0] as { title?: string })?.title : (p.books as { title?: string } | null)?.title;
        return { kind: "page" as Kind, id: p.id, title: p.title || "Untitled", meta: book ? `in ${book}` : undefined };
      }),
    },
    {
      id: "people",
      label: "Email people",
      open: false,
      items: rows<{ id: string; name: string }>(people).map((x) => ({ kind: "email_person" as Kind, id: x.id, title: x.name })),
    },
    {
      id: "contacts",
      label: "Contacts",
      open: false,
      items: rows<{ id: string; name: string }>(contacts).map((x) => ({ kind: "contact" as Kind, id: x.id, title: x.name })),
    },
    {
      id: "hot",
      label: "Hot locations",
      open: false,
      items: rows<{ id: string; name: string }>(hot).map((x) => ({ kind: "hot_location" as Kind, id: x.id, title: x.name })),
    },
  ];
  return { sections: sections.filter((s) => s.items.length > 0), error };
}

export default function ItemPicker({
  owner,
  picked,
  onChange,
}: {
  owner: string;
  picked: SendItem[];
  onChange: (items: SendItem[]) => void;
}) {
  const [sections, setSections] = useState<Section[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    loadSections(owner).then((r) => {
      if (!alive) return;
      setSections(r.sections);
      setError(r.error);
      setOpen(new Set(r.sections.filter((s) => s.open).map((s) => s.id)));
    });
    return () => {
      alive = false;
    };
  }, [owner]);

  const keys = useMemo(() => new Set(picked.map(sendKey)), [picked]);
  const term = q.trim().toLowerCase();
  const shown = (sections ?? [])
    .map((s) => ({ ...s, items: term ? s.items.filter((i) => i.title.toLowerCase().includes(term)) : s.items }))
    .filter((s) => s.items.length > 0);

  function toggle(i: SendItem) {
    if (keys.has(sendKey(i))) onChange(picked.filter((p) => sendKey(p) !== sendKey(i)));
    else if (picked.length < MAX_SEND) onChange([...picked, i]);
  }

  if (!sections) return <ListSkeleton rows={4} />;
  return (
    <div className="space-y-3">
      <SearchField label="Search what to send" placeholder="Search my folders, books, maps" value={q} onChange={setQ} />
      {error && <p className="text-sm text-danger">Some lists could not be loaded: {error}</p>}
      {shown.length === 0 && <p className="text-sm text-muted">{term ? "Nothing matches." : "You have nothing to send yet."}</p>}
      {shown.map((s) => {
        const isOpen = !!term || open.has(s.id);
        const ticked = s.items.filter((i) => keys.has(sendKey(i))).length;
        return (
          <section key={s.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() =>
                setOpen((o) => {
                  const x = new Set(o);
                  if (x.has(s.id)) x.delete(s.id);
                  else x.add(s.id);
                  return x;
                })
              }
              className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-[15px] font-semibold text-ink hover:bg-ground"
            >
              <span className="min-w-0 flex-1">
                {s.label} <span className="text-sm font-normal text-muted">({s.items.length})</span>
                {ticked > 0 && <span className="ml-1 text-sm font-normal text-primary-ink">· {ticked} ticked</span>}
              </span>
              <Icon name={isOpen ? "chevronUp" : "chevronDown"} size={18} className="text-faint" />
            </button>
            {isOpen && (
              <ul role="list" className="max-h-72 divide-y divide-divider overflow-y-auto border-t border-divider">
                {s.items.map((i) => {
                  const on = keys.has(sendKey(i));
                  return (
                    <li key={sendKey(i)} className="px-4">
                      <Checkbox
                        className="flex w-full"
                        checked={on}
                        disabled={!on && picked.length >= MAX_SEND}
                        onChange={() => toggle(i)}
                        label={
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon name={KIND_ICON_NAME[i.kind]} size={18} className="text-muted" />
                            <span className="truncate">{i.title}</span>
                          </span>
                        }
                        sub={i.meta}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      <p className="text-[13px] text-muted">
        {picked.length} of up to {MAX_SEND} ticked. A folder or a book is sent with everything in it.
      </p>
    </div>
  );
}
