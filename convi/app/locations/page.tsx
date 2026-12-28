"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOwnerId } from "@/lib/me";
import { copyText } from "@/lib/places";
import { useCachedQuery } from "@/lib/useCachedQuery";
import PageHeader from "@/components/PageHeader";
import CopyButton from "@/components/sharing/CopyButton";
import { useReadOnly } from "@/lib/viewing";
import SnrItemBar, { LinkMarker, SendManyButton } from "@/components/snr/SnrItemBar";
import { useItemStates } from "@/lib/snr/client";
import { useHashTarget } from "@/lib/useHashTarget";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { buttonClass, cardClass, inputClass, pageClass } from "@/components/ui/styles";

type Loc = {
  id: string;
  name: string;
  description: string | null;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  created_at: string;
};
type Pos = { lat: number; lng: number; acc: number };

const btn = buttonClass("secondary");
const input = inputClass;

const coordText = (l: { latitude: number; longitude: number }) =>
  `${l.latitude.toFixed(6)}, ${l.longitude.toFixed(6)}`;
const mapUrl = (l: { latitude: number; longitude: number }) =>
  `https://www.google.com/maps?q=${l.latitude},${l.longitude}`;
const whatsappShare = (l: Loc) =>
  `https://wa.me/?text=${encodeURIComponent(`${l.name}\n${mapUrl(l)}`)}`;

