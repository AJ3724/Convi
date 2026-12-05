import { AREAS, DISTRICTS } from "@/lib/areas";

export type AreaMatch = { district: string; cadaster: string };

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

// lowercase, no accents, no spaces or hyphens, repeated letters collapsed
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/(.)\1+/g, "$1");

const clean = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const INDEX = DISTRICTS.flatMap((district) =>
  AREAS[district].map((cadaster) => ({
    district,
    cadaster,
    n: norm(cadaster),
    words: cadaster.split(/[\s-]+/).map(norm).filter(Boolean),
  }))
);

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

export function searchAreas(query: string, district = "", limit = 8): AreaMatch[] {
  const q = norm(query);
  if (!q) return [];
  const pool = district ? INDEX.filter((i) => i.district === district) : INDEX;
  const maxEdit = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;

  const scored: { m: (typeof INDEX)[number]; score: number }[] = [];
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
  return scored.slice(0, limit).map((s) => ({ district: s.m.district, cadaster: s.m.cadaster }));
}

// Exact name (ignoring case and extra spaces) inside one district
export function findCadaster(district: string, text: string): string | null {
  const t = clean(text);
  return (AREAS[district] ?? []).find((c) => clean(c) === t) ?? null;
}

// Districts that contain exactly this name (some names exist in two districts)
export function districtsWithCadaster(text: string): string[] {
  const t = clean(text);
  return DISTRICTS.filter((d) => AREAS[d].some((c) => clean(c) === t));
}