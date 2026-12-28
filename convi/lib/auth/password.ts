// Password policy and generator, shared by the browser and the server.

export const MIN_PASSWORD_LENGTH = 12;

const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "qwerty", "qwertyuiop",
  "qwerty123", "123456789012", "1234567890", "111111111111", "000000000000", "iloveyou",
  "letmein", "welcome", "welcome123", "admin", "admin123", "administrator", "abc123456789",
  "changeme", "passw0rd", "p@ssw0rd", "p@ssword", "football", "baseball", "dragon", "monkey",
  "sunshine", "princess", "trustno1", "convi", "convi123", "lebanon", "beirut",
]);

// Returns an error message, or null when the password is acceptable.
export function checkPassword(pw: string, email = ""): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (pw.length > 72) return "Use at most 72 characters.";
  const lower = pw.toLowerCase();
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z]/g, ""))) {
    return "That password is too common.";
  }
  if (local.length >= 3 && lower.includes(local)) return "Don't include your email name in the password.";
  if (/^(.)\1+$/.test(pw)) return "Don't repeat one character.";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 2 && pw.length < 20) {
    return "Mix letters with numbers or symbols, or use a longer passphrase (20+ characters).";
  }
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
  const pw = out.join("");
  return checkPassword(pw) ? generatePassword(length) : pw;
}