export default function LocationsPage() {
  const supabase = useMemo(() => createClient(), []);
  const dialogs = useDialogs();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  // capture state
  const [pos, setPos] = useState<Pos | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // edit state
  const [eName, setEName] = useState("");
  const [eDesc, setEDesc] = useState("");

  const readOnly = useReadOnly();
  // only the shown owner's rows (mine, or the person I'm viewing)
  const owner = useOwnerId();
  const lq = useCachedQuery<Loc[]>(owner ? "hot_locations" : null, async () => {
    const { data, error } = await supabase
      .from("hot_locations")
      .select("id, name, description, latitude, longitude, accuracy_m, created_at")
      .eq("user_id", owner!)
      .order("created_at", { ascending: false });
    return error ? { data: null, error: error.message } : { data: (data ?? []) as Loc[], error: null };
  });
  const items = lq.data ?? [];
  const load = lq.reload;
  const snrStates = useItemStates("hot_location");
  const highlight = useHashTarget(!lq.loading, items.map((l) => l.id), (id) => setOpenId(id), "loc");

  function locate() {
    setGeoError("");
    setError("");
    if (!("geolocation" in navigator)) {
      return setGeoError("This browser can't read your location.");
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === 1
            ? "Location permission was denied. Allow it in your browser's site settings, then try again."
            : err.code === 2
            ? "Your location is unavailable. Turn on GPS / location services and try again."
            : "Timed out. Try again, ideally outdoors or near a window."
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }

  function cancelCapture() {
    setPos(null);
    setName("");
    setDescription("");
    setGeoError("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!pos) return;
    setError("");
    if (!name.trim()) return setError("Enter a name for this location.");
    setSaving(true);
    const { error } = await supabase.from("hot_locations").insert({
      name: name.trim(),
      description: description.trim() || null,
      latitude: pos.lat,
      longitude: pos.lng,
      accuracy_m: Math.round(pos.acc),
    });
    setSaving(false);
    if (error) return setError(error.message);
    cancelCapture();
    toast.success("Location saved.");
    load();
  }

  function toggleOpen(id: string) {
    setOpenId(openId === id ? null : id);
    setEditId(null);
    setError("");
  }

  function startEdit(l: Loc) {
    setEditId(l.id);
    setEName(l.name);
    setEDesc(l.description ?? "");
  }

  async function saveEdit(l: Loc) {
    if (!eName.trim()) return setError("Name can't be empty.");
    const { error } = await supabase
      .from("hot_locations")
      .update({ name: eName.trim(), description: eDesc.trim() || null })
      .eq("id", l.id);
    if (error) return setError(error.message);
    setEditId(null);
    load();
  }

  async function remove(l: Loc) {
    const ok = await dialogs.confirm({ title: `Delete "${l.name}"?`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const { error } = await supabase.from("hot_locations").delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    setOpenId(null);
    lq.mutate((list) => list.filter((x) => x.id !== l.id));
    toast.success("Location deleted.");
  }

  async function copyCoords(l: Loc) {
    await copyText(coordText(l));
    setCopied(l.id);
    setTimeout(() => setCopied(null), 1500);
  }

  const q = search.trim().toLowerCase();
  const shown = items.filter(
    (l) =>
      !q ||
      l.name.toLowerCase().includes(q) ||
      (l.description ?? "").toLowerCase().includes(q)
  );

  return (
    <main className={pageClass}>
      <PageHeader title="🔥 Hot locations" back="/dashboard" />
      {readOnly && items.length > 0 && <CopyButton kind="hot_locations" />}

      {/* Capture (not while viewing someone else's) */}
      {readOnly ? null : !pos ? (
        <div className="space-y-2">
          <button
            onClick={locate}
            disabled={locating}
            className="flex min-h-14 w-full items-center justify-center rounded-xl bg-indigo-600 text-lg font-medium text-white disabled:opacity-60"
          >
            {locating ? "Getting your location..." : "📍 Save my current location"}
          </button>
          <ErrorText>{geoError}</ErrorText>
        </div>
      ) : (
        <form
          onSubmit={save}
          className={`${cardClass} space-y-3 p-4`}
          noValidate
        >
          <div>
            <p className="text-sm font-medium">📍 Location found</p>
            <p className="font-mono text-sm text-muted">
              {pos.lat.toFixed(6)}, {pos.lng.toFixed(6)}
            </p>
            <p className="text-xs text-muted">Accuracy: about ±{Math.round(pos.acc)} m</p>
            {pos.acc > 100 && (
              <p className="mt-1 text-xs text-amber-600">
                Low accuracy. Tap “Refresh location”, ideally outdoors, before saving.
              </p>
            )}
          </div>

          <input
            className={input}
            required
            autoFocus
            aria-label="Name"
            placeholder="Name, e.g. Parking spot"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <textarea
            className={`${input} resize-none`}
            rows={2}
            placeholder="Description (optional)"
            aria-label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="lg" className="flex-1" loading={saving} loadingText="Saving...">
              Save
            </Button>
            <button type="button" className={btn} onClick={locate} disabled={locating}>
              {locating ? "..." : "Refresh location"}
            </button>
            <button type="button" className={btn} onClick={cancelCapture}>
              Cancel
            </button>
          </div>
          <ErrorText>{geoError}</ErrorText>
        </form>
      )}

      <ErrorText>{lq.error || error}</ErrorText>

      {lq.loading && <ListSkeleton rows={3} />}

      {items.length > 0 && (
        <div className="flex gap-2">
          <input
            type="search"
            aria-label="Search hot locations"
            className={`${input} min-w-0 flex-1`}
            placeholder="Search name or description"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {!readOnly && (
            <SendManyButton states={snrStates} choices={items.map((l) => ({ kind: "hot_location" as const, id: l.id, title: l.name }))} />
          )}
        </div>
      )}

      <ul className="space-y-3">
        {shown.map((l) => {
          const open = openId === l.id;
          const editing = editId === l.id;
          return (
            <li
              key={l.id}
              id={`loc-${l.id}`}
              className={`scroll-mt-4 overflow-hidden rounded-2xl border border-gray-300 dark:border-gray-700 ${
                highlight === l.id ? "ring-2 ring-indigo-500" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => toggleOpen(l.id)}
                aria-expanded={open}
                className="flex w-full items-start gap-3 p-4 text-left"
              >
                <span className="block min-w-0 flex-1 space-y-1">
                  <span className="block break-words font-semibold">📍 {l.name}</span>
                  {l.description && (
                    <span className="block break-words text-sm">{l.description}</span>
                  )}
                  <span className="block text-xs text-muted">
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                  <LinkMarker states={snrStates} id={l.id} />
                </span>
                <span
                  className={`shrink-0 text-muted transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                  aria-hidden
                >
                  ▾
                </span>
              </button>

              {open && (
                <div className="space-y-3 border-t border-gray-300 p-4 dark:border-gray-700">
                  {editing ? (
                    <div className="space-y-3">
                      <input
                        className={input}
                        placeholder="Name"
                        aria-label="Name"
                        value={eName}
                        onChange={(e) => setEName(e.target.value)}
                      />
                      <textarea
                        className={`${input} resize-none`}
                        rows={2}
                        placeholder="Description"
                        aria-label="Description"
                        value={eDesc}
                        onChange={(e) => setEDesc(e.target.value)}
                      />
                      <div className="flex gap-2">
                        <button
                          className="min-h-11 flex-1 rounded-lg bg-indigo-600 font-medium text-white"
                          onClick={() => saveEdit(l)}
                        >
                          Save
                        </button>
                        <button className={`${btn} flex-1`} onClick={() => setEditId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-sm text-muted">
                        <p className="font-mono">{coordText(l)}</p>
                        {l.accuracy_m !== null && (
                          <p className="text-xs">Accuracy ±{Math.round(l.accuracy_m)} m</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <a href={mapUrl(l)} target="_blank" rel="noopener noreferrer" className={btn}>
                          🗺 Open map
                        </a>
                        <button className={btn} onClick={() => copyCoords(l)}>
                          {copied === l.id ? "Copied ✓" : "📋 Copy coords"}
                        </button>
                        <a
                          href={whatsappShare(l)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={btn}
                        >
                          💬 Send via WhatsApp
                        </a>
                      </div>
                      {!readOnly && (
                        <div className="flex gap-2">
                          <button className={btn} onClick={() => startEdit(l)}>
                            ✏️ Edit
                          </button>
                          <Button variant="danger" className="ml-auto" onClick={() => remove(l)}>
                            Delete
                          </Button>
                        </div>
                      )}
                      {!readOnly && (
                        <SnrItemBar kind="hot_location" id={l.id} title={l.name} states={snrStates} onItemChanged={load} />
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!lq.loading && shown.length === 0 && !lq.error && (
        <EmptyState icon="📍" title={items.length === 0 ? "No saved locations yet" : "Nothing matches your search."}>
          {items.length === 0 && "Tap “Save my current location” while you're at a spot you want to remember."}
        </EmptyState>
      )}
    </main>
  );
}