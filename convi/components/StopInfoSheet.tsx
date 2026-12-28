"use client";

import { useState } from "react";
import Link from "@/components/AppLink";
import { Sheet } from "@/components/ui/Sheet";
import { buttonClass } from "@/components/ui/styles";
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

const btn = buttonClass("secondary");

function Row({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <p className="flex gap-2 break-words text-sm">
      <span aria-hidden className="shrink-0">
        {icon}
      </span>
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
            <p className="text-sm text-amber-700 dark:text-amber-400">Couldn&apos;t load the saved details right now.</p>
          )}
          {gone && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              This saved location no longer exists (it was deleted or moved out of your account).
              You can still open it in Google Maps by its coordinates.
            </p>
          )}
          {!stop.itemKey && (
            <p className="text-sm text-muted">Added by link or coordinates. Not a saved location.</p>
          )}

          {place && (
            <>
              {place.destination && <Row icon="🎯">{place.destination}</Row>}
              {place.description && <Row icon="💬">{place.description}</Row>}
              {place.phone && <Row icon="📞">{place.phone}</Row>}
              <Row icon="📍">
                {place.cadaster
                  ? `${place.cadaster}${place.district ? ` · ${place.district}` : ""}`
                  : "No district yet"}
              </Row>
              {place.address && <Row icon="🏠">{place.address}</Row>}
              <Row icon={place.folderId ? "📁" : "📍"}>
                {place.folderId ? place.folderName ?? "Folder" : SINGLE_LABEL}
              </Row>
            </>
          )}
          {hot && (
            <>
              <Row icon="🔥">Hot location</Row>
              {hot.description && <Row icon="💬">{hot.description}</Row>}
              {hot.city && <Row icon="🏙">{hot.city}</Row>}
            </>
          )}
          <p className="font-mono text-sm text-muted">{coords}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {place && (
            <Link href={placeHref({ id: place.id, folder_id: place.folderId })} className={btn}>
              {place.folderId ? "📁 Open folder" : "📍 Open single locations"}
            </Link>
          )}
          {hot && (
            <Link href="/locations" className={btn}>
              🔥 Open hot locations
            </Link>
          )}
          {place?.phone && (
            <>
              <a href={dialUrl(place.phone)} className={btn}>📞 Dial</a>
              <a href={whatsappUrl(place.phone)} target="_blank" rel="noopener noreferrer" className={btn}>
                💬 WhatsApp
              </a>
            </>
          )}
          <a
            href={googlePinUrl(stop.lat, stop.lng, place?.mapUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className={btn}
          >
            🧭 Open in Google Maps
          </a>
          <button type="button" className={btn} onClick={copy}>
            {copied ? "Copied ✓" : "📋 Copy coords"}
          </button>
        </div>
    </Sheet>
  );
}
