// Act-as mode: the super admin viewing and editing another user's data.
// The cookie only tells the browser which header to send; the database decides
// (public.acting_for()) whether it is honoured.

export const ACT_AS_COOKIE = "convi-act-as";
// No time limit: the session lasts until the super admin taps Exit (or logs out).
// The database still needs an expiry, so it is set far in the future.
export const ACT_AS_FOREVER_MS = 100 * 365 * 24 * 60 * 60 * 1000;

export function readActAsCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)convi-act-as=([0-9a-fA-F-]{36})(?:;|$)/);
  return m ? m[1] : null;
}
