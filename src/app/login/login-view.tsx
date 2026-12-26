"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { SampleRibbon, Stamp } from "@/components/brand";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineAlert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/input";
import { Spinner } from "@/components/ui/feedback";
import { sendMagicLink } from "@/app/actions/auth";
import { useAction, useBackend, useMe, useProfiles } from "@/lib/hooks/provider";
import { safeNextPath } from "@/lib/supabase/env";
import { ROLE_LABELS, type Role } from "@/lib/data/types";
import { SAMPLE_USERS } from "@/lib/data/sample/seed";

const DEMO_ROLES: Record<string, Role> = {
  [SAMPLE_USERS.maya]: "owner",
  [SAMPLE_USERS.sam]: "planner",
  [SAMPLE_USERS.priya]: "member",
  [SAMPLE_USERS.tomas]: "member",
  [SAMPLE_USERS.jules]: "member",
};

const ROLE_NOTES: Record<string, string> = {
  [SAMPLE_USERS.maya]: "Owner · can do everything, including handing over the keys.",
  [SAMPLE_USERS.sam]: "Planner · edits the plan and schedules ideas.",
  [SAMPLE_USERS.priya]: "Member · suggests, votes, splits and approves Plan Bs.",
  [SAMPLE_USERS.tomas]: "Member · reported the rainy-day problem on Day 3.",
  [SAMPLE_USERS.jules]: "Member · has open ideas waiting for a boost.",
};

export function LoginView() {
  const backend = useBackend();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const errorParam = searchParams.get("error");
  const errorNotice =
    errorParam === "auth_callback_failed"
      ? "That sign-in link is invalid or expired. Request a fresh link below."
      : errorParam === "not_configured"
        ? "Supabase isn’t configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the dev server."
        : errorParam === "access_denied"
          ? "Sign-in was cancelled or denied. Try again when you’re ready."
          : null;
  const { data: me } = useMe();
  const { data: profiles, isPending } = useProfiles();

  const signInAs = useAction((userId: string) => backend.signInAs(userId), {
    onSuccess: () => router.push(next),
  });

  const [email, setEmail] = React.useState("");
  const [magicState, setMagicState] = React.useState<{ ok: boolean; message: string } | null>(null);
  const [sending, setSending] = React.useState(false);

  const submitMagic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setMagicState(null);
    try {
      const result = await sendMagicLink({ email, next });
      setMagicState(result);
    } catch {
      setMagicState({ ok: false, message: "Couldn't reach the sign-in service. Try again in a moment." });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:py-16">
        {backend.kind === "sample" ? (
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:gap-12">
            <div>
              <SampleRibbon label="Sample mode" />
              <h1 className="mt-4 font-display text-5xl uppercase leading-[0.9] tracking-wide sm:text-6xl">
                Who’s planning today?
              </h1>
              <p className="mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
                Sample mode is a full, working demo that lives in this browser. Pick one of the five fictional travellers to see Quorum from their side — then switch to someone else from your avatar menu at any time.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm">
                {[
                  "No password, no email, no account.",
                  "Changes are saved in this browser only — and synced across tabs.",
                  "Private budgets and private bookings stay scoped to whoever is signed in.",
                ].map((line) => (
                  <li key={line} className="flex gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                    <span className="leading-relaxed text-muted-foreground">{line}</span>
                  </li>
                ))}
              </ul>
              {me ? (
                <InlineAlert tone="info" className="mt-6" title={`You’re already signed in as ${me.displayName}`}>
                  <Link href={next} className="font-semibold underline underline-offset-2">
                    Continue to your trips →
                  </Link>
                </InlineAlert>
              ) : null}
              <div className="mt-6">
                <Stamp tone="cobalt">Fictional people · real flows</Stamp>
              </div>
            </div>

            <div>
              {isPending || !profiles ? (
                <div className="flex items-center justify-center rounded-2xl border-2 border-dashed border-line/40 py-16">
                  <Spinner label="Loading sample members" />
                </div>
              ) : (
                <ul className="space-y-3.5">
                  {profiles.map((p, i) => {
                    const role = DEMO_ROLES[p.id] ?? "member";
                    const isMe = me?.id === p.id;
                    return (
                      <li key={p.id}>
                        <Card
                          padding="sm"
                          className={`flex flex-col gap-3 sm:flex-row sm:items-center ${i % 2 === 0 ? "sm:-rotate-[0.4deg]" : "sm:rotate-[0.4deg]"}`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3.5">
                            <Avatar name={p.displayName} tone={p.accent} size="lg" />
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-base font-extrabold tracking-tight">{p.displayName}</span>
                                <span className="rounded-full border-2 border-line bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider">
                                  {ROLE_LABELS[role]}
                                </span>
                                {isMe ? (
                                  <span className="rounded-full border-2 border-line bg-lime px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lime-foreground">
                                    Current
                                  </span>
                                ) : null}
                              </p>
                              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{ROLE_NOTES[p.id]}</p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant={isMe ? "outline" : "default"}
                            size="sm"
                            className="sm:shrink-0"
                            disabled={signInAs.pending}
                            onClick={() => {
                              if (isMe) router.push(next);
                              else void signInAs.run(p.id);
                            }}
                          >
                            {isMe ? "Continue" : "Continue as " + p.displayName.split(" ")[0]}
                            <ArrowRight aria-hidden />
                          </Button>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-md">
            <div className="flex items-center gap-2">
              <span className="flex size-11 -rotate-2 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
                <Lock className="size-5" aria-hidden />
              </span>
              <div>
                <p className="eyebrow text-muted-foreground">Quorum account</p>
                <h1 className="font-display text-4xl uppercase leading-none tracking-wide">Sign in</h1>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              No passwords to remember. Enter your email and we’ll send a one-time link that signs you in on this device.
            </p>
            <Card className="mt-6 space-y-4">
              {errorNotice ? (
                <InlineAlert tone="error" title="Sign-in needs another try">
                  {errorNotice}
                </InlineAlert>
              ) : null}
              <form onSubmit={submitMagic} className="space-y-3" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="magic-email">Email address</Label>
                  <Input
                    id="magic-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    aria-invalid={magicState && !magicState.ok ? true : undefined}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={sending}>
                  <Mail aria-hidden /> {sending ? "Sending link…" : "Email me a sign-in link"}
                </Button>
              </form>
              {magicState ? (
                <InlineAlert tone={magicState.ok ? "success" : "error"} title={magicState.ok ? "Link sent" : "Couldn’t send the link"}>
                  {magicState.message}
                </InlineAlert>
              ) : null}
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>Your session is stored in secure cookies. Everyone you invite signs in with their own email — no shared logins.</span>
              </p>
            </Card>
            <p className="mt-6 text-center text-sm text-muted-foreground">
              <Sparkles className="mr-1 inline size-4 text-primary" aria-hidden />
              Just exploring? The demo doesn’t need an account.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
