"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useDraftId, useOwnerId } from "@/lib/me";
import SnrItemBar, { LinkMarker } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useViewing } from "@/lib/viewing";
import PageHeader from "@/components/PageHeader";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { Banner, EmptyState, ErrorText, ListSkeleton, SectionLabel } from "@/components/ui/Display";
import { Button, IconButton } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/Field";
import { Checkbox, Chip, OverflowMenu } from "@/components/ui/Controls";
import { ListRow } from "@/components/ui/List";
import { Icon } from "@/components/ui/Icon";
import { buttonClass, cardClass, cx, inputClass, pageClass } from "@/components/ui/styles";
import { PIN } from "@/lib/mapColors";
import { coordsFromInput } from "@/lib/mapLinks";
import { formatDuration, formatKm, googleDirectionsUrl, reverseCity } from "@/lib/geo";
import { planTrip, type Leg } from "@/lib/routing";
import type { MapPoint } from "@/components/RouteMap";
import { SINGLE_LABEL, draftKeyFor, googlePinUrl, readDraft } from "@/lib/places";
import StopInfoSheet, { type InfoStatus, type StopInfo } from "@/components/StopInfoSheet";

const RouteMap = dynamic(() => import("@/components/RouteMap"), {
  ssr: false,
  loading: () => (
    <div className="h-80 w-full animate-pulse rounded-2xl bg-divider sm:h-96" />
  ),
});

type Item = {
  key: string;
  table: "places" | "hot_locations";
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lng: number;
  source: string;
};
type Stop = { id: string; lat: number; lng: number; itemKey?: string };
type SavedStop = Stop & { label: string };
type Pos = { lat: number; lng: number; acc: number; at: number };
type Mode = "off" | "origin" | "free";
type PlanState = {
  key: string;
  orderIds: string[];
  path: [number, number][] | null;
  km: number;
  sec: number | null;
  legs: Record<string, Leg | null>;
};
type SavedMap = {
  id: string;
  name: string;
  mode: Mode;
  origin: Pos | null;
  stops: SavedStop[];
  updated_at: string;
};
type Draft = {
  stops: Stop[];
  labels: Record<string, string>;
  mode: Mode;
  origin: Pos | null;
  mapId: string | null;
  name: string;
};
type SaveState = "idle" | "saving" | "saved" | "error";

type Maybe<T> = T | T[] | null;
type PlaceRow = {
  id: string;
  folder_id: string | null;
  name: string;
  destination: string | null;
  address: string | null;
  description: string | null;
  phone: string | null;
  map_url: string | null;
  district: string | null;
  cadaster: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  folders: Maybe<{ id: string; name: string }>;
};
type HotRow = {
  id: string;
  name: string;
  description: string | null;
  city: string | null;
  latitude: number;
  longitude: number;
};


const first = <T,>(x: Maybe<T>): T | null => (Array.isArray(x) ? x[0] ?? null : x);
const norm = (c: string | null) => (c ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const NONE = "__none__";

const cleanOrigin = (o: Pos | null | undefined): Pos | null =>
  o && Number.isFinite(o.lat) && Number.isFinite(o.lng)
    ? { lat: o.lat, lng: o.lng, acc: o.acc ?? 0, at: o.at ?? 0 }
    : null;

const cleanStop = (x: SavedStop): SavedStop => ({
  id: x.id,
  lat: x.lat,
  lng: x.lng,
  label: x.label ?? "",
  ...(x.itemKey ? { itemKey: x.itemKey } : {}),
});

function planKey(mode: Mode, origin: Pos | null, stops: Stop[]) {
  const o = mode === "origin" && origin ? `${origin.lat},${origin.lng}` : "";
  const s = stops
    .map((x) => `${x.id}:${x.lat},${x.lng}`)
    .sort()
    .join(";");
  return `${mode}|${o}|${s}`;
}

function getPosition(): Promise<Omit<Pos, "at">> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject({ code: 0 });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => reject(e),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });
}

const mapUrlOf = (i: StopInfo | undefined) => (i?.kind === "place" ? i.mapUrl : null);

const legText = (l: Leg | null | undefined) =>
  l ? `${formatKm(l.km)}${l.sec !== null ? ` · ${formatDuration(l.sec)}` : ""}` : "";

const btn = buttonClass("secondary", "sm");
const input = inputClass;

