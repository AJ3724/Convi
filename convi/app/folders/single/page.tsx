"use client";

import PlaceCollection from "@/components/PlaceCollection";

export default function SingleLocationsPage() {
  return (
    <PlaceCollection
      folderId={null}
      title="Single locations"
      icon="📍"
      backHref="/folders"
      share={{ kind: "single_locations", title: "Single locations" }}
    />
  );
}
