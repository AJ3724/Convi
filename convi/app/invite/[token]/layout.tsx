import type { Metadata } from "next";

// The token is in this page's URL: never send it to other sites as a Referer, and keep it out of search engines
export const metadata: Metadata = {
  title: "Invitation · Convi",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
