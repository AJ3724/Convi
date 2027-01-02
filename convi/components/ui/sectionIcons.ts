import type { IconName } from "@/components/ui/Icon";
import type { Section } from "@/lib/sharing/kinds";
import type { Kind } from "@/lib/snr/kinds";

// The icon for each shareable section (the UI's replacement for the emoji in lib/sharing/kinds)
export const SECTION_ICON_NAME: Record<Section, IconName> = {
  folders: "folder",
  maps: "map",
  emails: "emails",
  hot_locations: "flame",
  notes: "notes",
  contacts: "contacts",
};

// The icon for each kind of item that can be sent (replaces KIND_ICON's emoji on screen)
export const KIND_ICON_NAME: Record<Kind, IconName> = {
  folder: "folder",
  book: "notes",
  email_person: "emails",
  contact: "contacts",
  place: "pin",
  hot_location: "flame",
  page: "file",
  saved_map: "map",
};
