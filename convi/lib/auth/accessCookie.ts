// Short-lived, signed cache of "is this account allowed in?" so the proxy doesn't
// query the database on every navigation and prefetch. Server only.

export const ACCESS_COOKIE = "convi-access";
export const ACCESS_TTL_MS = 60_000;

export type Access = { uid: string; disabled: boolean; mustChange: boolean; at: number };

const enc = new TextEncoder();
let keyPromise: Promise<CryptoKey> | null = null;

function key() {
  if (!keyPromise) {
    const secret = process.env.ACCESS_COOKIE_SECRET || process.env.SUPABASE_SECRET_KEY || "";
    if (!secret) throw new Error("No secret available to sign the access cookie.");
    keyPromise = crypto.subtle.importKey(
      "raw",
      enc.encode(`convi-access-v1:${secret}`),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
  }
  return keyPromise;
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url");

export async function signAccess(a: Access): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(a)));
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

export async function readAccess(value: string | undefined, uid: string): Promise<Access | null> {
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await key(),
      Buffer.from(sig, "base64url"),
      enc.encode(body)
    );
    if (!ok) return null;
    const a = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Access;
    if (a.uid !== uid || Date.now() - a.at > ACCESS_TTL_MS || a.at > Date.now() + 5000) return null;
    return a;
  } catch {
    return null;
  }
}
