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
import { SearchField } from "@/components/ui/Field";
import { Banner, EmptyState, ErrorText, ListSkeleton } from "@/components/ui/Display";
import { Icon, IconBadge } from "@/components/ui/Icon";
import { OverflowMenu } from "@/components/ui/Controls";
import { useDialogs } from "@/components/ui/Dialogs";
import { useToast } from "@/components/ui/Toast";
import { buttonClass, cardClass, cx, inputClass, pageClass } from "@/components/ui/styles";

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

const btn = buttonClass("secondary", "sm");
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
      <PageHeader
        title="Hot locations"
        sub={items.length ? `${items.length} saved spot${items.length === 1 ? "" : "s"}` : undefined}
        actions={
          !readOnly &&
          !pos && (
            <Button variant="primary" icon="locate" onClick={locate} loading={locating} loadingText="Locating...">
              Save here
            </Button>
          )
        }
      />
      {readOnly && items.length > 0 && <CopyButton kind="hot_locations" />}

      {/* Capture (not while viewing someone else's) */}
      {!readOnly && !pos && <ErrorText>{geoError}</ErrorText>}
      {!readOnly && pos && (
        <form onSubmit={save} className={cx(cardClass, "space-y-4 p-4")} noValidate>
          <div className="flex items-start gap-3">
            <IconBadge name="locate" size={40} />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-ink">Location found</p>
              <p className="font-mono text-[13px] text-muted">
                {pos.lat.toFixed(6)}, {pos.lng.toFixed(6)} · ±{Math.round(pos.acc)} m
              </p>
            </div>
          </div>
          {pos.acc > 100 && <Banner tone="attn">Low accuracy. Refresh, ideally outdoors, before saving.</Banner>}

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

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={cancelCapture}>
              Cancel
            </Button>
            <Button size="sm" icon="refresh" onClick={locate} disabled={locating}>
              {locating ? "Locating..." : "Refresh"}
            </Button>
            <Button type="submit" variant="primary" className="ml-auto min-w-28" loading={saving} loadingText="Saving...">
              Save
            </Button>
          </div>
          <ErrorText>{geoError}</ErrorText>
        </form>
      )}

      <ErrorText>{lq.error || error}</ErrorText>

      {lq.loading && <ListSkeleton rows={3} />}

      {items.length > 0 && (
        <div className="flex items-center gap-2">
          <SearchField className="min-w-0 flex-1" label="Search hot locations" placeholder="Search name or description" value={search} onChange={setSearch} />
          {!readOnly && (
            <SendManyButton states={snrStates} choices={items.map((l) => ({ kind: "hot_location" as const, id: l.id, title: l.name }))} />
          )}
        </div>
      )}

      {shown.length > 0 && (
        <ul role="list" className="divide-y divide-divider overflow-hidden rounded-2xl border border-line bg-surface">
          {shown.map((l) => {
            const open = openId === l.id;
            const editing = editId === l.id;
            return (
              <li key={l.id} id={`loc-${l.id}`} className={cx("scroll-mt-24 transition-colors duration-700", highlight === l.id && "bg-primary-tint")}>
                <button
                  type="button"
                  onClick={() => toggleOpen(l.id)}
                  aria-expanded={open}
                  className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-ground"
                >
                  <IconBadge name="flame" tone="neutral" size={40} />
                  <span className="block min-w-0 flex-1">
                    <span className="block break-words text-[15px] font-semibold text-ink">{l.name}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {l.description || new Date(l.created_at).toLocaleDateString()}
                    </span>
                    <LinkMarker states={snrStates} id={l.id} />
                  </span>
                  <Icon name="chevronDown" size={18} className={cx("text-faint transition-transform", open && "rotate-180")} />
                </button>

                {open && (
                  <div className="space-y-4 px-4 pt-1 pb-4">
                    {editing ? (
                      <div className="space-y-3">
                        <input className={input} placeholder="Name" aria-label="Name" value={eName} onChange={(e) => setEName(e.target.value)} />
                        <textarea
                          className={`${input} resize-none`}
                          rows={2}
                          placeholder="Description"
                          aria-label="Description"
                          value={eDesc}
                          onChange={(e) => setEDesc(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Button className="flex-1" onClick={() => setEditId(null)}>
                            Cancel
                          </Button>
                          <Button variant="primary" className="flex-1" onClick={() => saveEdit(l)}>
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-xl bg-ground px-3.5 py-3 text-sm text-ink-2">
                          <p className="font-mono text-[13px]">{coordText(l)}</p>
                          <p className="text-[13px] text-muted">
                            {new Date(l.created_at).toLocaleString()}
                            {l.accuracy_m !== null && ` · ±${Math.round(l.accuracy_m)} m`}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                          <a href={mapUrl(l)} target="_blank" rel="noopener noreferrer" className={btn}>
                            <Icon name="map" size={18} />
                            Open map
                          </a>
                          <button className={btn} onClick={() => copyCoords(l)}>
                            <Icon name={copied === l.id ? "check" : "copy"} size={18} />
                            {copied === l.id ? "Copied" : "Copy coords"}
                          </button>
                          <a href={whatsappShare(l)} target="_blank" rel="noopener noreferrer" className={cx(btn, "col-span-2")}>
                            <Icon name="message" size={18} />
                            Send via WhatsApp
                          </a>
                        </div>
                        {!readOnly && (
                          <div className="flex items-center gap-2">
                            <Button size="sm" icon="edit" onClick={() => startEdit(l)}>
                              Edit
                            </Button>
                            <div className="ml-auto">
                              <OverflowMenu
                                label={`More actions for ${l.name}`}
                                title={l.name}
                                items={[{ label: "Delete location", icon: "trash", danger: true, onClick: () => remove(l) }]}
                              />
                            </div>
                          </div>
                        )}
                        {!readOnly && <SnrItemBar kind="hot_location" id={l.id} title={l.name} states={snrStates} onItemChanged={load} />}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!lq.loading && shown.length === 0 && !lq.error && !pos && (
        <EmptyState
          icon="flame"
          title={items.length === 0 ? "No saved spots yet" : "Nothing matches your search"}
          action={
            items.length === 0 &&
            !readOnly && (
              <Button variant="primary" icon="locate" onClick={locate} loading={locating}>
                Save my current location
              </Button>
            )
          }
        />
      )}
    </main>
  );
}
