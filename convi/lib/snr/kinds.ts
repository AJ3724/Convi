import { districtSlug } from "@/lib/areas";

// Send & review: which items can be sent, and how their fields read on screen.
// Shared by the browser and the server. The database keeps its own whitelist
// (snr_local / snr_write), these lists only describe the same fields.

export const KINDS = ["folder", "book", "saved_map", "page", "place", "email_person", "contact", "hot_location"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (v: unknown): v is Kind => typeof v === "string" && (KINDS as readonly string[]).includes(v);

export const KIND_LABEL: Record<Kind, string> = {
  folder: "Folder",
  book: "Notes book",
  email_person: "Email person",
  contact: "Contact",
  place: "Place",
  hot_location: "Hot location",
  page: "Notes page",
  saved_map: "Saved map",
};

export const KIND_ICON: Record<Kind, string> = {
  folder: "📁",
  book: "📘",
  email_person: "✉️",
  contact: "👤",
  place: "📍",
  hot_location: "🔥",
  page: "📝",
  saved_map: "🗺️",
};

// Contacts are other people's data: say so before sending or accepting one
export const THIRD_PARTY_WARNING =
  "This contains other people's phone numbers or email addresses. Only send it if they'd be fine with it.";
export const isThirdParty = (k: Kind) => k === "contact" || k === "email_person";

export type FieldType = "text" | "longtext" | "number" | "bool" | "datetime" | "url" | "ref";
// ref: the link key of a child in another collection of the same item (a note's page)
export type FieldDef = { key: string; label: string; type: FieldType; hidden?: boolean; ref?: string };
export type CollDef = { key: string; label: string; one: string; fields: FieldDef[] };

const t = (key: string, label: string, type: FieldType = "text", hidden?: boolean): FieldDef => ({ key, label, type, hidden });

const PLACE_FIELDS: FieldDef[] = [
  t("name", "Name"),
  t("destination", "Destination"),
  t("description", "Comment", "longtext"),
  t("map_url", "Map link", "url"),
  t("phone", "Phone"),
  t("latitude", "Latitude", "number"),
  t("longitude", "Longitude", "number"),
  t("district", "District"),
  t("cadaster", "Cadaster"),
  t("city", "Map city"),
];

const BUBBLE_FIELDS: FieldDef[] = [
  t("type", "Type"),
  t("content", "Text", "longtext"),
  t("position", "Order", "number"),
  t("done", "Done", "bool"),
  t("due_at", "Due", "datetime"),
  t("url", "Link", "url"),
  t("link_title", "Link title"),
  t("favicon_url", "Icon", "url", true),
  t("description", "Description", "longtext"),
  t("remind_at", "Reminder time", "datetime"),
];

export const FIELDS: Record<Kind, FieldDef[]> = {
  folder: [t("name", "Folder name")],
  book: [t("title", "Book title")],
  email_person: [t("name", "Name"), t("description", "Description", "longtext"), t("phone", "Phone")],
  contact: [t("name", "Name"), t("notes", "Notes", "longtext")],
  place: PLACE_FIELDS,
  hot_location: [
    t("name", "Name"),
    t("description", "Description", "longtext"),
    t("city", "City"),
    t("latitude", "Latitude", "number"),
    t("longitude", "Longitude", "number"),
    t("accuracy_m", "Accuracy (m)", "number"),
  ],
  page: [t("title", "Title")],
  saved_map: [t("name", "Name"), t("mode", "Start point")],
};

export const COLLS: Record<Kind, CollDef[]> = {
  folder: [{ key: "places", label: "Places", one: "place", fields: PLACE_FIELDS }],
  book: [
    { key: "pages", label: "Pages", one: "page", fields: [t("title", "Title"), t("position", "Order", "number")] },
    {
      key: "bubbles",
      label: "Notes",
      one: "note",
      fields: [{ key: "page", label: "Page", type: "ref", ref: "pages" }, ...BUBBLE_FIELDS],
    },
  ],
  email_person: [{ key: "addresses", label: "Email addresses", one: "address", fields: [t("email", "Email"), t("label", "Label")] }],
  contact: [
    { key: "phones", label: "Phones", one: "phone", fields: [t("number", "Number"), t("label", "Label")] },
    { key: "emails", label: "Emails", one: "email", fields: [t("email", "Email"), t("label", "Label")] },
  ],
  place: [],
  hot_location: [],
  page: [
    {
      key: "bubbles",
      label: "Notes",
      one: "note",
      fields: BUBBLE_FIELDS,
    },
  ],
  saved_map: [
    {
      key: "stops",
      label: "Stops",
      one: "stop",
      fields: [t("label", "Label"), t("lat", "Latitude", "number"), t("lng", "Longitude", "number"), t("position", "Order", "number")],
    },
  ],
};

export const SNR_MIGRATION_MSG =
  "Run supabase/migrations/20270103090000_send_and_review.sql and 20270104090000_send_and_review_containers.sql in Supabase first.";

// Kinds that hold many children (their review screen shows a summary and collapses each change)
export const isContainer = (k: Kind) => k === "folder" || k === "book";

// Size limits per collection (the database checks the same)
export const LIMITS: Record<string, number> = { addresses: 50, phones: 50, emails: 50, stops: 100, places: 1000, pages: 300 };
export const bubbleLimit = (k: Kind) => (k === "book" ? 5000 : 500);
export const maxBytes = (k: Kind) => (isContainer(k) ? 2 * 1024 * 1024 : 256 * 1024);

// The single-locations list and district folders are folders without a row of their own;
// the database gives each a stable id ("scope": "single" or "district:<name>").
export const scopeHref = (scope: string) =>
  scope === "single" ? "/folders/single" : `/folders/district/${districtSlug(scope.slice(9))}`;

export const EXPIRY_DAYS = 30;

// Where an item lives in my account
export function itemHref(kind: Kind, id: string, parentId?: string | null, scope?: string | null): string {
  if (scope) return scopeHref(scope);
  switch (kind) {
    case "folder":
      return `/folders/${id}`;
    case "book":
      return `/notes/${id}`;
    case "email_person":
      return `/emails#person-${id}`;
    case "contact":
      return `/contacts#contact-${id}`;
    case "place":
      return `${parentId ? `/folders/${parentId}` : "/folders/single"}#place-${id}`;
    case "hot_location":
      return `/locations#loc-${id}`;
    case "page":
      return parentId ? `/notes/${parentId}/${id}` : "/notes";
    case "saved_map":
      return "/map"; // the saved maps list is at the top of the Map builder
  }
}
