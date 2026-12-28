import { normalizeMapUrl } from "@/lib/coords";
import { coordsFromInput } from "@/lib/mapLinks";
import { AREAS } from "@/lib/areas";

export type Place = {
  id: string;
  folder_id: string | null; // null = single location (no folder)
  name: string;
  destination: string | null;
  description: string | null;
  address: string | null; // old field, only displayed
  map_url: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  district: string | null;
  cadaster: string | null;
};

export const PLACE_COLUMNS =
  "id, folder_id, name, destination, description, address, map_url, phone, latitude, longitude, district, cadaster";

// Supabase returns an embedded row as an object or a one-item array
export type Maybe<T> = T | T[] | null;
export const first = <T,>(x: Maybe<T>): T | null => (Array.isArray(x) ? x[0] ?? null : x);

export type FolderRef = { id: string; name: string };
export type PlaceWithFolder = Place & { folders?: Maybe<FolderRef> };
export const folderOf = (p: PlaceWithFolder): FolderRef | null => first(p.folders ?? null);

export const SINGLE_LABEL = "Single location";

// Where a saved place lives in the app (its folder page, scrolled to its card)
export const placeHref = (p: { id: string; folder_id: string | null }) =>
  `${p.folder_id ? `/folders/${p.folder_id}` : "/folders/single"}#place-${p.id}`;

