import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseBackend, safeNextPath, supabaseEnv } from "./env";

const CACHE_HEADERS = ["cache-control", "expires", "pragma"] as const;

function isProtectedPath(pathname: string): boolean {
  return pathname === "/trips" || pathname.startsWith("/trips/");
}

function redirectWithCookies(sourceResponse: NextResponse, destination: URL): NextResponse {
  const redirect = NextResponse.redirect(destination);
  for (const cookie of sourceResponse.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  for (const header of CACHE_HEADERS) {
    const value = sourceResponse.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  // Ensure auth redirects are never stored by CDNs or reverse proxies.
  if (!redirect.headers.has("cache-control")) {
    redirect.headers.set("Cache-Control", "private, no-store");
  }
  return redirect;
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  // Sample mode runs entirely in browser localStorage; never gate it on Supabase cookies.
  if (!isSupabaseBackend()) {
    return NextResponse.next({ request });
  }

  const { pathname, search } = request.nextUrl;
  const env = supabaseEnv();
  if (!env) {
    if (isProtectedPath(pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      loginUrl.searchParams.set("error", "not_configured");
      loginUrl.searchParams.set("next", safeNextPath(pathname + search));
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });
  let claims: Record<string, unknown> | null = null;

  try {
    const supabase = createServerClient(env.url, env.key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
          if (headers) {
            Object.entries(headers).forEach(([key, value]) => {
              supabaseResponse.headers.set(key, value);
            });
          }
        },
      },
    });

    // Always call getClaims() immediately after creating the client — never trust getSession() on the server.
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims) {
      claims = data.claims;
    }
  } catch (err) {
    console.error("Supabase proxy getClaims failed:", err instanceof Error ? err.message : "unknown error");
    claims = null;
  }

  if (!claims && isProtectedPath(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    loginUrl.searchParams.set("next", safeNextPath(pathname + search));
    return redirectWithCookies(supabaseResponse, loginUrl);
  }

  if (claims && pathname === "/login" && !request.nextUrl.searchParams.has("error")) {
    const target = safeNextPath(request.nextUrl.searchParams.get("next"));
    return redirectWithCookies(supabaseResponse, new URL(target, request.url));
  }

  return supabaseResponse;
}
