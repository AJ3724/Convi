"use client";

import { useRef, useState } from "react";
import { useDialogs } from "@/components/ui/Dialogs";
import { buttonClass, cx, inputClass } from "@/components/ui/styles";
import { Icon } from "@/components/ui/Icon";
import { ErrorText } from "@/components/ui/Display";
import { AREAS, DISTRICTS } from "@/lib/areas";
import {
  cleanName,
  districtsWithCadaster,
  findCadaster,
  nearestCadaster,
  searchAreas,
  type AreaMatch,
} from "@/lib/areaSearch";
import { addCustomCadaster, useCustomCadasters } from "@/lib/customCadasters";
import { coordsFromInput } from "@/lib/mapLinks";
import type { FolderRef, PlaceFormValues } from "@/lib/places";

const field = inputClass;
const selectField = inputClass;
const btn = buttonClass("secondary", "lg");

type Props = {
  initial?: Partial<PlaceFormValues>;
  submitLabel: string;
  onSubmit: (v: PlaceFormValues) => Promise<string | null>; // returns an error message, or null
  onCancel?: () => void;
  inSheet?: boolean; // the Save bar sticks to the sheet bottom instead of above the bottom bar
  folders?: FolderRef[]; // shows a Folder select so the place can be moved
};

export default function PlaceForm({ initial, submitLabel, onSubmit, onCancel, folders, inSheet = false }: Props) {
  const init = initial ?? {};
  const { list: custom } = useCustomCadasters();
  const dialogs = useDialogs();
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
  const exact = district && typed ? findCadaster(district, typed, custom) : null;
  const exactIsCustom =
    exact !== null && !findCadaster(district, typed) && custom.some((c) => c.name === exact);
  const showList = open && typed.length > 0 && exact !== typed;
  const suggestions = showList ? searchAreas(typed, district, 8, custom) : [];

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
      setHint("Coordinates found.");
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
    let c = cleanName(typed);
    if (!c) return setError("Type the cadaster name.");

    if (!d) {
      const ds = districtsWithCadaster(c, custom);
      if (ds.length === 1) d = ds[0];
      else if (ds.length > 1) {
        return setError(`"${c}" exists in more than one district. Choose the district.`);
      } else return setError("Choose a district.");
    }

    let isNew = false;
    const canonical = findCadaster(d, c, custom);
    if (canonical) c = canonical;
    else if (!customOk) {
      return setError(
        `"${c}" isn't in the list for ${d}. Pick one of the suggestions, or choose "Use as a new cadaster".`
      );
    } else {
      const near = nearestCadaster(d, c, custom);
      const pick = near
        ? await dialogs.choose({
            title: `Did you mean "${near}"?`,
            message: `"${c}" is very close to "${near}" in ${d}.`,
            confirmLabel: `Use "${near}"`,
            altLabel: `Save "${c}" as new`,
          })
        : "alt";
      if (pick === "cancel") return;
      if (pick === "ok" && near) {
        c = near;
        setCadaster(near);
        setCustomOk(false);
      } else isNew = true;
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
    // The new cadaster is remembered only once the place itself is saved
    if (!err && isNew) await addCustomCadaster(d, c);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Map link</span>
        <input
          className={field}
          placeholder="Google Maps link (or coordinates)"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onBlur={readLink}
          inputMode="url"
        />
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">District</span>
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
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold text-ink-2">Cadaster</span>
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
            className="max-h-64 divide-y divide-divider overflow-y-auto rounded-xl border border-line bg-surface"
            onMouseDown={(e) => e.preventDefault()}
          >
            {suggestions.map((s) => (
              <li key={`${s.district}|${s.cadaster}`}>
                <button
                  type="button"
                  onClick={() => pick(s)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 text-left text-[15px] hover:bg-ground"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="break-words">{s.cadaster}</span>
                    {s.custom && (
                      <span className="shrink-0 rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-semibold text-primary-ink">
                        added
                      </span>
                    )}
                  </span>
                  {!district && <span className="shrink-0 text-[13px] text-muted">{s.district}</span>}
                </button>
              </li>
            ))}
            {suggestions.length === 0 && (
              <li className="px-3.5 py-2.5 text-sm text-muted">No similar cadaster in the list.</li>
            )}
            {district && !exact && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setCustomOk(true);
                    setOpen(false);
                  }}
                  className="flex min-h-11 w-full items-center gap-2 px-3.5 text-left text-sm font-semibold text-primary-ink hover:bg-ground"
                >
                  <Icon name="plus" size={18} />
                  Use “{typed}” as a new cadaster in {district}
                </button>
              </li>
            )}
          </ul>
        )}

        {!showList && typed && (
          <p className={`text-[13px] ${exact || customOk ? "text-muted" : "text-attn"}`}>
            {exact
              ? exactIsCustom
                ? "From the added cadasters"
                : "From the list"
              : customOk
              ? `Will be saved as a new cadaster in ${district} and suggested next time`
              : district
              ? `Not in the list for ${district}. Pick a suggestion.`
              : "Pick a suggestion so the district fills in."}
          </p>
        )}
      </div>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Location name</span>
        <input
          className={field}
          required
          placeholder="e.g. Mom's house"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Destination name</span>
        <input
          className={field}
          placeholder="Optional"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Comment</span>
        <textarea
          className={`${field} resize-none`}
          rows={2}
          placeholder="Optional"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Phone</span>
        <input
          className={field}
          type="tel"
          inputMode="tel"
          placeholder="03 123 456 or +96171123456"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-sm font-semibold text-ink-2">Latitude and longitude</span>
        <div className="grid grid-cols-2 gap-2">
          <input
            className={cx(field, !manual && "bg-ground text-ink-2")}
            readOnly={!manual}
            inputMode="decimal"
            placeholder="Latitude (automatic)"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
          <input
            className={cx(field, !manual && "bg-ground text-ink-2")}
            readOnly={!manual}
            inputMode="decimal"
            placeholder="Longitude (automatic)"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="min-h-11 text-sm font-semibold text-primary-ink hover:underline"
          onClick={() => {
            if (manual) lastRead.current = ""; // re-read the link on the next save
            setManual(!manual);
          }}
        >
          {manual ? "Use the link instead" : "Enter manually"}
        </button>
      </div>

      {folders && (
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold text-ink-2">Folder</span>
          <select
            className={selectField}
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            <option value="">No folder (single location)</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <ErrorText>{error}</ErrorText>

      <div
        className={cx(
          "sticky z-10 -mx-1 flex gap-2 bg-surface px-1 py-3",
          inSheet ? "-bottom-4" : "bottom-[var(--nav-h)] border-t border-divider"
        )}
      >
        {onCancel && (
          <button type="button" className={cx(btn, "flex-1")} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button disabled={busy} aria-busy={busy || undefined} className={cx(buttonClass("primary", "lg"), "flex-[2]")}>
          {busy ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}