// Google Maps for a pin: the saved link when there is one, otherwise the coordinates
export const googlePinUrl = (lat: number, lng: number, mapUrl?: string | null) =>
  mapUrl || `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

// Copies to the clipboard. Falls back to the older copy command (still works in some
// installed PWAs where the Clipboard API is blocked). Returns false if both fail.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export type PlaceFormValues = {
  link: string;
  district: string;
  cadaster: string;
  name: string;
  destination: string;
  comment: string;
  phone: string;
  lat: string;
  lng: string;
  folderId?: string; // only when the form offers moving the place; "" = no folder
};

export type PlaceRow = {
  name: string;
  destination: string | null;
  description: string | null;
  map_url: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  district: string;
  cadaster: string;
  city: string;
};

export const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export const hasCoords = (p: Place) => p.latitude !== null && p.longitude !== null;

export const coordText = (p: Place) =>
  `${p.latitude!.toFixed(6)}, ${p.longitude!.toFixed(6)}`;

export function mapsLink(p: Place) {
  if (p.map_url) return p.map_url;
  if (hasCoords(p)) return `https://www.google.com/maps?q=${p.latitude},${p.longitude}`;
  if (p.address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}`;
  }
  return null;
}

// Lebanese numbers like 03 123 456 become +9613123456 automatically.
export function normalizePhone(raw: string): { value: string | null; error: string | null } {
  let p = raw.replace(/[\s().-]/g, "");
  if (!p) return { value: null, error: null };
  if (p.startsWith("00")) p = "+" + p.slice(2);
  else if (p.startsWith("0")) p = "+961" + p.slice(1);
  else if (!p.startsWith("+") && /^\d{7,8}$/.test(p)) p = "+961" + p;
  if (!/^\+[1-9]\d{6,14}$/.test(p)) {
    return {
      value: null,
      error:
        "That phone number isn't valid. Use a Lebanese number like 03 123 456, or an international one like +96171123456.",
    };
  }
  return { value: p, error: null };
}

export async function preparePlace(
  v: PlaceFormValues
): Promise<{ row: PlaceRow | null; error: string | null }> {
  const fail = (error: string) => ({ row: null, error });

  const name = v.name.trim();
  if (!name) return fail("Enter a location name.");
  if (!v.district || !AREAS[v.district]) return fail("Choose a district.");
  const cadaster = v.cadaster.trim();
  if (!cadaster) return fail("Choose a cadaster.");

  const ph = normalizePhone(v.phone);
  if (ph.error) return fail(ph.error);

  let latitude: number | null = null;
  let longitude: number | null = null;
  const hasLat = v.lat.trim() !== "";
  const hasLng = v.lng.trim() !== "";
  if (hasLat !== hasLng) return fail("Enter both latitude and longitude, or leave both empty.");

  if (hasLat && hasLng) {
    const la = Number(v.lat);
    const ln = Number(v.lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
      return fail("Coordinates are not valid.");
    }
    latitude = la;
    longitude = ln;
  } else if (v.link.trim()) {
    const { coords } = await coordsFromInput(v.link);
    if (coords) {
      latitude = coords.lat;
      longitude = coords.lng;
    }
  }

  return {
    row: {
      name,
      destination: v.destination.trim() || null,
      description: v.comment.trim() || null,
      map_url: normalizeMapUrl(v.link) || null,
      phone: ph.value,
      latitude,
      longitude,
      district: v.district,
      cadaster,
      city: cadaster, // lets the Map builder's city filter group by cadaster
    },
    error: null,
  };
}

export const MIGRATION_MSG =
  "The database isn't up to date for single locations and custom cadasters. Run supabase/migrations/20261228120000_single_locations_custom_cadasters.sql in the Supabase SQL editor first.";

export function dbError(message: string) {
  if (/folder_id/i.test(message) && /null/i.test(message)) return MIGRATION_MSG;
  if (/custom_cadasters/i.test(message)) return MIGRATION_MSG;
  return /column/i.test(message) && /district|cadaster|destination/i.test(message)
    ? "The database is missing the new columns (district, cadaster or destination). Run the SQL steps in Supabase first."
    : message;
}

// Values for editing an existing place in PlaceForm
export const initialFor = (p: Place): Partial<PlaceFormValues> => ({
  link: p.map_url ?? "",
  district: p.district ?? "",
  cadaster: p.cadaster ?? "",
  name: p.name,
  destination: p.destination ?? "",
  comment: p.description ?? "",
  phone: p.phone ?? "",
  lat: p.latitude !== null ? String(p.latitude) : "",
  lng: p.longitude !== null ? String(p.longitude) : "",
});

// Search: cadaster, phone, location name, destination (also the comment and district)
export function matchesSearch(p: Place, raw: string) {
  const q = raw.trim().toLowerCase();
  if (!q) return true;
  const qDigits = q.replace(/\D/g, "").replace(/^0+/, "");
  const phoneDigits = (p.phone ?? "").replace(/\D/g, "");
  return (
    p.name.toLowerCase().includes(q) ||
    (p.destination ?? "").toLowerCase().includes(q) ||
    (p.cadaster ?? "").toLowerCase().includes(q) ||
    (p.district ?? "").toLowerCase().includes(q) ||
    (p.description ?? "").toLowerCase().includes(q) ||
    (p.phone ?? "").includes(q) ||
    (qDigits.length > 0 && phoneDigits.includes(qDigits))
  );
}

// A to Z by cadaster, then by name. Places without a cadaster go last.
export function byCadaster(a: Place, b: Place) {
  const x = (a.cadaster ?? "").trim();
  const y = (b.cadaster ?? "").trim();
  if (!x && !y) return collator.compare(a.name, b.name);
  if (!x) return 1;
  if (!y) return -1;
  return collator.compare(x, y) || collator.compare(a.name, b.name);
}

/* ---------- hand places over to the Map builder ---------- */

// The unsaved map lives in localStorage, one draft per account, so two people sharing a
// device (or the super admin acting as someone) never see each other's draft.
const LEGACY_DRAFT_KEY = "convi:map-draft:v1";
export const draftKeyFor = (ownerId: string) => `convi:map-draft:v2:${ownerId}`;

// Read this account's draft, adopting the old shared draft once (from before accounts existed)
export function readDraft(ownerId: string): string | null {
  try {
    const key = draftKeyFor(ownerId);
    const own = localStorage.getItem(key);
    if (own) return own;
    const legacy = localStorage.getItem(LEGACY_DRAFT_KEY);
    if (legacy) {
      localStorage.setItem(key, legacy);
      localStorage.removeItem(LEGACY_DRAFT_KEY);
    }
    return legacy;
  } catch {
    return null;
  }
}

// A saved map changed on the server (changes accepted, version restored): forget the Map
// builder's draft of it, so autosave can't write the older stops back over it
export function dropMapDraft(ownerId: string, mapId: string) {
  try {
    const key = draftKeyFor(ownerId);
    const raw = localStorage.getItem(key);
    if (raw && (JSON.parse(raw) as { mapId?: string | null }).mapId === mapId) localStorage.removeItem(key);
  } catch {
    // no storage: nothing to drop
  }
}

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export async function sendToMapBuilder(
  list: Place[],
  mapName: string,
  opts: { ownerId: string; confirm: (message: string) => Promise<boolean> }
): Promise<{ status: "ok" | "cancelled" | "error"; count?: number; error?: string }> {
  const withCoords = list.filter(hasCoords);
  if (withCoords.length === 0) {
    return {
      status: "error",
      error: "None of these places has coordinates, so there is nothing to draw. Edit them and add a map link.",
    };
  }

  try {
    const raw = readDraft(opts.ownerId);
    if (raw) {
      const d = JSON.parse(raw) as { stops?: unknown[]; mapId?: string | null };
      if (Array.isArray(d.stops) && d.stops.length > 0 && !d.mapId) {
        const ok = await opts.confirm(
          "You have an unsaved map in progress in the Map builder. Replace it with this one?"
        );
        if (!ok) return { status: "cancelled" };
      }
    }

    const stops = withCoords.map((p) => ({
      id: uid(),
      lat: p.latitude as number,
      lng: p.longitude as number,
      itemKey: `places:${p.id}`,
    }));
    const labels: Record<string, string> = {};
    stops.forEach((s, i) => {
      labels[s.id] = withCoords[i].name;
    });

    localStorage.setItem(
      draftKeyFor(opts.ownerId),
      JSON.stringify({ stops, labels, mode: "off", origin: null, mapId: null, name: mapName })
    );
    return { status: "ok", count: stops.length };
  } catch {
    return { status: "error", error: "Couldn't hand the places over to the Map builder." };
  }
}
