import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ViewingShell from "@/components/sharing/ViewingShell";
import { UUID_RE } from "@/lib/sharing/kinds";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Someone else's screens, read only: /sharing/view/<ownerId>/<the normal app path>.
// The pages below re-use the normal pages; ViewingShell checks access and provides the context.
export default async function ViewingLayout({ children, params }: LayoutProps<"/sharing/view/[ownerId]">) {
  const { ownerId } = await params;
  if (!UUID_RE.test(ownerId)) notFound();
  return <ViewingShell ownerId={ownerId.toLowerCase()}>{children}</ViewingShell>;
}
