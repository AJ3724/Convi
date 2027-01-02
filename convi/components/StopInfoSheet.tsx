"use client";

import { useState } from "react";
import Link from "@/components/AppLink";
import { Sheet } from "@/components/ui/Sheet";
import { buttonClass, cx } from "@/components/ui/styles";
import { Icon, type IconName } from "@/components/ui/Icon";
import { dialUrl, whatsappUrl } from "@/lib/contactActions";
import { SINGLE_LABEL, copyText, googlePinUrl, placeHref } from "@/lib/places";

export type StopInfo =
  | {
      kind: "place";
      id: string;
      folderId: string | null;
      folderName: string | null;
      name: string;
      destination: string | null;
      description: string | null;
      address: string | null;
      phone: string | null;
      mapUrl: string | null;
      district: string | null;
      cadaster: string | null;
    }
  | {
      kind: "hot";
      id: string;
      name: string;
      description: string | null;
      city: string | null;
    };

export type InfoStatus = "loading" | "ready" | "error";

type Props = {
  stop: { label: string; lat: number; lng: number; itemKey?: string };
  number: number;
  info: StopInfo | undefined;
  status: InfoStatus;
  onClose: () => void;
};

const btn = buttonClass("secondary", "sm");

function Row({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <p className="flex gap-2.5 break-words text-sm text-ink-2">
      <Icon name={icon} size={16} className="mt-0.5 text-muted" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

// Bottom sheet (centered card on larger screens) with the live details of one map stop
export default function StopInfoSheet({ stop, number, info, status, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  const coords = `${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}`;
  const place = info?.kind === "place" ? info : null;
  const hot = info?.kind === "hot" ? info : null;
  const gone = Boolean(stop.itemKey) && !info && status === "ready";
  const title = info?.name || stop.label || `Stop ${number}`;

  async function copy() {
    await copyText(coords);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={
        <>
          Stop {number}
          {stop.label && info && stop.label !== info.name && <> · Label on this map: {stop.label}</>}
        </>
      }
    >
        <div className="space-y-1.5">
          {stop.itemKey && status === "loading" && (
            <p className="text-sm text-muted">Loading details...</p>
          )}
          {stop.itemKey && status === "error" && !info && (
            <p className="text-sm text-attn">Couldn&apos;t load the saved details right now.</p>
          )}
          {gone && (
            <p className="text-sm text-attn">
              This saved location no longer exists (it was deleted or moved out of your account).
              You can still open it in Google Maps by its coordinates.
            </p>
          )}
          {!stop.itemKey && (
            <p className="text-sm text-muted">Added by link or coordinates. Not a saved location.</p>
          )}

          {place && (
            <>
              {place.destination && <Row icon="pin">{place.destination}</Row>}
              {place.description && <Row icon="text">{place.description}</Row>}
              {place.phone && <Row icon="phone">{place.phone}</Row>}
              <Row icon="pin">
                {place.cadaster
                  ? `${place.cadaster}${place.district ? ` · ${place.district}` : ""}`
                  : "No district yet"}
              </Row>
              {place.address && <Row icon="home">{place.address}</Row>}
              <Row icon={place.folderId ? "folder" : "pin"}>
                {place.folderId ? place.folderName ?? "Folder" : SINGLE_LABEL}
              </Row>
            </>
          )}
          {hot && (
            <>
              <Row icon="flame">Hot location</Row>
              {hot.description && <Row icon="text">{hot.description}</Row>}
              {hot.city && <Row icon="map">{hot.city}</Row>}
            </>
          )}
          <p className="font-mono text-[13px] text-muted">{coords}</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {place && (
            <Link href={placeHref({ id: place.id, folder_id: place.folderId })} className={btn}>
              <Icon name={place.folderId ? "folder" : "pin"} size={18} />
              {place.folderId ? "Open folder" : "Single locations"}
            </Link>
          )}
          {hot && (
            <Link href="/locations" className={btn}>
              <Icon name="flame" size={18} />
              Hot locations
            </Link>
          )}
          {place?.phone && (
            <>
              <a href={dialUrl(place.phone)} className={btn}>
                <Icon name="phone" size={18} />
                Call
              </a>
              <a href={whatsappUrl(place.phone)} target="_blank" rel="noopener noreferrer" className={btn}>
                <Icon name="message" size={18} />
                WhatsApp
              </a>
            </>
          )}
          <a
            href={googlePinUrl(stop.lat, stop.lng, place?.mapUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className={cx(buttonClass("primary", "sm"))}
          >
            <Icon name="external" size={18} />
            Google Maps
          </a>
          <button type="button" className={btn} onClick={copy}>
            <Icon name={copied ? "check" : "copy"} size={18} />
            {copied ? "Copied" : "Copy coords"}
          </button>
        </div>
    </Sheet>
  );
}
