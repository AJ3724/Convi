import "server-only";
import { UUID_RE } from "@/lib/auth/server";
import { isSection } from "@/lib/sharing/kinds";
import { parseSections } from "@/lib/sharing/server";

const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);

// Checks the body of an access change and builds the arguments for the database function.
// Returns null for anything unexpected. The database checks everything again.
export function accessArgs(scope: "group" | "direct", b: Record<string, unknown> | null) {
  const action = b?.action;
  if (!b || typeof action !== "string") return null;
  switch (action) {
    case "sections": {
      const sections = parseSections(b.sections);
      return sections ? { action, args: { sections } } : null;
    }
    case "options": {
      const allow_copy = bool(b.allowCopy);
      const apply_to_new = scope === "group" ? bool(b.applyToNew) : undefined;
      if (allow_copy === undefined && apply_to_new === undefined) return null;
      return { action, args: { allow_copy, apply_to_new } };
    }
    case "off":
      return { action, args: {} };
  }
  if (scope === "direct") {
    if (action === "set" && isSection(b.section) && typeof b.on === "boolean") {
      return { action, args: { section: b.section, on: b.on } };
    }
    return null;
  }
  switch (action) {
    case "mode": {
      if (b.mode === "per_member") return { action, args: { mode: "per_member" } };
      const sections = parseSections(b.sections);
      return b.mode === "same" && sections ? { action, args: { mode: "same", sections } } : null;
    }
    case "cell":
      return typeof b.member === "string" && UUID_RE.test(b.member) && isSection(b.section) && typeof b.on === "boolean"
        ? { action, args: { member: b.member, section: b.section, on: b.on } }
        : null;
    case "include":
      return typeof b.member === "string" && UUID_RE.test(b.member) ? { action, args: { member: b.member } } : null;
  }
  return null;
}
