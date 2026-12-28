"use client";

import PlaceCollection from "@/components/PlaceCollection";

export default function SingleLocationsPage() {
  return (
    <PlaceCollection folderId={null} title="Single locations" icon="📍" backHref="/folders" />
  );
}
