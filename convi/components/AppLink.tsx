"use client";

import Link from "next/link";
import { useScopedHref } from "@/lib/viewing";

// next/link that keeps a viewer inside the owner's screens (/sharing/view/<owner>/...)
export default function AppLink({ href, ...rest }: React.ComponentProps<typeof Link>) {
  const scope = useScopedHref();
  return <Link href={typeof href === "string" ? scope(href) : href} {...rest} />;
}
