"use client";

import { createContext, useCallback, useContext } from "react";
import { useRouter } from "next/navigation";
import { viewHref, type Section } from "@/lib/sharing/kinds";

// Set by app/sharing/view/[ownerId]/layout.tsx while someone looks at another person's screens.
// The normal pages read it to show the owner's data read-only.
export type Viewing = {
  ownerId: string;
  ownerName: string;
  sections: Section[];
  copySections: Section[];
};

export const ViewingContext = createContext<Viewing | null>(null);

export const useViewing = () => useContext(ViewingContext);

// True while looking at someone else's screens: hide every control that writes
export const useReadOnly = () => useContext(ViewingContext) !== null;

// App links keep the viewer inside the owner's screens
export function useScopedHref() {
  const owner = useContext(ViewingContext)?.ownerId ?? null;
  return useCallback((href: string) => (owner ? viewHref(owner, href) : href), [owner]);
}

export function useScopedRouter() {
  const router = useRouter();
  const scope = useScopedHref();
  return {
    push: (href: string) => router.push(scope(href)),
    replace: (href: string) => router.replace(scope(href)),
  };
}
