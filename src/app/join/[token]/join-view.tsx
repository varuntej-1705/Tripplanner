"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, LinkIcon, MapPin, ShieldAlert, UserPlus, Users } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { SampleRibbon, Stamp } from "@/components/brand";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { JoinByCodeView } from "@/app/join/join-by-code-view";
import { useAction, useBackend, useInvitePreview, useMe } from "@/lib/hooks/provider";
import { formatDateRange } from "@/lib/domain/time";
import { isValidJoinCode } from "@/lib/join-code";

export function JoinView() {
  const params = useParams<{ token: string }>();
  const token = typeof params.token === "string" ? params.token : Array.isArray(params.token) ? params.token[0] : "";
  if (isValidJoinCode(token)) {
    return <JoinByCodeView initialCode={token} />;
  }
  return <LegacyTokenJoinView token={token} />;
}

function LegacyTokenJoinView({ token }: { token: string }) {
  const router = useRouter();
  const backend = useBackend();
  const { data: me, isPending: mePending } = useMe();
  const preview = useInvitePreview(token);

  const accept = useAction((t: string) => backend.acceptInvite(t), {
    success: "You’re in! Welcome to the trip.",
    onSuccess: (result) => router.push(`/trips/${result.tripId}/today`),
  });

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto flex w-full max-w-xl flex-col px-4 py-10 sm:px-6 lg:py-16">
        {preview.isPending ? (
          <Card className="space-y-4" aria-busy="true">
            <span className="sr-only">Checking your invite…</span>
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-12 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-12 w-full" />
          </Card>
        ) : preview.isError ? (
          <ErrorState title="Couldn’t check the invite" description="Check your connection and try again." onRetry={() => void preview.refetch()} />
        ) : !preview.data ? (
          <Card className="text-center" padding="lg">
            <div className="mx-auto flex size-14 rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-destructive text-destructive-foreground shadow-hard-sm">
              <ShieldAlert className="size-6" aria-hidden />
            </div>
            <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">This invite link isn’t usable</h1>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              It may have expired, been revoked by a planner, reached its maximum number of uses, or simply be mistyped. Ask the person who invited you to send a fresh link.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button asChild variant="outline">
                <Link href="/">Back to the start</Link>
              </Button>
              <Button asChild>
                <Link href="/trips">Go to my trips</Link>
              </Button>
            </div>
          </Card>
        ) : (
          <>
            <SampleRibbon className="mb-4 self-start" label="Sample invite" />
            <Card className="overflow-hidden" padding="none">
              <div className="relative overflow-hidden border-b-2 border-line bg-lime px-6 py-6 text-lime-foreground">
                <div aria-hidden className="halftone-soft absolute inset-0 opacity-30" />
                <p className="eyebrow relative flex items-center gap-1.5">
                  <LinkIcon className="size-4" aria-hidden /> You’ve been invited
                </p>
                <h1 className="relative mt-2 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">{preview.data.tripName}</h1>
                <p className="relative mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm font-semibold">
                  <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" aria-hidden /> {preview.data.destinationName}</span>
                  <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden /> {formatDateRange(preview.data.startDate, preview.data.endDate)}</span>
                </p>
              </div>
              <div className="space-y-5 p-6">
                <div className="flex items-center gap-3">
                  <Avatar name={preview.data.inviterName} size="lg" />
                  <div>
                    <p className="text-sm leading-relaxed">
                      <strong className="font-bold">{preview.data.inviterName}</strong> invited you to plan together.
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <Users className="size-3.5" aria-hidden /> {preview.data.memberCount} {preview.data.memberCount === 1 ? "traveller" : "travellers"} so far
                    </p>
                  </div>
                </div>

                {mePending ? (
                  <div className="flex justify-center py-2"><Spinner label="Checking who you are" /></div>
                ) : preview.data.alreadyMember ? (
                  <InlineAlert tone="success" title={`You’re already on this trip${me ? `, ${me.displayName.split(" ")[0]}` : ""}`}>
                    <Button asChild className="mt-2">
                      <Link href="/trips">
                        Open your trips <ArrowRight aria-hidden />
                      </Link>
                    </Button>
                  </InlineAlert>
                ) : !me ? (
                  <div className="space-y-3">
                    <InlineAlert tone="info" title="Pick who you are first">
                      Invites are tied to a traveller, so sign in (or choose a sample identity) before joining.
                    </InlineAlert>
                    <Button asChild className="w-full">
                      <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`}>
                        Sign in to join <ArrowRight aria-hidden />
                      </Link>
                    </Button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void accept.run(token);
                    }}
                    className="space-y-3"
                  >
                    <p className="text-sm text-muted-foreground">
                      You’ll join as <strong className="font-semibold text-foreground">{me.displayName}</strong>. You can suggest ideas, vote, split costs and vote on Plan Bs right away.
                    </p>
                    {accept.error ? <InlineAlert tone="error" title="Couldn’t join">{accept.error}</InlineAlert> : null}
                    <Button type="submit" size="lg" className="w-full text-base" disabled={accept.pending}>
                      <UserPlus aria-hidden /> {accept.pending ? "Joining…" : `Join as ${me.displayName.split(" ")[0]}`}
                    </Button>
                  </form>
                )}
                <div className="flex justify-center">
                  <Stamp tone="cobalt">Invites expire · ask for a new one anytime</Stamp>
                </div>
              </div>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
