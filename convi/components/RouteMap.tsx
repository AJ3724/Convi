"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type MapPoint = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  color: string;
  text: string;
  href: string; // Google Maps link for this pin
  note?: string; // extra line in the popup, e.g. GPS accuracy
  details?: boolean; // show a "Details" button in the popup
};

type Props = {
  points: MapPoint[];
  path: [number, number][] | null; // road geometry; null = straight dashed lines
  onDetails?: (id: string) => void;
};

const HIT = 44; // touch target around the 28px pin

const actionCss =
  "display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 12px;border-radius:10px;font:600 14px var(--font-sans);text-decoration:none;cursor:pointer;";

// Built from DOM nodes so user text is never parsed as HTML
function popupContent(p: MapPoint, onDetails: () => void) {
  const box = document.createElement("div");
  box.style.cssText = "display:flex;flex-direction:column;gap:8px;min-width:180px;max-width:240px";

  const title = document.createElement("strong");
  title.textContent = p.label || "Stop";
  title.style.cssText = "font:600 15px var(--font-sans);color:var(--color-ink);overflow-wrap:anywhere";
  box.appendChild(title);

  if (p.note) {
    const note = document.createElement("span");
    note.textContent = p.note;
    note.style.cssText = "font:13px var(--font-sans);color:var(--color-muted)";
    box.appendChild(note);
  }

  const link = document.createElement("a");
  link.href = p.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open in Google Maps";
  link.style.cssText = `${actionCss}background:var(--color-primary);color:var(--color-white)`;
  box.appendChild(link);

  if (p.details) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Details";
    btn.style.cssText = `${actionCss}border:1px solid var(--color-field);background:var(--color-surface);color:var(--color-ink)`;
    btn.addEventListener("click", onDetails);
    box.appendChild(btn);
  }

  return box;
}

export default function RouteMap({ points, path, onDetails }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const lastFit = useRef("");
  const detailsRef = useRef(onDetails);

  // keep the latest callback without rebuilding the markers
  useEffect(() => {
    detailsRef.current = onDetails;
  }, [onDetails]);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current).setView([33.9, 35.9], 8);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      layer.current = null;
      lastFit.current = "";
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;

    g.clearLayers();
    const latlngs = points.map((p) => L.latLng(p.lat, p.lng));
    const line = path && path.length > 1 ? path : null;

    if (latlngs.length >= 2) {
      L.polyline(line ?? latlngs, {
        className: "convi-route", // colour from the design tokens (app/globals.css)
        weight: 5,
        opacity: 0.85,
        dashArray: line ? undefined : "8 8",
        interactive: false,
      }).addTo(g);
    }

    points.forEach((p) => {
      const hit = document.createElement("div");
      hit.style.cssText = `display:flex;align-items:center;justify-content:center;width:${HIT}px;height:${HIT}px`;
      const pin = document.createElement("div");
      pin.textContent = p.text;
      pin.style.cssText = `display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${p.color};color:var(--color-white);font:600 13px var(--font-sans);border:2px solid var(--color-white);box-shadow:0 1px 3px rgb(17 28 39 / .35)`;
      hit.appendChild(pin);

      const marker = L.marker([p.lat, p.lng], {
        icon: L.divIcon({
          html: hit,
          className: "",
          iconSize: [HIT, HIT],
          iconAnchor: [HIT / 2, HIT / 2],
          popupAnchor: [0, -14],
        }),
        title: p.label,
        keyboard: true,
      }).addTo(g);

      const tip = document.createElement("span");
      tip.textContent = p.label;
      marker.bindTooltip(tip, { permanent: true, direction: "right", offset: [14, 0] });

      marker.bindPopup(
        () =>
          popupContent(p, () => {
            marker.closePopup();
            detailsRef.current?.(p.id);
          }),
        { autoPanPadding: [16, 16], maxWidth: 260 }
      );
      // the permanent label would cover the popup; hide it while the popup is open
      marker.on("popupopen", () => marker.closeTooltip());
      marker.on("popupclose", () => marker.openTooltip());
    });

    // Re-fit the view only when coordinates or the route change, not on label edits
    const key = `${latlngs.map((l) => `${l.lat},${l.lng}`).join("|")}#${line ? line.length : 0}`;
    if (latlngs.length && key !== lastFit.current) {
      lastFit.current = key;
      if (latlngs.length === 1) m.setView(latlngs[0], 15);
      else m.fitBounds(L.latLngBounds(line ?? latlngs), { padding: [40, 40], maxZoom: 16 });
    }
  }, [points, path]);

  return (
    <div
      ref={el}
      className="isolate h-80 w-full overflow-hidden rounded-2xl border border-line sm:h-96"
    />
  );
}
