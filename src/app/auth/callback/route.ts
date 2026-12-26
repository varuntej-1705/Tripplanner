import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNextPath, supabaseEnv } from "@/lib/supabase/env";

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

/**
 * Supabase auth callback. Exchanges a PKCE `code` or `token_hash` email link
 * directly onto the redirect response so cookies and no-store cache headers
 * are preserved before navigating to the protected route.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const typeParam = url.searchParams.get("type");
  const oauthError = url.searchParams.get("error");
  const env = supabaseEnv();

  const failRedirect = (reason: string) => {
    const loginUrl = new URL("/login", url.origin);
    loginUrl.searchParams.set("error", reason);
    loginUrl.searchParams.set("next", next);
    const res = NextResponse.redirect(loginUrl);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  };

  if (oauthError) {
    return failRedirect(oauthError === "access_denied" ? "access_denied" : "auth_callback_failed");
  }

  if (!env) {
    return failRedirect("not_configured");
  }

  if (!code && !(tokenHash && typeParam)) {
    return failRedirect("auth_callback_failed");
  }

  const response = NextResponse.redirect(new URL(next, url.origin));
  response.headers.set("Cache-Control", "private, no-store");

  try {
    const supabase = createServerClient(env.url, env.key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
          if (headers) {
            Object.entries(headers).forEach(([key, value]) => {
              response.headers.set(key, value);
            });
          }
        },
      },
    });

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return failRedirect("auth_callback_failed");
      return response;
    }

    if (tokenHash && typeParam && VALID_OTP_TYPES.has(typeParam as EmailOtpType)) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: typeParam as EmailOtpType,
      });
      if (error) return failRedirect("auth_callback_failed");
      return response;
    }
  } catch (err) {
    console.error("Supabase auth callback error:", err instanceof Error ? err.message : "unknown error");
    return failRedirect("auth_callback_failed");
  }

  return failRedirect("auth_callback_failed");
}
