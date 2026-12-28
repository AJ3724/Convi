"use client";

import { useParams } from "next/navigation";
import SharedView from "@/components/sharing/SharedView";
import SharedPlaces from "@/components/sharing/SharedPlaces";

export default function SharedDistrictPage() {
  const { ownerId, key } = useParams<{ ownerId: string; key: string }>();
  const district = decodeURIComponent(key);
  return (
    <SharedView kind="district" ownerId={ownerId} refKey={district} title={`🏙 ${district}`}>
      {() => <SharedPlaces ownerId={ownerId} district={district} />}
    </SharedView>
  );
}
