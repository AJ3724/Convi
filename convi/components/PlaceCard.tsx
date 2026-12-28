"use client";

import { useState } from "react";
import Link from "@/components/AppLink";
import { dialUrl, whatsappUrl } from "@/lib/contactActions";
import PlaceForm from "@/components/PlaceForm";
import SnrItemBar, { LinkMarker } from "@/components/snr/SnrItemBar";
import type { ItemStates } from "@/lib/snr/client";
import { buttonClass } from "@/components/ui/styles";
import {
  SINGLE_LABEL,
  coordText,
  copyText,
  folderOf,
  hasCoords,
  initialFor,
  mapsLink,
  placeHref,
  type FolderRef,
  type PlaceFormValues,
  type PlaceWithFolder,
} from "@/lib/places";

const btn = buttonClass("secondary");

type Props = {
  place: PlaceWithFolder;
  open: boolean;
  onToggle: () => void;
  onSave?: (v: PlaceFormValues) => Promise<string | null>; // omitted: read only (shared with me)
  onDelete?: () => void;
  highlight?: boolean;
  showCadaster?: boolean; // district pages already group by cadaster
  showFolder?: boolean; // folder name line and "Open folder" link
  folders?: FolderRef[]; // offer moving the place to another folder
  snr?: ItemStates; // Send & review markers and actions (my own places only)
  onItemChanged?: () => void;
};

export default function PlaceCard({
  place: p,
  open,
  onToggle,
  onSave,
  onDelete,
  highlight = false,
  showCadaster = true,
  showFolder = false,
  folders,
  snr,
  onItemChanged,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const mapUrl = mapsLink(p);
  const folder = folderOf(p);

  async function copyCoords() {
    if (!hasCoords(p)) return;
    await copyText(coordText(p));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function save(v: PlaceFormValues) {
    if (!onSave) return null;
    const err = await onSave(v);
    if (!err) setEditing(false);
    return err;
  }

  return (
    <li
      id={`place-${p.id}`}
      className={`scroll-mt-4 overflow-hidden rounded-2xl border transition-shadow duration-700 ${
        highlight
          ? "border-indigo-500 ring-4 ring-indigo-400/60"
          : "border-gray-300 dark:border-gray-700"
      }`}
    >
      <button
        type="button"
        onClick={() => {
          setEditing(false);
          onToggle();
        }}
        aria-expanded={open}
        className="flex w-full items-start gap-3 p-4 text-left"
      >
        <span className="block min-w-0 flex-1 space-y-1">
          <span className="block break-words font-semibold">{p.name}</span>
          {p.destination && (
            <span className="block break-words text-sm text-muted">🎯 {p.destination}</span>
          )}
          {showCadaster && (
            <span className="block break-words text-sm text-muted">
              {p.cadaster
                ? `📍 ${p.cadaster}${p.district ? ` · ${p.district}` : ""}`
                : "📍 No district yet"}
            </span>
          )}
          {p.phone && <span className="block text-sm text-muted">📞 {p.phone}</span>}
          {p.description && <span className="block break-words text-sm">{p.description}</span>}
          {showFolder && (
            <span className="block text-xs text-muted">
              {folder ? `📁 ${folder.name}` : `📍 ${SINGLE_LABEL}`}
            </span>
          )}
          {snr && <LinkMarker states={snr} id={p.id} />}
        </span>
        <span
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          ▾
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-gray-300 p-4 dark:border-gray-700">
          {editing ? (
            <PlaceForm
              key={p.id}
              initial={{ ...initialFor(p), folderId: p.folder_id ?? "" }}
              folders={folders}
              submitLabel="Save changes"
              onSubmit={save}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <>
              <div className="space-y-1 text-sm text-muted">
                {p.address && <p className="break-words">🏠 {p.address}</p>}
                {hasCoords(p) ? (
                  <p className="font-mono">{coordText(p)}</p>
                ) : (
                  <p>No coordinates. Edit and add a map link.</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {mapUrl && (
                  <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={btn}>
                    🗺 Open map
                  </a>
                )}
                {hasCoords(p) && (
                  <button className={btn} onClick={copyCoords}>
                    {copied ? "Copied ✓" : "📋 Copy coords"}
                  </button>
                )}
                {p.phone && (
                  <>
                    <a href={dialUrl(p.phone)} className={btn}>📞 Dial</a>
                    <a
                      href={whatsappUrl(p.phone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={btn}
                    >
                      💬 WhatsApp
                    </a>
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {onSave && (
                  <button className={btn} onClick={() => setEditing(true)}>
                    ✏️ Edit
                  </button>
                )}
                {showFolder && (
                  <Link href={placeHref(p)} className={btn}>
                    {folder ? "📁 Open folder" : "📍 Open single locations"}
                  </Link>
                )}
                {onDelete && (
                  <button className={`${buttonClass("danger")} ml-auto`} onClick={onDelete}>
                    Delete
                  </button>
                )}
              </div>
              {snr && onSave && (
                <SnrItemBar kind="place" id={p.id} title={p.name} states={snr} onItemChanged={onItemChanged} />
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}
