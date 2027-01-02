import type { IconName } from "@/components/ui/Icon";
import type { Section } from "@/lib/sharing/kinds";

// The icon for each shareable section (the UI's replacement for the emoji in lib/sharing/kinds)
export const SECTION_ICON_NAME: Record<Section, IconName> = {
  folders: "folder",
  maps: "map",
  emails: "emails",
  hot_locations: "flame",
  notes: "notes",
  contacts: "contacts",
};
