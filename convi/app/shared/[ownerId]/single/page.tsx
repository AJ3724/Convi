"use client";

import { useParams } from "next/navigation";
import SharedView from "@/components/sharing/SharedView";
import SharedPlaces from "@/components/sharing/SharedPlaces";

export default function SharedSinglePage() {
  const { ownerId } = useParams<{ ownerId: string }>();
  return (
    <SharedView kind="single_locations" ownerId={ownerId} title="📍 Single locations">
      {() => <SharedPlaces ownerId={ownerId} district={null} />}
    </SharedView>
  );
}
