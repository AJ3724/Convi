"use client";

import { useState } from "react";
import Link from "@/components/AppLink";
import { dialUrl, whatsappUrl } from "@/lib/contactActions";
import PlaceForm from "@/components/PlaceForm";
import SnrItemBar, { LinkMarker } from "@/components/snr/SnrItemBar";
import type { ItemStates } from "@/lib/snr/client";
import { buttonClass, cx } from "@/components/ui/styles";
import { Icon, IconBadge } from "@/components/ui/Icon";
import { OverflowMenu } from "@/components/ui/Controls";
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

const btn = buttonClass("secondary", "sm");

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

  const sub = [p.destination, showCadaster ? (p.cadaster ? `${p.cadaster}${p.district ? ` · ${p.district}` : ""}` : "No district yet") : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <li
      id={`place-${p.id}`}
      className={cx("scroll-mt-24 transition-colors duration-700", highlight && "bg-primary-tint", open && "bg-surface")}
    >
      <button
        type="button"
        onClick={() => {
          setEditing(false);
          onToggle();
        }}
        aria-expanded={open}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-ground"
      >
        <IconBadge name="pin" tone={hasCoords(p) ? "primary" : "neutral"} size={40} />
        <span className="block min-w-0 flex-1">
          <span className="block break-words text-[15px] font-semibold text-ink">{p.name}</span>
          {sub && <span className="block break-words text-[13px] text-muted">{sub}</span>}
          {showFolder && (
            <span className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
              <Icon name={folder ? "folder" : "pin"} size={14} />
              {folder ? folder.name : SINGLE_LABEL}
            </span>
          )}
          {snr && <LinkMarker states={snr} id={p.id} />}
        </span>
        <Icon name="chevronDown" size={18} className={cx("text-faint transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-4 px-4 pt-1 pb-4">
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
              <dl className="space-y-1.5 rounded-xl bg-ground px-3.5 py-3 text-sm">
                {p.phone && <Detail icon="phone">{p.phone}</Detail>}
                {p.address && <Detail icon="home">{p.address}</Detail>}
                {p.description && <Detail icon="text">{p.description}</Detail>}
                <Detail icon="locate">
                  {hasCoords(p) ? <span className="font-mono text-[13px]">{coordText(p)}</span> : "No coordinates. Edit and add a map link."}
                </Detail>
              </dl>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {mapUrl && (
                  <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={btn}>
                    <Icon name="map" size={18} />
                    Open map
                  </a>
                )}
                {hasCoords(p) && (
                  <button className={btn} onClick={copyCoords}>
                    <Icon name={copied ? "check" : "copy"} size={18} />
                    {copied ? "Copied" : "Copy coords"}
                  </button>
                )}
                {p.phone && (
                  <>
                    <a href={dialUrl(p.phone)} className={btn}>
                      <Icon name="phone" size={18} />
                      Call
                    </a>
                    <a href={whatsappUrl(p.phone)} target="_blank" rel="noopener noreferrer" className={btn}>
                      <Icon name="message" size={18} />
                      WhatsApp
                    </a>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onSave && (
                  <button className={buttonClass("primary", "sm")} onClick={() => setEditing(true)}>
                    <Icon name="edit" size={18} />
                    Edit
                  </button>
                )}
                {showFolder && (
                  <Link href={placeHref(p)} className={btn}>
                    <Icon name={folder ? "folder" : "pin"} size={18} />
                    {folder ? "Open folder" : "Open single locations"}
                  </Link>
                )}
                <div className="ml-auto">
                  <OverflowMenu
                    label={`More actions for ${p.name}`}
                    title={p.name}
                    items={[{ label: "Delete place", icon: "trash", danger: true, onClick: onDelete, hidden: !onDelete }]}
                  />
                </div>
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

function Detail({ icon, children }: { icon: "phone" | "home" | "text" | "locate"; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 text-ink-2">
      <Icon name={icon} size={16} className="mt-0.5 text-muted" />
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}
