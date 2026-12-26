"use server";

import { z } from "zod";
import { safeNextPath } from "@/lib/supabase/env";
import { createSupabaseServerClient, isSupabaseConfigured, requireUser } from "@/lib/supabase/server";

const emailSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(200),
});

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(200),
  password: z.string().min(1, "Enter your password.").max(200),
});

const signUpSchema = z.object({
  fullName: z.string().trim().max(60).optional(),
  email: z.string().trim().email("Enter a valid email address.").max(200),
  password: z.string().min(8, "Use at least 8 characters for your password.").max(200),
});

const passwordSchema = z.object({
  password: z.string().min(8, "Use at least 8 characters for your password.").max(200),
});

export interface AuthActionResult {
  ok: boolean;
  message: string;
  needsConfirmation?: boolean;
  redirectTo?: string;
}

function getAppUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "http://localhost:3000";
}

function notConfiguredResult(): AuthActionResult {
  return {
    ok: false,
    message:
      "Supabase isn’t configured yet. Add a valid NEXT_PUBLIC_SUPABASE_URL (https://...) and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to your environment variables.",
  };
}

function safeErrorResult(fallback: string, err: unknown): AuthActionResult {
  console.error("Auth action error:", err instanceof Error ? err.message : "unknown error");
  return { ok: false, message: fallback };
}

/** Sign in with email and password via Supabase Auth (writes session cookies). */
export async function signInWithPasswordAction(input: {
  email: string;
  password: string;
  next?: string;
}): Promise<AuthActionResult> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check your email and password." };
  }
  if (!isSupabaseConfigured()) return notConfiguredResult();

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    return {
      ok: true,
      message: "Signed in.",
      redirectTo: safeNextPath(input.next),
    };
  } catch (err) {
    return safeErrorResult("Couldn’t sign in right now. Please try again.", err);
  }
}

/** Create an account with email and password via Supabase Auth. */
export async function signUpWithPasswordAction(input: {
  fullName?: string;
  email: string;
  password: string;
  next?: string;
}): Promise<AuthActionResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Check your sign-up details." };
  }
  if (!isSupabaseConfigured()) return notConfiguredResult();

  try {
    const supabase = await createSupabaseServerClient();
    const next = safeNextPath(input.next);
    const displayName = parsed.data.fullName?.trim() || undefined;

    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo: `${getAppUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
        // Stored strictly for display — never used for authorization/RLS decisions.
        data: displayName ? { display_name: displayName } : undefined,
      },
    });
    if (error) {
      return { ok: false, message: error.message };
    }

    if (!data.session) {
      return {
        ok: true,
        needsConfirmation: true,
        message: "Account created! Check your inbox for the confirmation link before signing in.",
      };
    }

    return {
      ok: true,
      needsConfirmation: false,
      message: "Account created — welcome to Quorum.",
      redirectTo: next,
    };
  } catch (err) {
    return safeErrorResult("Couldn’t create your account right now. Please try again.", err);
  }
}

/** Supabase mode: send a passwordless magic link. Returns a user-safe status message. */
export async function sendMagicLink(input: { email: string; next?: string }): Promise<AuthActionResult> {
  const parsed = emailSchema.safeParse({ email: input.email });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid email address." };
  if (!isSupabaseConfigured()) return notConfiguredResult();

  try {
    const supabase = await createSupabaseServerClient();
    const next = safeNextPath(input.next);
    const { error } = await supabase.auth.signInWithOtp({
      email: parsed.data.email,
      options: { emailRedirectTo: `${getAppUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) return { ok: false, message: error.message };
    return { ok: true, message: "Check your inbox — the sign-in link is on its way." };
  } catch (err) {
    return safeErrorResult("Couldn’t send the sign-in link right now. Please try again.", err);
  }
}

/** Send a password recovery email that returns via `/auth/callback` to set a new password. */
export async function sendPasswordResetAction(input: { email: string }): Promise<AuthActionResult> {
  const parsed = emailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid email address." };
  if (!isSupabaseConfigured()) return notConfiguredResult();

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${getAppUrl()}/auth/callback?next=${encodeURIComponent("/login?mode=update-password")}`,
    });
    if (error) return { ok: false, message: error.message };
    return {
      ok: true,
      message: "If an account exists for that email, we’ve sent a password reset link.",
    };
  } catch (err) {
    return safeErrorResult("Couldn’t send the reset link right now. Please try again.", err);
  }
}

/** Set a new password after returning from a recovery link. */
export async function updatePasswordAction(input: { password: string }): Promise<AuthActionResult> {
  const parsed = passwordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Use at least 8 characters." };
  }
  if (!isSupabaseConfigured()) return notConfiguredResult();

  try {
    const { supabase } = await requireUser();
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return { ok: false, message: error.message };
    return { ok: true, message: "Password updated.", redirectTo: "/trips" };
  } catch {
    return { ok: false, message: "Open the reset link from your email again to set a new password." };
  }
}

/** Sign out only the current browser session (preserves other tabs/devices). */
export async function signOutAction(): Promise<{ ok: boolean; message?: string }> {
  if (!isSupabaseConfigured()) return { ok: true };
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) {
    console.error("Sign out error:", err instanceof Error ? err.message : "unknown error");
    return { ok: false, message: "Couldn’t sign out right now." };
  }
}
