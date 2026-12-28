// Act-as mode: the super admin viewing and editing another user's data.
// The cookie only tells the browser which header to send; the database decides
// (public.acting_for()) whether it is honoured.

export const ACT_AS_COOKIE = "convi-act-as";
export const ACT_AS_MINUTES = 30;

export function readActAsCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)convi-act-as=([0-9a-fA-F-]{36})(?:;|$)/);
  return m ? m[1] : null;
}
