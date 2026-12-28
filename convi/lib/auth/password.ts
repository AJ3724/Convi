// Password policy and generator, shared by the browser and the server.

// Supabase Auth refuses anything shorter than 6 characters, so that is the only rule.
export const MIN_PASSWORD_LENGTH = 6;

// Returns an error message, or null when the password is acceptable.
// The email argument is kept so callers don't need to change.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function checkPassword(pw: string, email = ""): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  // bcrypt (used by Supabase) ignores everything after 72 bytes
  if (new TextEncoder().encode(pw).length > 72) return "Use at most 72 characters.";
  return null;
}

// No look-alike characters (0/O, 1/l/I)
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_!@#$%";

export function generatePassword(length = 16): string {
  const out: string[] = [];
  const buf = new Uint32Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    for (const n of buf) {
      // rejection sampling keeps every character equally likely
      if (n < Math.floor(0x100000000 / ALPHABET.length) * ALPHABET.length) {
        out.push(ALPHABET[n % ALPHABET.length]);
        if (out.length === length) break;
      }
    }
  }
  return out.join("");
}
