import { normalizePhone } from "@/lib/places";
import { COLLS, FIELDS, type Kind } from "@/lib/snr/kinds";
import type { Child, Snap } from "@/lib/snr/diff";

// Strict check of a version the server is about to apply: only the known fields of the
// kind, right types, size limits; phone numbers normalized. Anything else is refused
// (user_id, ids, timestamps, unknown keys). The database checks again when it writes.

const LIMITS: Record<string, number> = { addresses: 50, phones: 50, emails: 50, bubbles: 500, stops: 100 };
const MAX_BYTES = 256 * 1024;
const TEXT_MAX = 10000;

type Result = { ok: true; snap: Snap } | { ok: false; error: string };

function checkValue(type: string, v: unknown): boolean {
  if (v === null || v === undefined) return true;
  switch (type) {
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "bool":
      return typeof v === "boolean";
    case "datetime":
      return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
    case "url":
      return typeof v === "string" && v.length <= 2000 && /^https?:\/\//i.test(v);
    default:
      return typeof v === "string" && v.length <= TEXT_MAX;
  }
}

export function validateSnap(kind: Kind, input: unknown): Result {
  const fail = (error: string): Result => ({ ok: false, error });
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("Invalid content.");
  const s = input as Record<string, unknown>;
  if (JSON.stringify(s).length > MAX_BYTES) return fail("This is too large to send.");
  for (const k of Object.keys(s)) if (!["v", "kind", "fields", "children"].includes(k)) return fail(`Unknown part "${k}".`);
  if (s.kind !== kind) return fail("Wrong item type.");
  const fields = s.fields as Record<string, unknown> | undefined;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return fail("Invalid content.");

  const outFields: Record<string, unknown> = {};
  const known = new Map(FIELDS[kind].map((f) => [f.key, f]));
  for (const [k, v] of Object.entries(fields)) {
    const def = known.get(k);
    if (!def) return fail(`Unknown field "${k}".`);
    if (!checkValue(def.type, v)) return fail(`Invalid ${def.label.toLowerCase()}.`);
    outFields[k] = v ?? null;
  }
  if ("phone" in outFields && typeof outFields.phone === "string") {
    const ph = normalizePhone(outFields.phone);
    if (ph.error) return fail(ph.error);
    outFields.phone = ph.value;
  }

  const children = (s.children ?? {}) as Record<string, unknown>;
  if (typeof children !== "object" || Array.isArray(children)) return fail("Invalid content.");
  const outChildren: Record<string, Child[]> = {};
  const colls = new Map(COLLS[kind].map((c) => [c.key, c]));
  for (const [ck, list] of Object.entries(children)) {
    const def = colls.get(ck);
    if (!def || !Array.isArray(list)) return fail(`Unknown part "${ck}".`);
    if (list.length > (LIMITS[ck] ?? 50)) return fail(`Too many ${def.label.toLowerCase()}.`);
    const cf = new Map(def.fields.map((f) => [f.key, f]));
    const seen = new Set<string>();
    const outList: Child[] = [];
    for (const raw of list) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Invalid content.");
      const c = raw as Record<string, unknown>;
      if (typeof c.k !== "string" || c.k.length > 80 || seen.has(c.k)) return fail("Invalid content.");
      seen.add(c.k);
      const oc: Child = { k: c.k };
      for (const [k, v] of Object.entries(c)) {
        if (k === "k") continue;
        const fd = cf.get(k);
        if (!fd) return fail(`Unknown field "${k}".`);
        if (!checkValue(fd.type, v)) return fail(`Invalid ${fd.label.toLowerCase()}.`);
        oc[k] = v ?? null;
      }
      if (ck === "phones") {
        const ph = normalizePhone(String(oc.number ?? ""));
        if (ph.error || !ph.value) return fail(ph.error ?? "A phone number is empty.");
        oc.number = ph.value;
      }
      outList.push(oc);
    }
    outChildren[ck] = outList;
  }
  return { ok: true, snap: { v: 1, kind, fields: outFields, children: outChildren } };
}
