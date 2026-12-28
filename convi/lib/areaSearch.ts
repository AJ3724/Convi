import { AREAS, DISTRICTS } from "@/lib/areas";

export type AreaMatch = { district: string; cadaster: string; custom?: boolean };
export type CustomCadaster = { id: string; district: string; name: string };

type Entry = AreaMatch & { n: string; words: string[] };

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

// lowercase, no accents, no spaces or hyphens, repeated letters collapsed
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/(.)\1+/g, "$1");

const clean = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

// The spelling we store: trimmed, single spaces
export const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

const entry = (district: string, cadaster: string, custom: boolean): Entry => ({
  district,
  cadaster,
  ...(custom ? { custom: true } : {}),
  n: norm(cadaster),
  words: cadaster.split(/[\s-]+/).map(norm).filter(Boolean),
});

const STATIC: Entry[] = DISTRICTS.flatMap((district) =>
  AREAS[district].map((cadaster) => entry(district, cadaster, false))
);

// Static entries plus the user's own, built once per list (the hook keeps the same array)
const cache = new WeakMap<CustomCadaster[], Entry[]>();

function indexFor(extra: CustomCadaster[]): Entry[] {
  if (extra.length === 0) return STATIC;
  const hit = cache.get(extra);
  if (hit) return hit;
  const out = [...STATIC];
  for (const c of extra) {
    if (!AREAS[c.district]) continue;
    const t = clean(c.name);
    if (out.some((e) => e.district === c.district && clean(e.cadaster) === t)) continue;
    out.push(entry(c.district, c.name, true));
  }
  cache.set(extra, out);
  return out;
}

function lev(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

const toMatch = (e: Entry): AreaMatch => ({
  district: e.district,
  cadaster: e.cadaster,
  ...(e.custom ? { custom: true } : {}),
});

export function searchAreas(
  query: string,
  district = "",
  limit = 8,
  extra: CustomCadaster[] = []
): AreaMatch[] {
  const q = norm(query);
  if (!q) return [];
  const index = indexFor(extra);
  const pool = district ? index.filter((i) => i.district === district) : index;
  const maxEdit = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;

  const scored: { m: Entry; score: number }[] = [];
  for (const m of pool) {
    let score = -1;
    if (m.n.startsWith(q)) score = 0;
    else if (m.words.some((w) => w.startsWith(q))) score = 1;
    else if (m.n.includes(q)) score = 2;
    else if (maxEdit > 0) {
      const d = Math.min(
        lev(q, m.n.slice(0, q.length), maxEdit),
        ...m.words.map((w) => lev(q, w.slice(0, q.length), maxEdit))
      );
      if (d <= maxEdit) score = 3 + d;
    }
    if (score >= 0) scored.push({ m, score });
  }

  scored.sort((a, b) => a.score - b.score || collator.compare(a.m.cadaster, b.m.cadaster));
  return scored.slice(0, limit).map((s) => toMatch(s.m));
}

// Exact name (ignoring case and extra spaces) inside one district
export function findCadaster(
  district: string,
  text: string,
  extra: CustomCadaster[] = []
): string | null {
  const t = clean(text);
  return indexFor(extra).find((e) => e.district === district && clean(e.cadaster) === t)?.cadaster ?? null;
}

// Districts that contain exactly this name (some names exist in two districts)
export function districtsWithCadaster(text: string, extra: CustomCadaster[] = []): string[] {
  const t = clean(text);
  const found = new Set(
    indexFor(extra)
      .filter((e) => clean(e.cadaster) === t)
      .map((e) => e.district)
  );
  return DISTRICTS.filter((d) => found.has(d));
}

// A different but very similar name in the same district (within 1 edit), to avoid near-duplicates
export function nearestCadaster(
  district: string,
  text: string,
  extra: CustomCadaster[] = []
): string | null {
  const t = clean(text);
  const q = norm(text);
  if (q.length < 4) return null;
  let best: { name: string; d: number } | null = null;
  for (const e of indexFor(extra)) {
    if (e.district !== district || clean(e.cadaster) === t) continue;
    const d = lev(q, e.n, 1);
    if (d <= 1 && (!best || d < best.d)) best = { name: e.cadaster, d };
  }
  return best?.name ?? null;
}