export default function MapBuilderPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  // whose places and maps are listed: mine, or the owner's while viewing their screens (read only)
  const viewing = useViewing();
  const readOnly = viewing !== null;
  const owner = useOwnerId();
  // the draft is kept per account (and per acted-as account); a viewer's map is their own draft
  const draftId = useDraftId();
  const snrStates = useItemStates("saved_map");
  const [loadingItems, setLoadingItems] = useState(true);

  const [items, setItems] = useState<Item[]>([]);
  // live details of every saved location, by itemKey, for the stop info panel
  const [info, setInfo] = useState<Map<string, StopInfo>>(new Map());
  const [infoStatus, setInfoStatus] = useState<InfoStatus>("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hidden, setHidden] = useState(0);
  const [error, setError] = useState("");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const [stops, setStops] = useState<Stop[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [customInput, setCustomInput] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [adding, setAdding] = useState(false);

  const [mode, setMode] = useState<Mode>("off");
  const [origin, setOrigin] = useState<Pos | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [plan, setPlan] = useState<PlanState | null>(null);

  const [detecting, setDetecting] = useState(false);
  const [detectMsg, setDetectMsg] = useState("");
  const cancelDetect = useRef(false);

  // saved maps
  const [maps, setMaps] = useState<SavedMap[]>([]);
  const [mapsError, setMapsError] = useState("");
  const [mapId, setMapId] = useState<string | null>(null);
  const [mapName, setMapName] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [hydrated, setHydrated] = useState(false);
  const [restored, setRestored] = useState(false);
  const lastSaved = useRef<string | null>(null);
  const tripRef = useRef<HTMLElement>(null);

  /* ---------- loading data ---------- */

  const load = useCallback(async () => {
    if (!owner) return;
    const [pl, hl] = await Promise.all([
      supabase
        .from("places")
        .select(
          "id, folder_id, name, destination, address, description, phone, map_url, district, cadaster, city, latitude, longitude, folders(id, name)"
        )
        .eq("user_id", owner!),
      supabase.from("hot_locations").select("id, name, description, city, latitude, longitude").eq("user_id", owner!),
    ]);
    setLoadingItems(false);
    if (pl.error || hl.error) {
      setInfoStatus("error");
      return setError((pl.error ?? hl.error)!.message);
    }

    const out: Item[] = [];
    const details = new Map<string, StopInfo>();
    let skipped = 0;
    const allPlaces = (pl.data ?? []) as unknown as PlaceRow[];
    for (const p of allPlaces) {
      const folder = first(p.folders);
      details.set(`places:${p.id}`, {
        kind: "place",
        id: p.id,
        folderId: p.folder_id,
        folderName: folder?.name ?? null,
        name: p.name,
        destination: p.destination,
        description: p.description,
        address: p.address,
        phone: p.phone,
        mapUrl: p.map_url,
        district: p.district,
        cadaster: p.cadaster,
      });
      if (p.latitude === null || p.longitude === null) {
        skipped++;
        continue;
      }
      out.push({
        key: `places:${p.id}`,
        table: "places",
        id: p.id,
        name: p.name,
        description: p.description,
        address: p.address,
        city: p.city,
        lat: p.latitude,
        lng: p.longitude,
        source: p.folder_id ? `📁 ${folder?.name ?? "Folder"}` : `📍 ${SINGLE_LABEL}`,
      });
    }
    const allHot = (hl.data ?? []) as unknown as HotRow[];
    for (const h of allHot) {
      details.set(`hot_locations:${h.id}`, {
        kind: "hot",
        id: h.id,
        name: h.name,
        description: h.description,
        city: h.city,
      });
      out.push({
        key: `hot_locations:${h.id}`,
        table: "hot_locations",
        id: h.id,
        name: h.name,
        description: h.description,
        address: null,
        city: h.city,
        lat: h.latitude,
        lng: h.longitude,
        source: "🔥 Hot location",
      });
    }
    setItems(out);
    setInfo(details);
    setInfoStatus("ready");
    setHidden(skipped);
  }, [supabase, owner]);

  const loadMaps = useCallback(async () => {
    if (!owner) return;
    const { data, error } = await supabase
      .from("saved_maps")
      .select("id, name, mode, origin, stops, updated_at")
      .eq("user_id", owner!)
      .order("updated_at", { ascending: false });
    if (error) {
      setMapsError(
        error.message.includes("saved_maps")
          ? "Saved maps table not found. Run the saved_maps SQL in Supabase first."
          : error.message
      );
      return;
    }
    setMapsError("");
    setMaps((data ?? []) as unknown as SavedMap[]);
  }, [supabase, owner]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after an await inside load(), not synchronously
    load();
    loadMaps();
  }, [load, loadMaps]);

  /* ---------- restore the unsaved draft on this device ---------- */

  useEffect(() => {
    if (!draftId) return;
    try {
      const raw = readDraft(draftId);
      if (raw) {
        const d = JSON.parse(raw) as Draft;
        if (Array.isArray(d.stops) && d.stops.length > 0) {
          const o = cleanOrigin(d.origin);
          // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring the saved draft from localStorage after mount (avoids a hydration mismatch)
          setStops(d.stops);
          setLabels(d.labels ?? {});
          setMode(d.mode === "origin" && !o ? "off" : d.mode ?? "off");
          setOrigin(o);
          setMapId(d.mapId ?? null);
          setMapName(d.name ?? "");
          setRestored(true);
        }
      }
    } catch {
      // ignore a broken draft
    }
    setHydrated(true);
  }, [draftId]);

  useEffect(() => {
    if (!hydrated || !draftId) return;
    try {
      const key = draftKeyFor(draftId);
      if (stops.length === 0 && !mapId) localStorage.removeItem(key);
      else {
        const d: Draft = { stops, labels, mode, origin, mapId, name: mapName };
        localStorage.setItem(key, JSON.stringify(d));
      }
    } catch {
      // storage can be unavailable (private mode); saving to the database still works
    }
  }, [hydrated, draftId, stops, labels, mode, origin, mapId, mapName]);

  /* ---------- city filter ---------- */

  const cities = useMemo(() => {
    const m = new Map<string, { label: string; count: number }>();
    let none = 0;
    for (const i of items) {
      const k = norm(i.city);
      if (!k) {
        none++;
        continue;
      }
      const cur = m.get(k);
      if (cur) cur.count++;
      else m.set(k, { label: (i.city ?? "").trim(), count: 1 });
    }
    const list = [...m.entries()]
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => collator.compare(a.label, b.label));
    return { list, none };
  }, [items]);

  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      items
        .filter((i) => {
          if (cityFilter === NONE) {
            if (norm(i.city)) return false;
          } else if (cityFilter !== "all" && norm(i.city) !== cityFilter) {
            return false;
          }
          if (!q) return true;
          return [i.name, i.description, i.address, i.city, i.source].some((v) =>
            (v ?? "").toLowerCase().includes(q)
          );
        })
        .sort((a, b) => collator.compare(a.name, b.name)),
    [items, cityFilter, q]
  );

  async function editCity(it: Item) {
    if (readOnly) return;
    const v = await dialogs.prompt({
      title: `City for "${it.name}"`,
      label: "City",
      message: "Leave it empty to clear the city.",
      defaultValue: it.city ?? "",
    });
    if (v === null) return;
    const city = v.trim() || null;
    const { error } = await supabase.from(it.table).update({ city }).eq("id", it.id);
    if (error) return setError(error.message);
    setItems((list) => list.map((x) => (x.key === it.key ? { ...x, city } : x)));
  }

  async function detectCities() {
    const missing = items.filter((i) => !norm(i.city));
    if (readOnly || missing.length === 0) return;
    setError("");
    setDetecting(true);
    cancelDetect.current = false;
    let found = 0;
    let notFound = 0;

    for (let n = 0; n < missing.length; n++) {
      if (cancelDetect.current) break;
      const it = missing[n];
      setDetectMsg(`Detecting ${n + 1} of ${missing.length}...`);
      const city = await reverseCity(it.lat, it.lng);
      if (city) {
        const { error } = await supabase.from(it.table).update({ city }).eq("id", it.id);
        if (error) {
          setError(error.message);
          break;
        }
        setItems((list) => list.map((x) => (x.key === it.key ? { ...x, city } : x)));
        found++;
      } else {
        notFound++;
      }
      await sleep(1100); // Nominatim allows about 1 request per second
    }

    setDetecting(false);
    setDetectMsg(`Done: ${found} found${notFound ? `, ${notFound} not found` : ""}.`);
  }

  /* ---------- choosing stops ---------- */

  const selectedKeys = useMemo(
    () => new Set(stops.map((s) => s.itemKey).filter(Boolean) as string[]),
    [stops]
  );

  function toggleItem(i: Item) {
    const existing = stops.find((s) => s.itemKey === i.key);
    if (existing) {
      setStops((list) => list.filter((s) => s.id !== existing.id));
      return;
    }
    const id = uid();
    setStops((list) => [...list, { id, lat: i.lat, lng: i.lng, itemKey: i.key }]);
    setLabels((m) => ({ ...m, [id]: i.name }));
  }

  function selectAllShown() {
    const have = new Set(stops.map((s) => s.itemKey));
    const add = shown.filter((i) => !have.has(i.key));
    if (add.length === 0) return;
    const newStops = add.map((i) => ({ id: uid(), lat: i.lat, lng: i.lng, itemKey: i.key }));
    setStops((list) => [...list, ...newStops]);
    setLabels((m) => {
      const next = { ...m };
      newStops.forEach((s, k) => {
        next[s.id] = add[k].name;
      });
      return next;
    });
  }

  function rename(id: string, label: string) {
    setLabels((m) => ({ ...m, [id]: label }));
  }

  function removeStop(id: string) {
    setStops((list) => list.filter((s) => s.id !== id));
  }

  async function addCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customInput.trim()) return;
    setError("");
    setAdding(true);
    const { coords, name } = await coordsFromInput(customInput);
    setAdding(false);
    if (!coords) {
      return setError(
        "Couldn't read a location from that. Paste a Google Maps link or type coordinates like 34.4367, 35.8497."
      );
    }
    const id = uid();
    setStops((list) => [...list, { id, lat: coords.lat, lng: coords.lng }]);
    setLabels((m) => ({
      ...m,
      [id]: customLabel.trim() || name || `Stop ${stops.length + 1}`,
    }));
    setCustomInput("");
    setCustomLabel("");
  }

  /* ---------- my location + automatic route ---------- */

  async function locate() {
    setGeoError("");
    setLocating(true);
    try {
      const p = await getPosition();
      setOrigin({ ...p, at: Date.now() });
      setMode("origin");
    } catch (e) {
      const code = (e as { code?: number }).code;
      setGeoError(
        code === 1
          ? "Location permission was denied. Allow it in your browser's site settings, then try again."
          : code === 2
          ? "Your location is unavailable. Turn on GPS / location services and try again."
          : code === 3
          ? "Timed out getting your location. Try again, ideally outdoors or near a window."
          : "This browser can't read your location."
      );
    } finally {
      setLocating(false);
    }
  }

  useEffect(() => {
    if (mode === "off" || stops.length === 0) return;
    if (mode === "origin" && !origin) return;

    const eo = mode === "origin" ? origin : null;
    const key = planKey(mode, origin, stops);
    const ctrl = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const r = await planTrip(eo, stops, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const legs: Record<string, Leg | null> = {};
        r.ordered.forEach((s, i) => {
          legs[s.id] = r.legs[i] ?? null;
        });
        setPlan({
          key,
          orderIds: r.ordered.map((s) => s.id),
          path: r.path,
          km: r.km,
          sec: r.sec,
          legs,
        });
      } catch {
        // cancelled because something changed
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [mode, origin, stops]);

  const eo = mode === "origin" ? origin : null;
  const ready = mode !== "off" && stops.length > 0 && (mode === "free" || origin !== null);
  const fresh = plan !== null && plan.key === planKey(mode, origin, stops);
  const planning = ready && !fresh;

  const orderedStops = useMemo(() => {
    if (!plan) return stops;
    const byId = new Map(stops.map((s) => [s.id, s]));
    const seen = new Set<string>();
    const out: Stop[] = [];
    for (const id of plan.orderIds) {
      const s = byId.get(id);
      if (s) {
        out.push(s);
        seen.add(id);
      }
    }
    for (const s of stops) if (!seen.has(s.id)) out.push(s);
    return out;
  }, [plan, stops]);

  const points: MapPoint[] = useMemo(() => {
    const pts: MapPoint[] = [];
    const o = mode === "origin" ? origin : null;
    if (o) {
      pts.push({
        id: "origin",
        label: "You are here",
        lat: o.lat,
        lng: o.lng,
        color: PIN.origin,
        text: "★",
        href: googlePinUrl(o.lat, o.lng),
        note: `±${Math.round(o.acc)} m accuracy · ${new Date(o.at).toLocaleTimeString()}`,
      });
    }
    orderedStops.forEach((s, i) => {
      const isLast = i === orderedStops.length - 1 && (orderedStops.length > 1 || !!o);
      const isFirst = i === 0 && !o && orderedStops.length > 1;
      pts.push({
        id: s.id,
        label: labels[s.id] ?? "",
        lat: s.lat,
        lng: s.lng,
        color: isLast ? PIN.last : isFirst ? PIN.first : PIN.middle,
        text: String(i + 1),
        href: googlePinUrl(s.lat, s.lng, mapUrlOf(info.get(s.itemKey ?? ""))),
        details: true,
      });
    });
    return pts;
  }, [orderedStops, labels, mode, origin, info]);

  const selectedIndex = selectedId ? orderedStops.findIndex((s) => s.id === selectedId) : -1;
  const selected = selectedIndex >= 0 ? orderedStops[selectedIndex] : null;
  const closeDetails = useCallback(() => setSelectedId(null), []);

  /* ---------- saving ---------- */

  const payload = useMemo(
    () => ({
      mode,
      origin: mode === "origin" ? origin : null,
      // a map saved while viewing is mine: it keeps coordinates and labels, not links to the owner's places
      stops: orderedStops.map((s) =>
        cleanStop({ ...s, label: labels[s.id] ?? "", ...(readOnly ? { itemKey: undefined } : {}) })
      ),
    }),
    [mode, origin, orderedStops, labels, readOnly]
  );

  async function saveMap(asCopy = false) {
    setError("");
    if (stops.length === 0) return setError("Add at least one stop before saving.");
    const base = mapName.trim() || `Map ${new Date().toLocaleDateString()}`;
    const name = asCopy ? `${base} (copy)` : base;
    setSaveState("saving");

    if (mapId && !asCopy) {
      const { data, error } = await supabase
        .from("saved_maps")
        .update({ name, ...payload })
        .eq("id", mapId)
        .select("id");
      if (error) {
        setSaveState("error");
        return setError(error.message);
      }
      if (data && data.length > 0) {
        setMapName(name);
        lastSaved.current = JSON.stringify({ n: name, p: payload });
        setSaveState("saved");
        loadMaps();
        return;
      }
      // the saved copy was deleted elsewhere: fall through and create it again
    }

    const { data, error } = await supabase
      .from("saved_maps")
      .insert({ name, ...payload })
      .select("id")
      .single();
    if (error || !data) {
      setSaveState("error");
      return setError(error?.message ?? "Could not save.");
    }
    setMapId(data.id);
    setMapName(name);
    lastSaved.current = JSON.stringify({ n: name, p: payload });
    setSaveState("saved");
    loadMaps();
  }

  // Once a map is saved, every change is saved automatically
  useEffect(() => {
    if (!hydrated || !mapId || stops.length === 0) return;
    const sig = JSON.stringify({ n: mapName.trim(), p: payload });
    if (sig === lastSaved.current) return;

    const timer = setTimeout(async () => {
      setSaveState("saving");
      const { data, error } = await supabase
        .from("saved_maps")
        .update({ name: mapName.trim() || "Untitled map", ...payload })
        .eq("id", mapId)
        .select("id");
      if (error) return setSaveState("error");
      if (!data || data.length === 0) {
        setMapId(null);
        return setSaveState("idle");
      }
      lastSaved.current = sig;
      setSaveState("saved");
      loadMaps();
    }, 1500);

    return () => clearTimeout(timer);
  }, [hydrated, mapId, mapName, payload, stops.length, supabase, loadMaps]);

  async function confirmReplace() {
    const unsaved = stops.length > 0 && !mapId;
    return (
      !unsaved ||
      (await dialogs.confirm({
        title: "Replace your unsaved map?",
        message: "Your current map isn't saved. To keep it, tap Cancel, then Save map.",
        confirmLabel: "Replace",
        danger: true,
      }))
    );
  }

  async function startNew() {
    if (!(await confirmReplace())) return;
    setStops([]);
    setLabels({});
    setMode("off");
    setOrigin(null);
    setPlan(null);
    setMapId(null);
    setMapName("");
    setGeoError("");
    setSaveState("idle");
    setRestored(false);
    lastSaved.current = null;
  }

  async function openMap(m: SavedMap) {
    if (m.id !== mapId && !(await confirmReplace())) return;
    const o = cleanOrigin(m.origin);
    const md: Mode = m.mode === "origin" && !o ? "off" : m.mode;
    const cleaned = (m.stops ?? []).map(cleanStop);

    lastSaved.current = JSON.stringify({
      n: m.name.trim(),
      p: { mode: md, origin: md === "origin" ? o : null, stops: cleaned },
    });
    setStops(cleaned.map(({ id, lat, lng, itemKey }) => ({ id, lat, lng, itemKey })));
    setLabels(Object.fromEntries(cleaned.map((s) => [s.id, s.label])));
    setMode(md);
    setOrigin(o);
    setPlan(null);
    if (readOnly) {
      // someone else's map opens as my own unsaved draft: saving creates a map in my account
      lastSaved.current = null;
      setMapId(null);
      setMapName(m.name);
      setGeoError("");
      setError("");
      setSaveState("idle");
      setRestored(false);
      setTimeout(() => tripRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      return;
    }
    setMapId(m.id);
    setMapName(m.name);
    setGeoError("");
    setError("");
    setSaveState("saved");
    setRestored(false);
    setTimeout(() => tripRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  }

  async function renameSaved(m: SavedMap) {
    const v = await dialogs.prompt({
      title: "Rename map",
      label: "Map name",
      defaultValue: m.name,
      validate: (x) => (x.trim() ? null : "Enter a name."),
    });
    if (v === null || !v.trim()) return;
    if (m.id === mapId) return setMapName(v.trim()); // auto-save writes it
    const { error } = await supabase.from("saved_maps").update({ name: v.trim() }).eq("id", m.id);
    if (error) return setMapsError(error.message);
    loadMaps();
  }

  async function deleteSaved(m: SavedMap) {
    const ok = await dialogs.confirm({
      title: `Delete "${m.name}"?`,
      message: "The saved map is deleted. Your places are not affected.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("saved_maps").delete().eq("id", m.id);
    if (error) return setMapsError(error.message);
    if (m.id === mapId) {
      setMapId(null);
      setSaveState("idle");
    }
    toast.success("Map deleted.");
    loadMaps();
  }

  /* ---------- derived display values ---------- */

  const showSummary = fresh && plan && (eo ? stops.length >= 1 : stops.length >= 2);
  const gmaps = fresh ? googleDirectionsUrl(orderedStops, mode === "origin") : null;
  const gmapsLimit = mode === "origin" ? 10 : 11;
  const shareText =
    `${mapName.trim() || "Trip"}${mode === "origin" ? " (from my location)" : ""} (${orderedStops.length} stops)\n` +
    orderedStops.map((s, i) => `${i + 1}. ${labels[s.id] ?? ""}`).join("\n") +
    (gmaps ? `\n${gmaps}` : "");

  const saveLine =
    saveState === "saving"
      ? "Saving..."
      : saveState === "error"
      ? "Couldn't save. Check your connection, then tap Save again."
      : mapId
      ? "Saved. Changes save automatically."
      : "Not saved yet. Kept on this device until you save it.";


  const stopColor = (i: number, last: boolean) =>
    mode === "off" ? PIN.off : last ? PIN.last : i === 0 && !eo && orderedStops.length > 1 ? PIN.first : PIN.middle;

  return (
    <main className={pageClass}>
      <PageHeader
        title="Maps"
        actions={
          <Button variant="primary" icon="plus" onClick={startNew}>
            New
          </Button>
        }
      />

      <ErrorText>{error}</ErrorText>
      {restored && stops.length > 0 && <Banner tone="info" icon="history">Restored your map from where you left off.</Banner>}

      {/* ===== Saved maps ===== */}
      <section className="space-y-2" aria-labelledby="saved-h">
        <SectionLabel id="saved-h">Saved maps · {maps.length}</SectionLabel>
        <ErrorText>{mapsError}</ErrorText>
        {maps.length === 0 && !mapsError ? (
          <p className="rounded-2xl border border-line bg-surface px-4 py-4 text-sm text-muted">No saved maps yet. Build one below.</p>
        ) : (
          <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
            {maps.map((m) => (
              <li key={m.id}>
                <ListRow
                  as="div"
                  icon="map"
                  iconTone={m.id === mapId ? "primary" : "neutral"}
                  title={
                    <>
                      {m.name}
                      {m.id === mapId && <span className="ml-1.5 text-[13px] font-semibold text-primary">· open</span>}
                    </>
                  }
                  sub={
                    <>
                      {m.stops?.length ?? 0} stops · {new Date(m.updated_at).toLocaleDateString()}
                      <LinkMarker states={snrStates} id={m.id} />
                    </>
                  }
                  onClick={() => openMap(m)}
                  trailing={
                    !readOnly && (
                      <OverflowMenu
                        label={`More actions for ${m.name}`}
                        title={m.name}
                        items={[
                          { label: "Rename", icon: "edit", onClick: () => renameSaved(m) },
                          { label: "Delete map", icon: "trash", danger: true, onClick: () => deleteSaved(m) },
                        ]}
                      />
                    )
                  }
                />
                {!readOnly && (snrStates.links.get(m.id)?.length || m.id === mapId) ? (
                  <SnrItemBar kind="saved_map" id={m.id} title={m.name} states={snrStates} className="px-4 pb-3" onItemChanged={loadMaps} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ===== Trip ===== */}
      <section ref={tripRef} className="scroll-mt-24 space-y-3" aria-labelledby="trip-h">
        <SectionLabel
          id="trip-h"
          action={
            stops.length > 0 && (
              <Button size="sm" variant="ghost" onClick={startNew}>
                Clear
              </Button>
            )
          }
        >
          Your trip · {stops.length}
        </SectionLabel>

        {stops.length > 0 && mode !== "off" && (
          <div className="-mx-4 sm:mx-0">
            <div className="overflow-hidden border-y border-line sm:rounded-2xl sm:border">
              <RouteMap points={points} path={fresh && plan ? plan.path : null} onDetails={setSelectedId} />
            </div>
          </div>
        )}

        {/* the trip sheet under the map (it doesn't cover the map's OpenStreetMap credit): summary, actions, stops */}
        <div className={cx(cardClass, "relative space-y-4 p-4")}>
          {stops.length === 0 ? (
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-divider text-ink-2">
                <Icon name="route" size={20} />
              </span>
              <p className="text-sm text-muted">Tick places below or add a stop by link. The best order is worked out for you.</p>
            </div>
          ) : (
            <>
              {/* route summary and actions */}
              {mode === "off" ? (
                <div className="space-y-2">
                  <Button variant="primary" size="lg" icon="locate" className="w-full" onClick={locate} loading={locating} loadingText="Getting your location...">
                    Create map from my location
                  </Button>
                  {geoError && (
                    <div className="space-y-2">
                      <ErrorText>{geoError}</ErrorText>
                      <Button
                        size="sm"
                        onClick={() => {
                          setGeoError("");
                          setMode("free");
                        }}
                      >
                        Continue without my location
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      {planning ? (
                        <p className="text-[15px] font-semibold text-muted">Finding the best route...</p>
                      ) : showSummary && plan ? (
                        <p className="text-[17px] font-semibold text-ink">
                          {plan.sec !== null ? `${formatKm(plan.km)} · ${formatDuration(plan.sec)}` : `≈ ${formatKm(plan.km)} straight line`}
                        </p>
                      ) : null}
                      <p className="text-[13px] text-muted">
                        {mode === "origin" && origin
                          ? `From your location · ±${Math.round(origin.acc)} m · ${new Date(origin.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                          : "Best starting stop chosen"}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" icon={mode === "origin" ? "refresh" : "locate"} onClick={locate} disabled={locating}>
                      {locating ? "Locating..." : mode === "origin" ? "Refresh" : "From my location"}
                    </Button>
                  </div>
                  {geoError && <ErrorText>{geoError}</ErrorText>}
                  {showSummary && plan && !plan.path && (
                    <Banner tone="attn">Road routes didn&apos;t load, so straight lines are shown. Try again in a moment.</Banner>
                  )}
                  <div className="flex gap-2">
                    {gmaps && (
                      <a href={gmaps} target="_blank" rel="noopener noreferrer" className={cx(buttonClass("primary"), "flex-1")}>
                        <Icon name="external" size={18} />
                        Open in Google Maps
                      </a>
                    )}
                    {gmaps && (
                      <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer" className={btn}>
                        <Icon name="message" size={18} />
                        Share
                      </a>
                    )}
                  </div>
                  {orderedStops.length > gmapsLimit && (
                    <p className="text-[13px] text-attn">
                      Google Maps takes {gmapsLimit} stops{mode === "origin" ? " from your location" : ""}; the rest are only on this map.
                    </p>
                  )}
                </div>
              )}

              {/* stops in visiting order */}
              <ol className="-mx-4 divide-y divide-divider border-y border-divider">
                {orderedStops.map((s, i) => {
                  const leg = fresh && plan ? plan.legs[s.id] : null;
                  const last = i === orderedStops.length - 1 && (orderedStops.length > 1 || !!eo);
                  const lt = legText(leg);
                  return (
                    <li key={s.id} className="flex items-center gap-1 px-2 py-1">
                      <button
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        aria-label={`Details for stop ${i + 1}`}
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center"
                      >
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-semibold text-white"
                          style={{ background: stopColor(i, last) }}
                        >
                          {mode === "off" ? "•" : i + 1}
                        </span>
                      </button>
                      <div className="min-w-0 flex-1">
                        <input
                          className="min-h-9 w-full rounded-md bg-transparent text-[15px] font-semibold text-ink outline-none focus:bg-ground"
                          value={labels[s.id] ?? ""}
                          onChange={(e) => rename(s.id, e.target.value)}
                          aria-label={`Label for stop ${i + 1}`}
                        />
                        <p className="truncate text-[13px] text-muted">
                          {lt ? `${lt} ${i === 0 && eo ? "from you" : "from previous"}` : `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`}
                        </p>
                      </div>
                      <IconButton icon="info" label={`Details for stop ${i + 1}`} onClick={() => setSelectedId(s.id)} />
                      <IconButton icon="x" label="Remove stop" onClick={() => removeStop(s.id)} className="text-muted hover:text-danger" />
                    </li>
                  );
                })}
              </ol>

              {/* save */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    className={cx(input, "min-w-0 flex-1")}
                    placeholder="Map name, e.g. Zgharta run"
                    aria-label="Map name"
                    value={mapName}
                    onChange={(e) => setMapName(e.target.value)}
                  />
                  <Button variant={mapId ? "secondary" : "primary"} size="lg" onClick={() => saveMap(false)} disabled={saveState === "saving"}>
                    {mapId ? "Save" : readOnly ? "Save to mine" : "Save"}
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <p className={cx("min-w-0 flex-1 text-[13px]", saveState === "error" ? "text-danger" : "text-muted")}>{saveLine}</p>
                  {mapId && (
                    <Button size="sm" variant="ghost" icon="copy" onClick={() => saveMap(true)}>
                      Save a copy
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* add a stop by link or coordinates */}
          <form onSubmit={addCustom} className="space-y-2 border-t border-divider pt-4">
            <p className="text-sm font-semibold text-ink-2">Add a stop</p>
            <input
              className={input}
              placeholder="Google Maps link or coordinates"
              aria-label="Google Maps link or coordinates"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              inputMode="url"
            />
            {customInput.trim() && (
              <input
                className={input}
                placeholder="Label for this stop (optional)"
                aria-label="Label for this stop (optional)"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
              />
            )}
            <Button type="submit" icon="plus" className="w-full" disabled={adding || !customInput.trim()}>
              {adding ? "Reading..." : "Add stop"}
            </Button>
          </form>
        </div>
      </section>

      {/* ===== Pick locations ===== */}
      <section className="space-y-3" aria-labelledby="pick-h">
        <SectionLabel id="pick-h">Pick places · {items.length}</SectionLabel>
        {viewing && (
          <Banner tone="info" icon="eye">
            A trip from {viewing.ownerName}&apos;s places stays on this device. Saving puts it in <strong>your</strong> account.
          </Banner>
        )}

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <Chip on={cityFilter === "all"} onClick={() => setCityFilter("all")}>
            All · {items.length}
          </Chip>
          {cities.list.map((c) => (
            <Chip key={c.key} on={cityFilter === c.key} onClick={() => setCityFilter(c.key)}>
              {c.label} · {c.count}
            </Chip>
          ))}
          {cities.none > 0 && (
            <Chip on={cityFilter === NONE} onClick={() => setCityFilter(NONE)}>
              No city · {cities.none}
            </Chip>
          )}
        </div>

        <SearchField label="Search saved locations" placeholder="Search name, description, address or city" value={search} onChange={setSearch} />

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon="check" onClick={selectAllShown} disabled={shown.length === 0}>
            Select all shown · {shown.length}
          </Button>
          {cities.none > 0 && !detecting && !readOnly && (
            <Button size="sm" variant="ghost" icon="pin" onClick={detectCities}>
              Detect missing cities · {cities.none}
            </Button>
          )}
          {detecting && (
            <Button size="sm" onClick={() => (cancelDetect.current = true)}>
              Stop
            </Button>
          )}
        </div>
        {detectMsg && <p className="text-[13px] text-muted">{detectMsg}</p>}
        {hidden > 0 && (
          <p className="text-[13px] text-muted">
            {hidden} place{hidden > 1 ? "s" : ""} without coordinates can&apos;t be mapped.
          </p>
        )}

        {loadingItems && items.length === 0 && <ListSkeleton rows={3} />}

        {shown.length > 0 && (
          <ul role="list" className="max-h-[60dvh] divide-y divide-divider overflow-y-auto rounded-2xl border border-line bg-surface">
            {shown.map((i) => (
              <li key={i.key} className="flex items-center gap-1 py-1 pr-2 pl-2">
                <Checkbox
                  className="min-w-0 flex-1 px-2 py-1.5"
                  checked={selectedKeys.has(i.key)}
                  onChange={() => toggleItem(i)}
                  label={<span className="font-semibold">{i.name}</span>}
                  sub={[i.description || i.address, i.source, i.city?.trim() || "no city"].filter(Boolean).join(" · ")}
                />
                {!readOnly && <IconButton icon="edit" label={`Edit city for ${i.name}`} onClick={() => editCity(i)} className="text-muted" />}
              </li>
            ))}
          </ul>
        )}
        {!loadingItems && shown.length === 0 && (
          <EmptyState icon="pin" title={items.length === 0 ? "No saved places with coordinates yet" : "Nothing matches this filter"} />
        )}
      </section>

      {selected && (
        <StopInfoSheet
          stop={{ ...selected, label: labels[selected.id] ?? "" }}
          number={selectedIndex + 1}
          info={selected.itemKey ? info.get(selected.itemKey) : undefined}
          status={infoStatus}
          onClose={closeDetails}
        />
      )}
    </main>
  );
}
