// Live screen access: the sections a person can open to others. Shared by browser and server.

export const SECTIONS = ["folders", "maps", "emails", "hot_locations", "notes", "contacts"] as const;
export type Section = (typeof SECTIONS)[number];

export const isSection = (v: unknown): v is Section => typeof v === "string" && (SECTIONS as readonly string[]).includes(v);

export const SECTION_LABEL: Record<Section, string> = {
  folders: "Folders",
  maps: "Maps",
  emails: "Emails",
  hot_locations: "Hot locations",
  notes: "Notes",
  contacts: "Contacts",
};

export const SECTION_ICON: Record<Section, string> = {
  folders: "📁",
  maps: "🗺",
  emails: "✉️",
  hot_locations: "🔥",
  notes: "📒",
  contacts: "👥",
};

// Where each section lives in the app (the viewing screens mirror these under /sharing/view/<owner>)
export const SECTION_PATH: Record<Section, string> = {
  folders: "/folders",
  maps: "/map",
  emails: "/emails",
  hot_locations: "/locations",
  notes: "/notes",
  contacts: "/contacts",
};

// Third-party personal data: a warning before turning it on, and never copyable
export const SENSITIVE_SECTIONS: readonly Section[] = ["contacts", "emails"];
export const SENSITIVE_WARNING =
  "These are other people's details (names, numbers, email addresses). Only share them if those people would be fine with it.";

export const COPY_SECTIONS: readonly Section[] = ["folders", "maps", "hot_locations", "notes"];

export const sortSections = (s: readonly string[]): Section[] => SECTIONS.filter((x) => s.includes(x));

export const sectionList = (s: readonly string[]) =>
  s.length === 0 ? "nothing" : sortSections(s).map((x) => SECTION_LABEL[x]).join(", ");

// Viewing paths: /sharing/view/<ownerId>/<app path>
export const VIEW_PREFIX = "/sharing/view";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const UUID_RE = new RegExp(`^${UUID}$`, "i");

// The section an app path belongs to (null: not viewable by others)
export function sectionForPath(path: string): Section | null {
  const p = path.split(/[?#]/)[0];
  for (const s of SECTIONS) {
    const base = SECTION_PATH[s];
    if (p === base || p.startsWith(base + "/")) return s;
  }
  return null;
}

// An app link while looking at someone else's screens: same screen, their data
export function viewHref(ownerId: string, href: string): string {
  if (href === "/dashboard" || href === "/" || href === "/sharing") return "/sharing";
  if (!href.startsWith("/") || href.startsWith(VIEW_PREFIX)) return href;
  return sectionForPath(href) ? `${VIEW_PREFIX}/${ownerId}${href}` : href;
}

// Invitation links: 32 random bytes, base64url, no padding
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const INVITE_PATH_RE = /^\/invite\/[A-Za-z0-9_-]{43}$/;

// A "next" path after login: only an invitation page of this site, nothing else (no open redirects)
export function safeNext(v: string | null | undefined): string | null {
  return v && INVITE_PATH_RE.test(v) ? v : null;
}

export const EXPIRY_CHOICES = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

export const SHARING_MIGRATION_MSG =
  "Sharing isn't set up yet. Run supabase/migrations/20270101090000_live_screen_access.sql in the Supabase SQL editor.";
