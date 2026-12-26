"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, Check, Compass, KeyRound, Lightbulb, MapPin, Plus, Route, X } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, ErrorState, InlineAlert } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { useAction, useBackend, useFriendsDirectory, useMe, useOnline, useProfiles, useTrips } from "@/lib/hooks/provider";
import { coverOf, tripPhase } from "@/lib/cover";
import { formatDateRange } from "@/lib/domain/time";
import { ROLE_LABELS, type TripSummary } from "@/lib/data/types";
import { cn } from "@/lib/utils";

function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function TripsView() {
  const backend = useBackend();
  const router = useRouter();
  const online = useOnline();
  const { data: me, isPending: mePending } = useMe();
  const { data: profiles } = useProfiles();
  const tripsQuery = useTrips();
  const directoryQuery = useFriendsDirectory(!!me);
  const [now, setNow] = React.useState<Date | null>(null);

  const respondInvite = useAction(
    (id: string, action: "accept" | "decline") => backend.respondTripInvitation(id, action),
    {
      success: (_r, _id, action) => (action === "accept" ? "Joined trip!" : "Invitation declined"),
      invalidate: true,
      onSuccess: (res, _id, action) => {
        if (action === "accept" && res?.tripId) router.push(`/trips/${res.tripId}`);
      },
    },
  );

  React.useEffect(() => {
    // Defer the first tick a frame so the greeting appears after hydration without a mismatch.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);

  const trips = tripsQuery.data ?? [];
  const pendingInvitations = directoryQuery.data?.incomingInvitations ?? [];
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  return (
    <div className="min-h-dvh">
      <AppHeader>
        <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
          <Link href="/join">
            <KeyRound aria-hidden /> Join trip
          </Link>
        </Button>
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link href="/trips/new">
            <Plus aria-hidden /> Create trip
          </Link>
        </Button>
      </AppHeader>

      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        {mePending ? (
          <TripsSkeleton />
        ) : !me ? (
          <Card className="mx-auto max-w-lg text-center" padding="lg">
            <div className="mx-auto flex size-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-sm">
              <Compass className="size-6" aria-hidden />
            </div>
            <h1 className="mt-4 font-display text-3xl uppercase leading-none tracking-wide">Sign in to see your trips</h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Sign in to view your trips, create a room, or join friends with an invite code.
            </p>
            <Button asChild className="mt-5">
              <Link href="/login?next=/trips">Sign in <ArrowRight aria-hidden /></Link>
            </Button>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  {now ? `${greeting(now)}, ${me.displayName.split(" ")[0]}` : `Hello, ${me.displayName.split(" ")[0]}`}
                </p>
                <h1 className="mt-1 font-sans text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                  Where are we heading next?
                </h1>
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Link
                href="/trips/new"
                className="group flex items-center justify-between gap-4 rounded-3xl bg-primary p-5 text-primary-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5 sm:p-6"
              >
                <div className="flex items-center gap-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#17171d]/10">
                    <Plus className="size-5" strokeWidth={2.5} aria-hidden />
                  </span>
                  <div>
                    <p className="text-lg font-bold leading-tight">Create a trip</p>
                    <p className="mt-0.5 text-sm opacity-80">Get an instant invite code & link</p>
                  </div>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#17171d] transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </Link>

              <Link
                href="/join"
                className="group flex items-center justify-between gap-4 rounded-3xl bg-sun p-5 text-sun-foreground shadow-hard-sm transition-transform duration-150 hover:-translate-y-0.5 sm:p-6"
              >
                <div className="flex items-center gap-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#17171d]/10">
                    <KeyRound className="size-5" strokeWidth={2.2} aria-hidden />
                  </span>
                  <div>
                    <p className="text-lg font-bold leading-tight">Join a trip</p>
                    <p className="mt-0.5 text-sm opacity-80">Enter an 8-character invite code</p>
                  </div>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white text-[#17171d] transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="size-4" aria-hidden />
                </span>
              </Link>
            </div>

            {!online ? (
              <InlineAlert tone="warning" className="mt-5" title="You’re offline">
                Showing the trips saved in this browser. New trips and changes need a connection.
              </InlineAlert>
            ) : null}

            {pendingInvitations.length > 0 ? (
              <section className="mt-6 space-y-2.5" aria-label="Pending trip invitations">
                <p className="eyebrow text-primary">Trip invitations ({pendingInvitations.length})</p>
                <ul className="space-y-2">
                  {pendingInvitations.map((inv) => (
                    <li key={inv.id}>
                      <Card className="flex flex-wrap items-center gap-3 bg-lime/15">
                        <Avatar name={inv.inviterName} tone={inv.inviterAccent} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-extrabold leading-tight">{inv.tripName}</p>
                          <p className="text-xs text-muted-foreground">
                            {inv.inviterName} invited you · {inv.destinationName} · {formatDateRange(inv.startDate, inv.endDate)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="lime"
                            disabled={respondInvite.pending}
                            onClick={() => void respondInvite.run(inv.id, "accept")}
                          >
                            <Check aria-hidden /> Join
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={respondInvite.pending}
                            onClick={() => void respondInvite.run(inv.id, "decline")}
                          >
                            <X aria-hidden /> Decline
                          </Button>
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {tripsQuery.isPending ? (
              <TripsSkeleton />
            ) : tripsQuery.isError ? (
              <ErrorState
                className="mt-8"
                title="Couldn’t load your trips"
                description={tripsQuery.error instanceof Error ? tripsQuery.error.message : undefined}
                onRetry={() => void tripsQuery.refetch()}
              />
            ) : trips.length === 0 ? (
              <EmptyState
                className="mt-8"
                icon={<Route aria-hidden />}
                title="No trips yet"
                description="Start a trip, invite your people with a link, and let the group build the plan together."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button asChild>
                      <Link href="/trips/new"><Plus aria-hidden /> Start your first trip</Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link href="/join"><KeyRound aria-hidden /> Join with code</Link>
                    </Button>
                  </div>
                }
              />
            ) : (
              <ul className="mt-8 grid gap-6 md:grid-cols-2">
                {trips.map((summary, i) => (
                  <li key={summary.trip.id}>
                    <TripCard summary={summary} now={now} profileById={profileById} tilt={i % 2 === 0 ? "md:-rotate-[0.5deg]" : "md:rotate-[0.5deg]"} />
                  </li>
                ))}
                <li>
                  <Link
                    href="/trips/new"
                    className="flex h-full min-h-44 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line/50 bg-muted/30 p-6 text-center transition-colors hover:border-line hover:bg-muted/60 focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    <span className="flex size-12 items-center justify-center rounded-2xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
                      <Plus className="size-5" aria-hidden />
                    </span>
                    <span className="font-display text-2xl uppercase tracking-wide">Start another trip</span>
                    <span className="max-w-xs text-sm text-muted-foreground">Somewhere new, with its own rooms, votes, budget and Plan Bs.</span>
                  </Link>
                </li>
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function TripCard({
  summary,
  now,
  profileById,
  tilt,
}: {
  summary: TripSummary;
  now: Date | null;
  profileById: Map<string, { displayName: string; accent: string }>;
  tilt: string;
}) {
  const { trip } = summary;
  const cover = coverOf(trip.cover);
  const phase = tripPhase(trip, now ?? new Date());
  const cta =
    phase.key === "ended" ? "Open the recap" : phase.key === "active" ? "Open today’s plan" : phase.key === "archived" ? "Open trip" : "Open the plan";
  return (
    <Link
      href={`/trips/${trip.id}`}
      className={cn(
        "group block h-full rounded-2xl border-2 border-line bg-card text-card-foreground shadow-hard transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-hard-lg focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-ring",
        tilt,
      )}
      aria-label={`${trip.name}, ${phase.label}. ${cta}`}
    >
      <div className={cn("relative overflow-hidden rounded-t-[14px] border-b-2 border-line px-5 pb-5 pt-4", cover.bg, cover.fg)}>
        <div aria-hidden className="halftone-soft absolute inset-0 opacity-30" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow opacity-80">{formatDateRange(trip.startDate, trip.endDate)}</p>
            <h2 className="mt-1.5 font-display text-3xl uppercase leading-[0.92] tracking-wide text-balance sm:text-4xl">{trip.name}</h2>
            <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold">
              <MapPin className="size-4 shrink-0" aria-hidden /> {trip.destinationName}
            </p>
          </div>
          <span className="flex flex-col items-end gap-2">
            <span className="rounded-full border-2 border-line bg-card px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground shadow-hard-xs">
              {ROLE_LABELS[summary.role]}
            </span>
            <span
              className={cn(
                "rounded-full border-2 border-line px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-foreground shadow-hard-xs",
                phase.key === "active" ? "bg-sun" : phase.key === "ended" ? "bg-lime" : "bg-card",
              )}
            >
              {phase.short}
            </span>
          </span>
        </div>
      </div>

      <div className="relative p-5">
        <span aria-hidden className="absolute -top-2 left-6 flex gap-1">
          {Array.from({ length: 5 }).map((_, i) => (
            <span key={i} className="size-4 rounded-full border-2 border-line bg-card" />
          ))}
        </span>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex -space-x-2">
            {summary.memberNames.slice(0, 5).map((name, idx) => (
              <Avatar
                key={name + idx}
                name={name}
                tone={Array.from(profileById.values()).find((p) => p.displayName === name)?.accent}
                size="sm"
                className="ring-2 ring-card"
              />
            ))}
          </div>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {summary.memberCount} travellers · {summary.itemCount} stops · {summary.openIdeas} open {summary.openIdeas === 1 ? "idea" : "ideas"}
          </span>
        </div>

        {summary.nextUp ? (
          <p className="mt-4 flex items-start gap-2 rounded-xl border-2 border-line/15 bg-muted/50 px-3 py-2.5 text-sm">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="eyebrow block text-muted-foreground">{phase.key === "active" ? "Up first today" : "Starts with"}</span>
              <span className="mt-0.5 block font-semibold leading-snug">{summary.nextUp}</span>
            </span>
          </p>
        ) : (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Lightbulb className="size-4" aria-hidden /> No stops planned yet — add the first one.
          </p>
        )}

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {phase.key === "active" ? phase.label : trip.status === "planning" ? "In planning" : trip.status === "recap" ? "Recap mode" : phase.label}
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-secondary underline decoration-2 underline-offset-4 group-hover:text-primary">
            {cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </div>
      </div>
    </Link>
  );
}

function TripsSkeleton() {
  return (
    <div className="mt-8" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading your trips…</span>
      <div className="grid gap-6 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard">
            <Skeleton className="h-36 rounded-none border-0 border-b-2" />
            <div className="space-y-3 p-5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-5 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
