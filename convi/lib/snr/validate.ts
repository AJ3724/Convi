import { normalizePhone } from "@/lib/places";
import { DISTRICTS } from "@/lib/areas";
import { findCadaster, type CustomCadaster } from "@/lib/areaSearch";
import { COLLS, FIELDS, LIMITS, bubbleLimit, maxBytes, type FieldDef, type Kind } from "@/lib/snr/kinds";
import type { Child, Snap } from "@/lib/snr/diff";

// Strict check of a version the server is about to apply: only the known fields of the
// kind, right types, size limits; phone numbers normalized; districts and cadasters in
// their usual spelling; every note on a page of the same book. Anything else is refused
// (user_id, ids, timestamps, unknown keys). The database checks again when it writes.

const TEXT_MAX = 10000;

type Result = { ok: true; snap: Snap } | { ok: false; error: string };

export type ValidateOptions = {
  cadasters?: CustomCadaster[]; // the shared cadaster list (for the usual spelling)
  // My version now: a child that is exactly as it is there was not changed by this apply,
  // so an old phone number or district that today's rules would refuse is kept as it is.
  current?: Snap | null;
};

function checkValue(def: FieldDef, v: unknown): boolean {
  if (v === null || v === undefined) return true;
  switch (def.type) {
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "bool":
      return typeof v === "boolean";
    case "datetime":
      return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
    case "url":
      return typeof v === "string" && v.length <= 2000 && /^https?:\/\//i.test(v);
    case "ref":
      return typeof v === "string" && v.length <= 80;
    default:
      return typeof v === "string" && v.length <= TEXT_MAX;
  }
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Place rules (a single place's fields, or a place in a folder). Returns an error or null.
function placeRules(p: Record<string, unknown>, opts: ValidateOptions, untouched: boolean, what: string): string | null {
  if (typeof p.phone === "string") {
    const ph = normalizePhone(p.phone);
    if (ph.error) {
      if (!untouched) return `${what}: ${ph.error}`;
    } else p.phone = ph.value;
  }
  if (typeof p.district === "string" && p.district.trim()) {
    const d = DISTRICTS.find((x) => x.toLowerCase() === (p.district as string).trim().toLowerCase());
    if (d) p.district = d;
    else if (!untouched) return `${what}: unknown district “${p.district}”.`;
  }
  if (typeof p.district === "string" && typeof p.cadaster === "string" && p.cadaster.trim()) {
    const c = findCadaster(p.district, p.cadaster, opts.cadasters ?? []);
    if (c) p.cadaster = c;
  }
  return null;
}

export function validateSnap(kind: Kind, input: unknown, opts: ValidateOptions = {}): Result {
  const fail = (error: string): Result => ({ ok: false, error });
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("Invalid content.");
  const s = input as Record<string, unknown>;
  if (JSON.stringify(s).length > maxBytes(kind)) return fail("This is too large to send.");
  for (const k of Object.keys(s)) if (!["v", "kind", "fields", "children"].includes(k)) return fail(`Unknown part "${k}".`);
  if (s.kind !== kind) return fail("Wrong item type.");
  const fields = s.fields as Record<string, unknown> | undefined;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return fail("Invalid content.");

  const outFields: Record<string, unknown> = {};
  const known = new Map(FIELDS[kind].map((f) => [f.key, f]));
  for (const [k, v] of Object.entries(fields)) {
    const def = known.get(k);
    if (!def) return fail(`Unknown field "${k}".`);
    if (!checkValue(def, v)) return fail(`Invalid ${def.label.toLowerCase()}.`);
    outFields[k] = v ?? null;
  }
  if (kind === "place") {
    const e = placeRules(outFields, opts, sameJson(fields.phone, opts.current?.fields?.phone) && sameJson(fields.district, opts.current?.fields?.district), "This place");
    if (e) return fail(e);
  } else if (typeof outFields.phone === "string") {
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
    const limit = ck === "bubbles" ? bubbleLimit(kind) : LIMITS[ck] ?? 50;
    if (list.length > limit) return fail(`Too many ${def.label.toLowerCase()} (at most ${limit}).`);
    const cf = new Map(def.fields.map((f) => [f.key, f]));
    const mineNow = new Map((opts.current?.children?.[ck] ?? []).map((c) => [c.k, c]));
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
        if (!checkValue(fd, v)) return fail(`Invalid ${fd.label.toLowerCase()}.`);
        oc[k] = v ?? null;
      }
      if (ck === "phones") {
        const ph = normalizePhone(String(oc.number ?? ""));
        if (ph.error || !ph.value) return fail(ph.error ?? "A phone number is empty.");
        oc.number = ph.value;
      }
      if (ck === "places") {
        if (typeof oc.name !== "string" || !oc.name.trim()) return fail("A place has no name.");
        const untouched = sameJson(c, mineNow.get(c.k));
        const e = placeRules(oc, opts, untouched, `“${String(oc.name).slice(0, 60)}”`);
        if (e) return fail(e);
      }
      outList.push(oc);
    }
    outChildren[ck] = outList;
  }

  // every reference points at a child of this version (a note's page)
  for (const c of COLLS[kind]) {
    for (const f of c.fields) {
      if (f.type !== "ref" || !f.ref) continue;
      const targets = new Set((outChildren[f.ref] ?? []).map((x) => x.k));
      for (const x of outChildren[c.key] ?? []) {
        if (typeof x[f.key] !== "string" || !targets.has(x[f.key] as string)) return fail(`A ${c.one} is on a ${f.label.toLowerCase()} that isn't there.`);
      }
    }
  }
  return { ok: true, snap: { v: 1, kind, fields: outFields, children: outChildren } };
}
