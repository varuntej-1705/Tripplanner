"use server";

import { z } from "zod";
import { safeNextPath } from "@/lib/supabase/env";
import { createSupabaseServerClient, isSupabaseConfigured } from "@/lib/supabase/server";

const emailSchema = z.object({ email: z.string().trim().email("Enter a valid email address.").max(200) });

/** Supabase mode: send a passwordless magic link. Returns a user-safe status message. */
export async function sendMagicLink(input: { email: string; next?: string }): Promise<{ ok: boolean; message: string }> {
  const parsed = emailSchema.safeParse({ email: input.email });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid email address." };
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      message: "Supabase isn't configured yet. Add your project keys to .env.local, or switch NEXT_PUBLIC_DATA_BACKEND back to sample.",
    };
  }
  const supabase = await createSupabaseServerClient();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const next = safeNextPath(input.next);
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: `${appUrl}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: "Check your inbox — the sign-in link is on its way." };
}

/** Sign out only the current browser session (preserves other tabs/devices). */
export async function signOutAction(): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured()) return { ok: true };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) return { ok: false, message: error.message };
  return { ok: true };
}
