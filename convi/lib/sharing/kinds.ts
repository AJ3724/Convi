// What can be shared, shared by the browser and the server.

export const SHARE_KINDS = [
  "book",
  "folder",
  "single_locations",
  "district",
  "saved_map",
  "hot_locations",
  "contacts",
  "emails",
] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];
export type Permission = "view" | "edit";

export const isShareKind = (v: unknown): v is ShareKind =>
  typeof v === "string" && (SHARE_KINDS as readonly string[]).includes(v);

// Kinds that point at one row (ref_id) or one district (ref_key)
export const REF_KINDS: readonly ShareKind[] = ["book", "folder", "saved_map"];
export const EDIT_KINDS: readonly ShareKind[] = ["book", "folder"];
// Third-party personal data: a warning must be confirmed, and copying is never offered
export const SENSITIVE_KINDS: readonly ShareKind[] = ["contacts", "emails"];

export const KIND_LABEL: Record<ShareKind, string> = {
  book: "Notes book",
  folder: "Folder",
  single_locations: "Single locations",
  district: "District",
  saved_map: "Saved map",
  hot_locations: "Hot locations",
  contacts: "Contacts",
  emails: "Emails",
};

export const KIND_ICON: Record<ShareKind, string> = {
  book: "📒",
  folder: "📁",
  single_locations: "📍",
  district: "🗂",
  saved_map: "🗺",
  hot_locations: "🔥",
  contacts: "👥",
  emails: "✉️",
};

// What "Can edit" means, shown in the share sheet
export const EDIT_HELP: Partial<Record<ShareKind, string>> = {
  book: "Can add, change and delete pages and notes in this book. Can't rename or delete the book, or add reminders.",
  folder: "Can add, change and delete places in this folder. Can't rename or delete the folder.",
};

export type ShareTarget = { kind: ShareKind; refId?: string | null; refKey?: string | null; title: string };

// Where a recipient opens a shared item
export function sharedHref(kind: ShareKind, ownerId: string, refId: string | null, refKey: string | null): string {
  switch (kind) {
    case "book":
      return `/notes/${refId}`;
    case "folder":
      return `/folders/${refId}`;
    case "saved_map":
      return `/shared/${ownerId}/map/${refId}`;
    case "district":
      return `/shared/${ownerId}/district/${encodeURIComponent(refKey ?? "")}`;
    case "single_locations":
      return `/shared/${ownerId}/single`;
    case "hot_locations":
      return `/shared/${ownerId}/locations`;
    case "contacts":
      return `/shared/${ownerId}/contacts`;
    case "emails":
      return `/shared/${ownerId}/emails`;
  }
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
  "Sharing isn't set up yet. Run supabase/migrations/20261230090000_groups_and_sharing.sql in the Supabase SQL editor.";
