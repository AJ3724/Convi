"use client";

import { useRef, useState } from "react";
import { AREAS, DISTRICTS } from "@/lib/supabase/areas";
import { coordsFromInput } from "@/lib/mapLinks";
import type { PlaceFormValues } from "@/lib/places";

const OTHER = "__other__";

const field =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-base";
const selectField =
  "w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-zinc-900 px-3 py-2 text-base disabled:opacity-50";
const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-400 px-4 text-sm";

type Props = {
  initial?: Partial<PlaceFormValues>;
  submitLabel: string;
  onSubmit: (v: PlaceFormValues) => Promise<string | null>; // returns an error message, or null
  onCancel?: () => void;
};

export default function PlaceForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const init = initial ?? {};
  const initDistrict = init.district && AREAS[init.district] ? init.district : "";
  const initInList = Boolean(
    initDistrict && init.cadaster && AREAS[initDistrict].includes(init.cadaster)
  );

  const [link, setLink] = useState(init.link ?? "");
  const [district, setDistrict] = useState(initDistrict);
  const [cadSel, setCadSel] = useState(
    initDistrict && init.cadaster ? (initInList ? init.cadaster : OTHER) : ""
  );
  const [cadOther, setCadOther] = useState(
    initDistrict && init.cadaster && !initInList ? init.cadaster : ""
  );
  const [name, setName] = useState(init.name ?? "");
  const [comment, setComment] = useState(init.comment ?? "");
  const [phone, setPhone] = useState(init.phone ?? "");
  const [lat, setLat] = useState(init.lat ?? "");
  const [lng, setLng] = useState(init.lng ?? "");
  const [manual, setManual] = useState(false);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lastRead = useRef((init.link ?? "").trim());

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
    setBusy(true);
    const { lat: la, lng: ln } = await readLink();
    const cadaster = cadSel === OTHER ? cadOther.trim() : cadSel;
    const err = await onSubmit({ link, district, cadaster, name, comment, phone, lat: la, lng: ln });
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
          required
          value={district}
          onChange={(e) => {
            setDistrict(e.target.value);
            setCadSel("");
            setCadOther("");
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

      <label className="block space-y-1">
        <span className="text-sm font-medium">Cadaster</span>
        <select
          className={selectField}
          required
          disabled={!district}
          value={cadSel}
          onChange={(e) => setCadSel(e.target.value)}
        >
          <option value="">{district ? "Choose a cadaster..." : "Choose a district first"}</option>
          {(AREAS[district] ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          {district && <option value={OTHER}>Other (type it)</option>}
        </select>
      </label>
      {cadSel === OTHER && (
        <input
          className={field}
          required
          placeholder="Type the cadaster name"
          value={cadOther}
          onChange={(e) => setCadOther(e.target.value)}
        />
      )}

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