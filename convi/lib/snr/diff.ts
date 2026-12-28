import { COLLS, FIELDS, KIND_LABEL, type Kind } from "@/lib/snr/kinds";

// Versions as the database builds them: children carry an opaque link key "k"
// (or "mine:<id>" for my own rows the other side hasn't seen yet).
export type Child = { k: string } & Record<string, unknown>;
export type Snap = { v: number; kind: Kind; fields: Record<string, unknown>; children: Record<string, Child[]> };

export type ChangeType = "field" | "added" | "removed" | "changed";
export type Change = {
  id: string; // f:<field> | c:<coll>:<key>
  type: ChangeType;
  coll?: string;
  key?: string;
  field?: string;
  fields?: string[]; // for a changed child: which of its fields
  base: unknown; // value or child in the base
  proposed: unknown; // value or child in the proposal
  mine: unknown; // value or child in my version now (undefined: not known)
  conflict: boolean; // I changed the same thing since the base
  already: boolean; // my version already has it (nothing to do)
};

const norm = (v: unknown) => (v === undefined || v === "" ? null : v);
export const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

const childFields = (kind: Kind, coll: string) => COLLS[kind].find((c) => c.key === coll)?.fields.map((f) => f.key) ?? [];

function sameChild(kind: Kind, coll: string, a: Child | undefined, b: Child | undefined) {
  if (!a || !b) return a === b;
  return childFields(kind, coll).every((f) => same(a[f], b[f]));
}

// What makes two children "the same thing" when their keys differ (both sides added it)
function naturalKey(coll: string, c: Child): string {
  const s = (v: unknown) => String(v ?? "").trim().toLowerCase();
  switch (coll) {
    case "addresses":
    case "emails":
      return s(c.email);
    case "phones":
      return s(c.number).replace(/[^\d+]/g, "");
    case "stops":
      return `${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}`;
    case "bubbles":
      return `${s(c.page)}:${s(c.type)}:${s(c.content)}`;
    case "places":
      return `${s(c.name)}|${c.latitude == null ? "" : Number(c.latitude).toFixed(5)},${c.longitude == null ? "" : Number(c.longitude).toFixed(5)}`;
    case "pages":
      return s(c.title);
    default:
      return c.k;
  }
}

const byKey = (list: Child[] | undefined) => new Map((list ?? []).map((c) => [c.k, c]));

