"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { LogoMark } from "@/components/brand";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/input";
import {
  sendMagicLink,
  sendPasswordResetAction,
  signInWithPasswordAction,
  signOutAction,
  signUpWithPasswordAction,
  updatePasswordAction,
  type AuthActionResult,
} from "@/app/actions/auth";
import { useAction, useBackend, useMe, useProfiles } from "@/lib/hooks/provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/supabase/env";
import { ROLE_LABELS, type Role } from "@/lib/data/types";
import { SAMPLE_USERS } from "@/lib/data/sample/seed";
import { cn } from "@/lib/utils";

type AuthTab = "signin" | "signup" | "magic";

const DEMO_ROLES: Record<string, Role> = {
  [SAMPLE_USERS.maya]: "owner",
  [SAMPLE_USERS.sam]: "planner",
  [SAMPLE_USERS.priya]: "member",
  [SAMPLE_USERS.tomas]: "member",
  [SAMPLE_USERS.jules]: "member",
};

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden focusable="false">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginView({ supabaseConfigured = false }: { supabaseConfigured?: boolean }) {
  const backend = useBackend();
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const modeParam = searchParams.get("mode");
  const errorParam = searchParams.get("error");
  const useRealAuth = backend.kind === "supabase" && supabaseConfigured;

  const errorNotice =
    errorParam === "auth_callback_failed"
      ? "That sign-in link is invalid or expired. Please try again."
      : errorParam === "not_configured"
        ? "Supabase isn’t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the dev server."
        : errorParam === "access_denied"
          ? "Sign-in was cancelled or denied. Try again when you’re ready."
          : null;

  const { data: me } = useMe();
  const { data: profiles, isPending: profilesPending } = useProfiles();

  const [tab, setTab] = React.useState<AuthTab>("signin");
  const [forgotMode, setForgotMode] = React.useState(false);
  const [showDemo, setShowDemo] = React.useState(!useRealAuth);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [status, setStatus] = React.useState<AuthActionResult | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [authUserEmail, setAuthUserEmail] = React.useState<string | null>(null);

  const isUpdatePasswordMode = modeParam === "update-password";

  // Check if the browser already has a verified Supabase Auth user session.
  React.useEffect(() => {
    if (!useRealAuth) return;
    let cancelled = false;
    try {
      const supabase = createSupabaseBrowserClient();
      void supabase.auth.getUser().then(({ data }) => {
        if (!cancelled) setAuthUserEmail(data.user?.email ?? null);
      });
    } catch {
      /* ignore if env is missing on client */
    }
    return () => {
      cancelled = true;
    };
  }, [useRealAuth]);

  const signInAs = useAction((userId: string) => backend.signInAs(userId), {
    onSuccess: () => {
      queryClient.clear();
      router.replace(next);
      router.refresh();
    },
  });

  const handleGoogleSignIn = async () => {
    setBusy("google");
    setStatus(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (error) {
        setStatus({ ok: false, message: error.message });
        setBusy(null);
      }
    } catch {
      setStatus({ ok: false, message: "Couldn’t start Google sign-in. Check your connection and try again." });
      setBusy(null);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    setBusy("form");
    try {
      if (isUpdatePasswordMode) {
        const res = await updatePasswordAction({ password: newPassword });
        setStatus(res);
        if (res.ok && res.redirectTo) {
          queryClient.clear();
          window.location.assign(res.redirectTo);
        }
        return;
      }

      if (forgotMode) {
        const res = await sendPasswordResetAction({ email });
        setStatus(res);
        return;
      }

      if (tab === "signin") {
        const res = await signInWithPasswordAction({ email, password, next });
        setStatus(res);
        if (res.ok && res.redirectTo) {
          queryClient.clear();
          window.location.assign(res.redirectTo);
        }
      } else if (tab === "signup") {
        const res = await signUpWithPasswordAction({ fullName, email, password, next });
        setStatus(res);
        if (res.ok && !res.needsConfirmation && res.redirectTo) {
          queryClient.clear();
          window.location.assign(res.redirectTo);
        }
      } else {
        const res = await sendMagicLink({ email, next });
        setStatus(res);
      }
    } catch {
      setStatus({ ok: false, message: "Couldn’t reach the sign-in service. Try again in a moment." });
    } finally {
      setBusy(null);
    }
  };

  const handleSupabaseSignOut = async () => {
    setBusy("signout");
    setStatus(null);
    try {
      const res = await signOutAction();
      if (!res.ok) {
        setStatus({ ok: false, message: res.message || "Couldn’t sign out right now." });
      } else {
        setAuthUserEmail(null);
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  };

  const switchTab = (nextTab: AuthTab) => {
    setTab(nextTab);
    setForgotMode(false);
    setStatus(null);
  };

  const heading = isUpdatePasswordMode
    ? "Set a new password"
    : forgotMode
      ? "Reset password"
      : tab === "signup"
        ? "Create your account"
        : tab === "magic"
          ? "Sign in by email link"
          : "Sign in to Quorum";

  const subheading = isUpdatePasswordMode
    ? "Choose a new password with at least 8 characters."
    : forgotMode
      ? "Enter your email and we’ll send a reset link."
      : tab === "signup"
        ? "Start planning trips across India with your group."
        : tab === "magic"
          ? "No password needed — we’ll email a one-time sign-in link."
          : "Continue with Google or email to plan, split costs, and sync trips with your group.";

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="halftone-soft pointer-events-none fixed inset-0 -z-10 opacity-40" />
      <AppHeader />

      <main id="main" className="mx-auto flex w-full max-w-[440px] flex-col px-4 py-10 sm:px-6 lg:py-16">
        {useRealAuth ? (
          <div className="space-y-5">
            <div className="flex flex-col items-center text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl border-2 border-line bg-card shadow-hard-sm">
                <LogoMark className="size-8" />
              </span>
              <h1 className="mt-4 font-display text-4xl uppercase leading-[0.95] tracking-wide">
                {heading}
              </h1>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {subheading}
              </p>
            </div>

            <Card padding="lg" className="space-y-5">
              {errorNotice ? (
                <InlineAlert tone="error" title="Sign-in needs another try">
                  {errorNotice}
                </InlineAlert>
              ) : null}

              {authUserEmail && !isUpdatePasswordMode ? (
                <InlineAlert
                  tone="success"
                  title="Already signed in"
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy === "signout"}
                      onClick={() => void handleSupabaseSignOut()}
                    >
                      <LogOut className="size-3.5" aria-hidden /> Sign out
                    </Button>
                  }
                >
                  <span>{authUserEmail}</span>{" "}
                  <Link href={next} className="font-bold underline underline-offset-2">
                    Continue →
                  </Link>
                </InlineAlert>
              ) : null}

              {!isUpdatePasswordMode && !forgotMode ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full justify-center bg-card"
                    disabled={busy !== null}
                    onClick={() => void handleGoogleSignIn()}
                  >
                    {busy === "google" ? <Spinner className="size-4" /> : <GoogleMark />}
                    {busy === "google" ? "Redirecting to Google…" : "Continue with Google"}
                  </Button>

                  <div className="relative flex items-center py-0.5">
                    <span className="h-0.5 flex-1 bg-line/15" />
                    <span className="px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      Or
                    </span>
                    <span className="h-0.5 flex-1 bg-line/15" />
                  </div>

                  <div
                    role="tablist"
                    aria-label="Sign-in method"
                    className="grid grid-cols-3 gap-1 rounded-xl border-2 border-line/15 bg-muted/60 p-1"
                  >
                    {(
                      [
                        { id: "signin", label: "Sign in" },
                        { id: "signup", label: "Sign up" },
                        { id: "magic", label: "Email link" },
                      ] as const
                    ).map((item) => {
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => switchTab(item.id)}
                          className={cn(
                            "rounded-lg px-2 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors",
                            active
                              ? "border-2 border-line bg-card text-foreground shadow-hard-xs"
                              : "border-2 border-transparent text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}

              <form onSubmit={handleFormSubmit} className="space-y-4" noValidate>
                {isUpdatePasswordMode ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">New password</Label>
                    <div className="relative">
                      <Input
                        id="new-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="pr-11"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {!forgotMode && tab === "signup" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="auth-name">Name (optional)</Label>
                        <Input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          maxLength={60}
                          placeholder="Your name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                        />
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <Label htmlFor="auth-email">Email</Label>
                      <Input
                        id="auth-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>

                    {!forgotMode && tab !== "magic" ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="auth-password">Password</Label>
                          {tab === "signin" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setForgotMode(true);
                                setStatus(null);
                              }}
                              className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              Forgot password?
                            </button>
                          ) : null}
                        </div>
                        <div className="relative">
                          <Input
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete={tab === "signup" ? "new-password" : "current-password"}
                            placeholder={tab === "signup" ? "At least 8 characters" : "Enter your password"}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="pr-11"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                          >
                            {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                )}

                <Button type="submit" size="lg" className="w-full" disabled={busy !== null}>
                  {busy === "form" ? (
                    <Spinner className="size-4" />
                  ) : isUpdatePasswordMode || forgotMode ? (
                    <KeyRound className="size-4" aria-hidden />
                  ) : tab === "signup" ? (
                    <UserPlus className="size-4" aria-hidden />
                  ) : tab === "magic" ? (
                    <Mail className="size-4" aria-hidden />
                  ) : (
                    <ArrowRight className="size-4" aria-hidden />
                  )}
                  {busy === "form"
                    ? "Working…"
                    : isUpdatePasswordMode
                      ? "Save new password"
                      : forgotMode
                        ? "Send reset link"
                        : tab === "signup"
                          ? "Create account"
                          : tab === "magic"
                            ? "Email me a sign-in link"
                            : "Sign in"}
                </Button>

                {forgotMode ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      setForgotMode(false);
                      setStatus(null);
                    }}
                  >
                    Back to sign in
                  </Button>
                ) : null}
              </form>

              {status ? (
                <InlineAlert
                  tone={status.ok ? "success" : "error"}
                  title={status.ok ? "All set" : "Couldn’t complete that"}
                >
                  {status.message}
                </InlineAlert>
              ) : null}

              <p className="flex items-start gap-2 border-t-2 border-dashed border-line/15 pt-4 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>Secured by Supabase Auth using cookie-based sessions.</span>
              </p>
            </Card>
          </div>
        ) : backend.kind === "sample" ? (
          <div className="space-y-4 text-center">
            <div className="flex flex-col items-center">
              <span className="flex size-12 items-center justify-center rounded-2xl border border-line bg-card shadow-hard-sm">
                <LogoMark className="size-8" />
              </span>
              <h1 className="mt-4 font-sans text-3xl font-bold tracking-tight">
                Sign in
              </h1>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                Pick a traveller below to enter right away.
              </p>
            </div>
            {supabaseConfigured ? (
              <InlineAlert tone="info" title="Want your real Supabase login locally?">
                Set <code className="font-mono text-xs">NEXT_PUBLIC_DATA_BACKEND=supabase</code> in{" "}
                <code className="font-mono text-xs">.env.local</code> and restart{" "}
                <code className="font-mono text-xs">npm run dev</code>.
              </InlineAlert>
            ) : null}
          </div>
        ) : (
          <Card className="space-y-3 text-center" padding="lg">
            <h1 className="font-display text-3xl uppercase tracking-wide">Sign in</h1>
            <InlineAlert tone="error" title="Supabase not configured">
              Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the dev server.
            </InlineAlert>
          </Card>
        )}

        {/* Discreet demo traveller switcher only while app data runs in sample mode */}
        {backend.kind === "sample" ? (
          <section className="mt-6 rounded-2xl border-2 border-dashed border-line/35 bg-card/70 p-4">
            <button
              type="button"
              onClick={() => setShowDemo((v) => !v)}
              aria-expanded={showDemo}
              className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold"
            >
              <span className="flex items-center gap-2">
                <span>Choose a traveller</span>
              </span>
              <ChevronDown
                className={cn("size-4 shrink-0 transition-transform", showDemo && "rotate-180")}
                aria-hidden
              />
            </button>

            {showDemo ? (
              <div className="mt-3 space-y-2.5 border-t-2 border-dashed border-line/15 pt-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Explore the built-in browser demo without creating an account.
                </p>
                {profilesPending || !profiles ? (
                  <div className="flex justify-center py-4">
                    <Spinner label="Loading travellers" />
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {profiles.map((p) => {
                      const role = DEMO_ROLES[p.id] ?? "member";
                      const isMe = me?.id === p.id;
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            disabled={signInAs.pending}
                            onClick={() => {
                              if (isMe) router.push(next);
                              else void signInAs.run(p.id);
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-line/20 bg-background px-3 py-2 text-left transition-colors hover:border-line hover:bg-muted/50"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Avatar name={p.displayName} tone={p.accent} size="sm" />
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-bold">{p.displayName}</span>
                                <span className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                                  {ROLE_LABELS[role]}
                                  {isMe ? " · Current" : ""}
                                </span>
                              </span>
                            </span>
                            <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  );
}
