import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isSupabaseConfigured, supabaseEnv } from "./env";

export { isSupabaseConfigured, supabaseEnv };

/**
 * Request-scoped server client bound to the signed-in user's cookies (RLS applies).
 * Always create a fresh instance per request — never store in module scope.
 */
export async function createSupabaseServerClient() {
  const env = supabaseEnv();
  if (!env) {
    throw new Error(
      "Supabase isn't configured yet. Add a valid NEXT_PUBLIC_SUPABASE_URL (https://...) and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the dev server.",
    );
  }
  const cookieStore = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet, _headers) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component render — safe when src/proxy.ts refreshes sessions.
        }
      },
    },
  });
}

/**
 * Fast, cryptographically verified JWT claims check via `getClaims()`.
 * Never throws during Server Component renders — returns `{ supabase: null, claims: null }`
 * on verification or network failure so callers fail closed without emitting React error #441.
 */
export async function getVerifiedClaims() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims) return { supabase, claims: null };
    return { supabase, claims: data.claims };
  } catch (err) {
    console.error("Supabase getVerifiedClaims failed:", err instanceof Error ? err.message : "unknown error");
    return { supabase: null, claims: null };
  }
}

/** Live Auth server check (catches revoked sessions / deleted users for sensitive operations). */
export async function requireUser() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Sign in to continue.");
  return { supabase, user };
}
