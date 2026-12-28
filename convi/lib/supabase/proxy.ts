import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, ACCESS_TTL_MS, readAccess, signAccess } from "@/lib/auth/accessCookie";
import { isMissingRelation } from "@/lib/auth/roles";
import { INVITE_PATH_RE, safeNext } from "@/lib/sharing/kinds";

// Pages a user who must change their password can still open
const PASSWORD_FREE = ["/account/password", "/api/account/password", "/login"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // Verifies the JWT locally when the project uses asymmetric signing keys (no network
  // round trip); otherwise it falls back to asking the Auth server.
  const { data } = await supabase.auth.getClaims();
  const uid = typeof data?.claims?.sub === "string" ? data.claims.sub : null;

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");

  // keep the refreshed auth cookies on any response we return
  const withCookies = (res: NextResponse) => {
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };
  const redirectTo = (pathname: string, search = "") => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = search;
    return withCookies(NextResponse.redirect(url));
  };

  // an invitation link survives the login (and a forced password change); only that exact
  // path shape is ever used as a destination, so this can't become an open redirect
  const next = INVITE_PATH_RE.test(path) ? path : safeNext(request.nextUrl.searchParams.get("next"));
  const withNext = next ? `?next=${encodeURIComponent(next)}` : "";

  if (!uid) {
    if (path.startsWith("/login")) return response;
    if (isApi) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    return redirectTo("/login", withNext);
  }

  // Is this account allowed in? Cached in a signed cookie for 60 seconds.
  let access = await readAccess(request.cookies.get(ACCESS_COOKIE)?.value, uid);
  if (!access) {
    const { data: p, error } = await supabase
      .from("profiles")
      .select("disabled, must_change_password")
      .eq("user_id", uid)
      .maybeSingle();
    if (error && !isMissingRelation(error)) {
      // Database hiccup: let the request through without caching. RLS still guards the data.
      access = { uid, disabled: false, mustChange: false, at: Date.now() };
    } else {
      access = {
        uid,
        disabled: Boolean(p?.disabled),
        mustChange: Boolean(p?.must_change_password),
        at: Date.now(),
      };
      response.cookies.set(ACCESS_COOKIE, await signAccess(access), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: Math.ceil(ACCESS_TTL_MS / 1000),
      });
    }
  }

  if (access.disabled) {
    await supabase.auth.signOut({ scope: "local" });
    if (isApi) {
      return withCookies(NextResponse.json({ error: "This account is disabled." }, { status: 403 }));
    }
    const res = redirectTo("/login", "?reason=disabled");
    res.cookies.delete(ACCESS_COOKIE);
    return res;
  }

  if (access.mustChange && !PASSWORD_FREE.some((p) => path === p || path.startsWith(`${p}/`))) {
    if (isApi) {
      return withCookies(
        NextResponse.json({ error: "Change your password first." }, { status: 403 })
      );
    }
    return redirectTo("/account/password", withNext);
  }

  if (path.startsWith("/login")) {
    // getClaims only checks the token itself. A session that was revoked on the server
    // (password change, "sign out other devices", deleted account) still has a valid-looking
    // token, and the pages (which ask the Auth server) would bounce back here forever.
    // Ask the Auth server before leaving the login page; if the session is dead, clear it.
    const { data: u, error: userErr } = await supabase.auth.getUser();
    if (userErr || !u.user) {
      await supabase.auth.signOut({ scope: "local" });
      const res = withCookies(NextResponse.next({ request }));
      res.cookies.delete(ACCESS_COOKIE);
      return res;
    }
    return redirectTo(next ?? "/dashboard");
  }

  return response;
}
