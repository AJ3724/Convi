"use client";

import { useRef, useState } from "react";
import { AREAS, DISTRICTS } from "@/lib/areas";
import {
  districtsWithCadaster,
  findCadaster,
  searchAreas,
  type AreaMatch,
} from "@/lib/areaSearch";
import { coordsFromInput } from "@/lib/mapLinks";
import type { FolderRef, PlaceFormValues } from "@/lib/places";

const field =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";
const selectField =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-zinc-900 px-3 py-2 text-base";
const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-4 text-sm";

type Props = {
  initial?: Partial<PlaceFormValues>;
  submitLabel: string;
  onSubmit: (v: PlaceFormValues) => Promise<string | null>; // returns an error message, or null
  onCancel?: () => void;
  folders?: FolderRef[]; // shows a Folder select so the place can be moved
};

export default function PlaceForm({ initial, submitLabel, onSubmit, onCancel, folders }: Props) {
  const init = initial ?? {};
  const initDistrict = init.district && AREAS[init.district] ? init.district : "";
  const initCadaster = init.cadaster ?? "";

  const [link, setLink] = useState(init.link ?? "");
  const [district, setDistrict] = useState(initDistrict);
  const [cadaster, setCadaster] = useState(initCadaster);
  const [customOk, setCustomOk] = useState(
    Boolean(initCadaster) && !(initDistrict && findCadaster(initDistrict, initCadaster))
  );
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(init.name ?? "");
  const [destination, setDestination] = useState(init.destination ?? "");
  const [comment, setComment] = useState(init.comment ?? "");
  const [phone, setPhone] = useState(init.phone ?? "");
  const [lat, setLat] = useState(init.lat ?? "");
  const [lng, setLng] = useState(init.lng ?? "");
  const [folderId, setFolderId] = useState(init.folderId ?? "");
  const [manual, setManual] = useState(false);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastRead = useRef((init.link ?? "").trim());

  const typed = cadaster.trim();
  const exact = district && typed ? findCadaster(district, typed) : null;
  const showList = open && typed.length > 0 && exact !== typed;
  const suggestions = showList ? searchAreas(typed, district) : [];

  function pick(m: AreaMatch) {
    setCadaster(m.cadaster);
    setDistrict(m.district);
    setCustomOk(false);
    setOpen(false);
    setError("");
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  async function readLink(): Promise<{ lat: string; lng: string }> {
    const text = link.trim();
    if (manual || text === lastRead.current) return { lat, lng };
    lastRead.current = text;
    if (!text) {
      setHint("");
      return { lat, lng };
    }
    setHint("Reading link...");
    const { coords, name: found } = await coordsFromInput(text);
    if (found && !name.trim()) setName(found);
    if (coords) {
      const r = { lat: String(coords.lat), lng: String(coords.lng) };
      setLat(r.lat);
      setLng(r.lng);
      setHint("Coordinates found ✓");
      return r;
    }
    setLat("");
    setLng("");
    setHint("Couldn't read coordinates from this link. Tap “Enter manually” to type them.");
    return { lat: "", lng: "" };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    let d = district;
    let c = typed;
    if (!c) return setError("Type the cadaster name.");

    if (!d) {
      const ds = districtsWithCadaster(c);
      if (ds.length === 1) d = ds[0];
      else if (ds.length > 1) {
        return setError(`"${c}" exists in more than one district. Choose the district.`);
      } else return setError("Choose a district.");
    }

    const canonical = findCadaster(d, c);
    if (canonical) c = canonical;
    else if (!customOk) {
      return setError(
        `"${c}" isn't in the list for ${d}. Pick one of the suggestions, or choose "Use as a new cadaster".`
      );
    }

    setBusy(true);
    const { lat: la, lng: ln } = await readLink();
    const err = await onSubmit({
      link,
      district: d,
      cadaster: c,
      name,
      destination,
      comment,
      phone,
      lat: la,
      lng: ln,
      ...(folders ? { folderId } : {}),
    });
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block space-y-1">
        <span className="text-sm font-medium">Map link</span>
        <input
          className={field}
          placeholder="Google Maps link (or coordinates)"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onBlur={readLink}
          inputMode="url"
        />
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium">District</span>
        <select
          className={selectField}
          value={district}
          onChange={(e) => {
            setDistrict(e.target.value);
            setCustomOk(false);
          }}
        >
          <option value="">Choose a district...</option>
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Cadaster</span>
          <input
            className={field}
            required
            autoComplete="off"
            placeholder="Start typing, e.g. Akroum"
            value={cadaster}
            onChange={(e) => {
              setCadaster(e.target.value);
              setCustomOk(false);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
          />
        </label>

        {showList && (
          <ul
            className="max-h-64 overflow-y-auto rounded-lg border border-gray-300 bg-white dark:border-gray-700 dark:bg-zinc-900"
            onMouseDown={(e) => e.preventDefault()}
          >
            {suggestions.map((s) => (
              <li key={`${s.district}|${s.cadaster}`}>
                <button
                  type="button"
                  onClick={() => pick(s)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  <span>{s.cadaster}</span>
                  {!district && <span className="text-xs text-gray-500">{s.district}</span>}
                </button>
              </li>
            ))}
            {suggestions.length === 0 && (
              <li className="px-3 py-2 text-sm text-gray-500">No similar cadaster in the list.</li>
            )}
            {district && !exact && (
              <li className="border-t border-gray-300 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => {
                    setCustomOk(true);
                    setOpen(false);
                  }}
                  className="flex min-h-11 w-full items-center px-3 text-left text-sm text-indigo-600 hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  ➕ Use “{typed}” as a new cadaster in {district}
                </button>
              </li>
            )}
          </ul>
        )}

        {!showList && typed && (
          <p className={`text-xs ${exact || customOk ? "text-gray-500" : "text-amber-600"}`}>
            {exact
              ? "✓ From the list"
              : customOk
              ? "Will be added as a new cadaster"
              : district
              ? `Not in the list for ${district}. Pick a suggestion.`
              : "Pick a suggestion so the district fills in."}
          </p>
        )}
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-medium">Location name</span>
        <input
          className={field}
          required
          placeholder="e.g. Mom's house"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium">Destination name</span>
        <input
          className={field}
          placeholder="Optional"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium">Comment</span>
        <textarea
          className={`${field} resize-none`}
          rows={2}
          placeholder="Optional"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium">Phone</span>
        <input
          className={field}
          type="tel"
          inputMode="tel"
          placeholder="03 123 456 or +96171123456"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>

      <div className="space-y-1">
        <span className="text-sm font-medium">Latitude and longitude</span>
        <div className="grid grid-cols-2 gap-2">
          <input
            className={`${field} ${manual ? "" : "opacity-70"}`}
            readOnly={!manual}
            inputMode="decimal"
            placeholder="Latitude (automatic)"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
          <input
            className={`${field} ${manual ? "" : "opacity-70"}`}
            readOnly={!manual}
            inputMode="decimal"
            placeholder="Longitude (automatic)"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="min-h-9 text-sm text-indigo-600 underline"
          onClick={() => {
            if (manual) lastRead.current = ""; // re-read the link on the next save
            setManual(!manual);
          }}
        >
          {manual ? "Use the link instead" : "Enter manually"}
        </button>
      </div>

      {folders && (
        <label className="block space-y-1">
          <span className="text-sm font-medium">Folder</span>
          <select
            className={selectField}
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            <option value="">No folder (single location)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                📁 {f.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && <p className="text-sm text-red-500">{error}</p>}

      <div className="flex gap-2">
        <button
          disabled={busy}
          className="min-h-12 flex-1 rounded-lg bg-indigo-600 font-medium text-white disabled:opacity-50"
        >
          {busy ? "Saving..." : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className={btn} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}