// The changes from base to proposed, each compared with my version now (for conflicts)
export function diff(kind: Kind, base: Snap, proposed: Snap, mine?: Snap | null): Change[] {
  const out: Change[] = [];
  for (const f of FIELDS[kind]) {
    const b = base.fields?.[f.key];
    const p = proposed.fields?.[f.key];
    if (same(b, p)) continue;
    const m = mine ? mine.fields?.[f.key] : undefined;
    out.push({
      id: `f:${f.key}`,
      type: "field",
      field: f.key,
      base: b,
      proposed: p,
      mine: m,
      conflict: !!mine && !same(m, b) && !same(m, p),
      already: !!mine && same(m, p),
    });
  }
  for (const c of COLLS[kind]) {
    const bm = byKey(base.children?.[c.key]);
    const pm = byKey(proposed.children?.[c.key]);
    const mm = byKey(mine?.children?.[c.key]);
    const mineNatural = new Map((mine?.children?.[c.key] ?? []).map((x) => [naturalKey(c.key, x), x]));
    for (const [k, p] of pm) {
      const b = bm.get(k);
      const m = mine ? mm.get(k) : undefined;
      if (!b) {
        const twin = m ?? (mine ? mineNatural.get(naturalKey(c.key, p)) : undefined);
        out.push({
          id: `c:${c.key}:${k}`, type: "added", coll: c.key, key: k, base: undefined, proposed: p, mine: twin,
          conflict: !!twin && !sameChild(kind, c.key, twin, p),
          already: !!twin && sameChild(kind, c.key, twin, p),
        });
      } else if (!sameChild(kind, c.key, b, p)) {
        const fields = childFields(kind, c.key).filter((f) => !same(b[f], p[f]));
        out.push({
          id: `c:${c.key}:${k}`, type: "changed", coll: c.key, key: k, fields, base: b, proposed: p, mine: m,
          conflict: !!mine && (!m || (!sameChild(kind, c.key, m, b) && !sameChild(kind, c.key, m, p))),
          already: !!m && sameChild(kind, c.key, m, p),
        });
      }
    }
    for (const [k, b] of bm) {
      if (pm.has(k)) continue;
      const m = mine ? mm.get(k) : undefined;
      out.push({
        id: `c:${c.key}:${k}`, type: "removed", coll: c.key, key: k, base: b, proposed: undefined, mine: m,
        conflict: !!m && !sameChild(kind, c.key, m, b),
        already: !!mine && !m,
      });
    }
  }
  return out;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// Children that point at another child (a note's page) and what they point at
function refsOf(kind: Kind): { coll: string; field: string; target: string }[] {
  const out: { coll: string; field: string; target: string }[] = [];
  for (const c of COLLS[kind]) for (const f of c.fields) if (f.type === "ref" && f.ref) out.push({ coll: c.key, field: f.key, target: f.ref });
  return out;
}

// "start" with the chosen changes applied (the rest of start stays as it is).
// Afterwards every note is on a page that exists: a page it needs is taken from the
// proposal, and notes whose page is gone (a removed page) go with it.
export function merge(kind: Kind, start: Snap, base: Snap, proposed: Snap, chosen: Set<string>): Snap {
  const out = clone(start);
  out.fields = out.fields ?? {};
  out.children = out.children ?? {};
  for (const ch of diff(kind, base, proposed, start)) {
    if (!chosen.has(ch.id)) continue;
    if (ch.type === "field" && ch.field) {
      out.fields[ch.field] = proposed.fields?.[ch.field] ?? null;
      continue;
    }
    const coll = ch.coll!;
    const list = out.children[coll] ?? [];
    const p = ch.proposed as Child | undefined;
    const at = list.findIndex((c) => c.k === ch.key);
    if (ch.type === "removed") {
      if (at >= 0) list.splice(at, 1);
    } else if (ch.type === "added") {
      // already there under my own key (I added the same thing): leave mine
      const twin = list.findIndex((c) => naturalKey(coll, c) === naturalKey(coll, p!));
      if (at < 0 && twin < 0) list.push(clone(p!));
      else if (at >= 0) list[at] = clone(p!);
    } else if (ch.type === "changed") {
      if (at >= 0) list[at] = clone(p!);
      else list.push(clone(p!));
    }
    out.children[coll] = list;
  }
  for (const r of refsOf(kind)) {
    const targets = out.children[r.target] ?? [];
    const has = new Set(targets.map((t) => t.k));
    const kept: Child[] = [];
    for (const c of out.children[r.coll] ?? []) {
      const to = c[r.field];
      if (typeof to !== "string" || has.has(to)) {
        kept.push(c);
        continue;
      }
      const need = (proposed.children?.[r.target] ?? []).find((t) => t.k === to);
      if (need) {
        targets.push(clone(need));
        has.add(to);
        kept.push(c);
      }
    }
    out.children[r.target] = targets;
    out.children[r.coll] = kept;
  }
  for (const c of Object.keys(out.children)) out.children[c].sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
  return out;
}

export const changeIds = (changes: Change[]) => changes.map((c) => c.id);

// Changes that make no sense alone: a note added on a new page needs that page,
// and removing a page removes its notes. id -> the ids that go with it.
export function companions(kind: Kind, changes: Change[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of refsOf(kind)) {
    const pageChange = new Map(changes.filter((c) => c.coll === r.target).map((c) => [c.key!, c]));
    for (const c of changes) {
      if (c.coll !== r.coll) continue;
      const to = (c.proposed as Child | undefined)?.[r.field];
      const pc = typeof to === "string" ? pageChange.get(to) : undefined;
      if (pc?.type === "added") out.set(c.id, [...(out.get(c.id) ?? []), pc.id]);
      const from = (c.base as Child | undefined)?.[r.field];
      const gone = typeof from === "string" ? pageChange.get(from) : undefined;
      if (gone?.type === "removed" && c.type === "removed") out.set(gone.id, [...(out.get(gone.id) ?? []), c.id]);
    }
  }
  return out;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// "Folder name changed · 3 places added · 2 changed · 1 removed"
export function summary(kind: Kind, changes: Change[]): string {
  const parts: string[] = [];
  for (const ch of changes) {
    if (ch.type !== "field") continue;
    const label = FIELDS[kind].find((f) => f.key === ch.field)?.label ?? ch.field ?? "";
    parts.push(`${label} changed`);
  }
  for (const c of COLLS[kind]) {
    const of = changes.filter((x) => x.coll === c.key);
    if (of.length === 0) continue;
    let first = true;
    for (const t of ["added", "changed", "removed"] as const) {
      const k = of.filter((x) => x.type === t).length;
      if (!k) continue;
      parts.push(first ? `${plural(k, c.one)} ${t}` : `${k} ${t}`);
      first = false;
    }
  }
  if (parts.length === 0) return `No differences in this ${KIND_LABEL[kind].toLowerCase()}.`;
  return parts.join(" · ");
}
