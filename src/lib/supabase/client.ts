"use client";

import { createBrowserClient } from "@supabase/ssr";
import { supabaseEnv } from "./env";

/**
 * Browser-side Supabase client (singleton managed by `@supabase/ssr`).
 * Uses cookie storage and the public publishable key so RLS protects all data.
 */
export function createSupabaseBrowserClient() {
  const env = supabaseEnv();
  if (!env) {
    throw new Error(
      "Supabase isn't configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the dev server.",
    );
  }
  return createBrowserClient(env.url, env.key);
}
