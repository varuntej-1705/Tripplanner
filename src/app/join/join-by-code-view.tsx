"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, KeyRound, ScanLine, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { JoinQrScannerDialog } from "@/components/join-qr-scanner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldHint, Input, Label } from "@/components/ui/input";
import type { JoinByCodeResult } from "@/lib/data/types";
import { useAction, useBackend, useMe } from "@/lib/hooks/provider";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/join-code";

export function JoinByCodeView({ initialCode = "" }: { initialCode?: string }) {
  const backend = useBackend();
  const { data: me, isPending: mePending } = useMe();
  const [code, setCode] = React.useState(() => normalizeJoinCode(initialCode));
  const [scanOpen, setScanOpen] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<JoinByCodeResult | null>(null);

  const joinAction = useAction((c: string) => backend.requestJoinByCode(c), {
    invalidate: true,
    onSuccess: (res) => {
      setResult(res);
      setFormError(null);
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeJoinCode(code);
    if (!isValidJoinCode(cleaned)) {
      setFormError("Enter the 8-character code shared by the trip admin (letters and digits 2–9).");
      return;
    }
    setFormError(null);
    await joinAction.run(cleaned);
  };

  const nextPath = code ? `/join/${encodeURIComponent(normalizeJoinCode(code))}` : "/join";

  return (
    <div className="min-h-dvh">
      <AppHeader />

      <main id="main" className="mx-auto flex w-full max-w-lg flex-col px-4 py-10 sm:px-6 lg:py-16">
        <div className="mb-4 flex items-center justify-between gap-2">
          <p className="eyebrow text-primary">Join a trip room</p>
        </div>

        <Card padding="lg" className="space-y-6">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-line bg-sky text-sky-foreground shadow-hard-xs">
              <KeyRound className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">
                Join with code
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Enter the 8-character invite code from the trip admin. Your request goes straight to them for approval.
              </p>
            </div>
          </div>

          {mePending ? (
            <div className="flex justify-center py-6">
              <Spinner label="Checking your account" />
            </div>
          ) : !me ? (
            <div className="space-y-4">
              <InlineAlert tone="info" title="Sign in first">
                Log in to send a join request so the admin knows who is asking to join.
              </InlineAlert>
              <Button asChild size="lg" className="w-full">
                <Link href={`/login?next=${encodeURIComponent(nextPath)}`}>
                  Sign in to continue <ArrowRight aria-hidden />
                </Link>
              </Button>
            </div>
          ) : result ? (
            <div className="space-y-4 rounded-xl border-2 border-line bg-lime/20 p-5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden />
                <div>
                  <h2 className="font-bold leading-snug">
                    {result.status === "already_member"
                      ? `You’re already in ${result.tripName}`
                      : `Request sent for ${result.tripName}`}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {result.status === "already_member"
                      ? `${result.destinationName} is already on your trips list.`
                      : `Waiting for the trip admin to approve your request for ${result.destinationName}.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {result.status === "already_member" ? (
                  <Button asChild>
                    <Link href={`/trips/${result.tripId}`}>
                      Open trip <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                ) : (
                  <Button asChild>
                    <Link href="/trips">
                      Back to my trips <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setResult(null);
                    setCode("");
                  }}
                >
                  Enter another code
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="join-code-input">8-character trip code</Label>
                <Input
                  id="join-code-input"
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeJoinCode(e.target.value));
                    setFormError(null);
                    joinAction.reset();
                  }}
                  placeholder="ABCD2345"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={9}
                  className="h-14 text-center font-mono text-2xl font-bold uppercase tracking-[0.22em]"
                  aria-invalid={!!(formError || joinAction.error) || undefined}
                />
                <FieldHint>
                  Signed in as <strong className="font-semibold text-foreground">{me.displayName}</strong>. Codes don’t use 0, O, 1, or I.
                </FieldHint>
              </div>

              {formError ? (
                <InlineAlert tone="error" title="Check the code">
                  {formError}
                </InlineAlert>
              ) : joinAction.error ? (
                <InlineAlert tone="error" title="Couldn’t join">
                  {joinAction.error}
                </InlineAlert>
              ) : null}

              <Button type="submit" size="lg" className="w-full" disabled={joinAction.pending}>
                {joinAction.pending ? <Spinner className="size-4" /> : <ShieldCheck aria-hidden />}
                {joinAction.pending ? "Checking code…" : "Request to join"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={() => setScanOpen(true)}
              >
                <ScanLine aria-hidden /> Scan QR code
              </Button>
            </form>
          )}
        </Card>

        <JoinQrScannerDialog
          open={scanOpen}
          onOpenChange={setScanOpen}
          onScanned={(scannedCode) => {
            setCode(scannedCode);
            setFormError(null);
            joinAction.reset();
            toast.success(`Scanned code ${scannedCode}`);
            void joinAction.run(scannedCode);
          }}
        />

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Starting something new?{" "}
          <Link href="/trips/new" className="font-semibold text-primary underline underline-offset-4 hover:opacity-80">
            Create a trip instead
          </Link>
        </p>

        <p className="mt-2 text-center text-xs text-muted-foreground">
          Repeated wrong attempts are temporarily rate-limited to keep trip rooms private.
        </p>
      </main>
    </div>
  );
}
