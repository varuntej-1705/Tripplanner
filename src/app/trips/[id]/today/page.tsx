"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  CloudRain,
  ExternalLink,
  MapPin,
  ReceiptText,
  Shuffle,
  Vote,
  WifiOff,
} from "lucide-react";
import { CheckInControl } from "@/components/trip/fun/travel-passport";
import { MiniTravellersSlot } from "@/components/trip/widgets/mini-travellers-slot";
import { loadChatSnapshot, type ChatMessage } from "@/lib/chat-store";
import { Pin } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Spinner } from "@/components/ui/feedback";
import { computeBalances, formatMoney } from "@/lib/domain/money";
import { computeMemberWarnings } from "@/lib/domain/energy";
import { placePoint } from "@/lib/domain/schedule";
import {
  diffDays,
  formatDayDate,
  formatDuration,
  formatLongDate,
  formatTimeMinutes,
  formatTimeRange,
  nowMinutesInTimezone,
  todayInTimezone,
} from "@/lib/domain/time";
import { isWetCode } from "@/lib/domain/weather";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { saveTodaySnapshot } from "@/lib/offline/snapshot";
import type { Day, Place } from "@/lib/data/types";
import type { ScheduleStop } from "@/lib/domain/schedule";
import { cn } from "@/lib/utils";

function directionsUrl(title: string, place: Place | undefined): string {
  const pt = placePoint(place);
  if (pt) {
    return `https://www.google.com/maps/dir/?api=1&destination=${pt.lat},${pt.lng}&travelmode=walking`;
  }
  const q = encodeURIComponent(place?.address ?? `${title}${place?.name ? ", " + place.name : ""}`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

function useNow(intervalMs = 20_000): Date {
  const [now, setNow] = React.useState<Date>(() => new Date());
  React.useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs]);
  return now;
}

export default function TodayPage() {
  const { bundle, tripId, me } = useTrip();
  const online = useOnline();
  const { trip, days } = bundle;
  const now = useNow(20_000);

  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const today = todayInTimezone(trip.timezone, now);
  const nowMin = nowMinutesInTimezone(trip.timezone, now);
  const clock = formatTimeMinutes(nowMin);
  const dayIndex = sortedDays.findIndex((d) => d.date === today);
  const day: Day | undefined = dayIndex >= 0 ? sortedDays[dayIndex] : undefined;
  const city = trip.destinationName.split(",")[0];

  // Keep an offline snapshot of today's plan on this device while online.
  React.useEffect(() => {
    if (!online) return;
    const timer = window.setTimeout(() => {
      void saveTodaySnapshot(tripId, me.id, bundle).catch(() => {
        /* ignore private-mode storage errors */
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [online, tripId, me.id, bundle]);

  if (!day) {
    const startsIn = diffDays(today, trip.startDate);
    const endsAgo = diffDays(trip.endDate, today);
    const before = today < trip.startDate;
    return (
      <TodayOverview
        heading={before ? `${Math.max(1, startsIn)} ${startsIn === 1 ? "day" : "days"} until ${city}` : `${city} has wrapped`}
        subheading={`${formatDayDate(trip.startDate)} – ${formatDayDate(trip.endDate)}${!before ? ` · ended ${Math.max(1, endsAgo)} ${endsAgo === 1 ? "day" : "days"} ago` : ""}`}
        before={before}
        online={online}
      />
    );
  }

  return (
    <TodayLive
      day={day}
      dayNo={dayIndex + 1}
      totalDays={sortedDays.length}
      nowMin={nowMin}
      clock={clock}
      online={online}
    />
  );
}

function TodayOverview({
  heading,
  subheading,
  before,
  online,
}: {
  heading: string;
  subheading: string;
  before: boolean;
  online: boolean;
}) {
  const { bundle, tripId, me, roster } = useTrip();
  const { trip, days, items, expenses, expenseParticipants, settlements, proposals, suggestions } = bundle;

  const firstStop = React.useMemo(() => {
    const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
    for (const d of sorted) {
      const stop = items
        .filter((i) => i.dayId === d.id && i.status === "confirmed")
        .sort((a, b) => a.position - b.position)[0];
      if (stop) return { day: d, dayNo: sorted.indexOf(d) + 1, item: stop };
    }
    return null;
  }, [days, items]);

  const memberIds = roster.map((r) => r.profile.id);
  const myNet = React.useMemo(() => {
    const balances = computeBalances(memberIds, expenses, expenseParticipants, settlements);
    return balances.find((b) => b.userId === me.id)?.netMinor ?? 0;
  }, [memberIds, expenses, expenseParticipants, settlements, me.id]);

  const openPlanB = proposals.filter((p) => p.status === "open" && p.dayId).length;
  const openIdeas = suggestions.filter((s) => s.status === "open").length;
  const pendingVotes = openPlanB + openIdeas;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">{subheading}</p>
          <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight text-foreground">
            {heading}
          </h1>
        </div>
        {!online ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-muted-foreground">
            <WifiOff className="size-3.5" aria-hidden /> Offline
          </span>
        ) : null}
      </div>

      {/* Mini Travellers — hidden by each traveller if they don't want it */}
      <MiniTravellersSlot />

      {/* 1. Next stop (first planned stop when before the trip) */}
      {before ? (
        firstStop ? (
          <Card className="p-5">
            <p className="font-mono text-xs text-muted-foreground">
              First stop · Day {firstStop.dayNo} ({formatDayDate(firstStop.day.date)})
            </p>
            <p className="mt-1.5 font-sans text-base font-semibold text-foreground">
              {firstStop.item.title}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatDuration(firstStop.item.durationMinutes)}
              {firstStop.item.fixedStartTime ? ` · Fixed ${firstStop.item.fixedStartTime}` : ""}
            </p>
          </Card>
        ) : (
          <EmptyState
            icon={<CalendarDays aria-hidden />}
            title="No stops planned yet"
            description="Add your first stop to shape the trip schedule."
            action={
              <Button asChild>
                <Link href={`/trips/${tripId}`}>Open plan</Link>
              </Button>
            }
          />
        )
      ) : null}

      {/* 2. Amount owed */}
      <MoneyCard tripId={tripId} myNet={myNet} currency={trip.currency} />

      {/* 3. Pending votes */}
      {pendingVotes > 0 ? (
        <VotesCard tripId={tripId} openPlanB={openPlanB} openIdeas={openIdeas} />
      ) : null}

      {/* Single primary action */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <Button asChild className="flex-1 sm:flex-none">
          <Link href={before ? `/trips/${tripId}` : `/trips/${tripId}/trip?tab=recap`}>
            {before ? "Open plan" : "View recap"} <ArrowRight aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
          <Link href={`/trips/${tripId}/plan-b`}>
            <Shuffle className="size-4" aria-hidden /> Change plan
          </Link>
        </Button>
      </div>
    </div>
  );
}

function TodayLive({
  day,
  dayNo,
  totalDays,
  nowMin,
  clock,
  online,
}: {
  day: Day;
  dayNo: number;
  totalDays: number;
  nowMin: number;
  clock: string;
  online: boolean;
}) {
  const { bundle, tripId, me, roster, schedules, energyByDay, weatherByDayId, myPace, placeById } = useTrip();
  const { trip, expenses, expenseParticipants, settlements, proposals, suggestions, participants } = bundle;
  const backend = useBackend();
  const [expanded, setExpanded] = React.useState(false);
  const [pinnedMsgs, setPinnedMsgs] = React.useState<ChatMessage[]>([]);

  React.useEffect(() => {
    let cancelled = false;
    const sync = () => {
      void loadChatSnapshot({ tripId, isSample: bundle.isSample, userId: me.id, limit: 15 })
        .then((snap) => {
          if (!cancelled) setPinnedMsgs(snap.pinned.slice(0, 3));
        })
        .catch(() => undefined);
    };
    const timer = window.setTimeout(sync, 100);
    window.addEventListener("quorum-chat-updated", sync);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("quorum-chat-updated", sync);
    };
  }, [tripId, bundle.isSample, me.id]);

  const schedule = schedules[day.id];
  const stops = React.useMemo(() => schedule?.stops ?? [], [schedule]);
  const energy = energyByDay[day.id];
  const weather = weatherByDayId[day.id];

  const current = stops.find((s) => nowMin >= s.startMin && nowMin < s.endMin) ?? null;
  const next = React.useMemo(() => {
    if (current) {
      const idx = stops.findIndex((s) => s.item.id === current.item.id);
      return stops.slice(idx + 1).find((s) => s.startMin > nowMin) ?? null;
    }
    return stops.find((s) => s.startMin > nowMin) ?? null;
  }, [stops, current, nowMin]);

  const featuredStop: ScheduleStop | null = current ?? next ?? null;
  const completedIds = React.useMemo(
    () => new Set((bundle.completions ?? []).map((c) => c.itemId)),
    [bundle.completions],
  );
  const doneCount = stops.filter((s) => completedIds.has(s.item.id)).length;
  const allDone = stops.length > 0 && doneCount === stops.length;
  const featuredDone = featuredStop ? completedIds.has(featuredStop.item.id) : false;

  const completeFeatured = useAction(
    (next: boolean) => {
      if (!featuredStop) return Promise.resolve();
      return backend.setItemCompleted(featuredStop.item.id, next);
    },
    {
      success: (_, next) =>
        next && featuredStop ? `“${featuredStop.item.title}” marked done` : "Stop reopened",
    },
  );

  // One highest-priority alert (only shown when there IS a problem)
  const alert = React.useMemo(() => {
    const conflict = stops.find((s) => s.conflict);
    if (conflict) {
      return {
        title: `${conflict.item.title} runs past its fixed time`,
        detail: `Arriving about ${conflict.conflictMinutes} min late.`,
        href: `/trips/${tripId}/plan-b?trigger=delay&day=${day.id}`,
      };
    }
    if (day.delayMinutes > 0) {
      return {
        title: `Today is running ${formatDuration(day.delayMinutes)} behind`,
        detail: "Flexible stops have shifted later.",
        href: `/trips/${tripId}/plan-b?trigger=delay&day=${day.id}`,
      };
    }
    if (weather && isWetCode(weather.code) && weather.precipProbMax >= 55) {
      return {
        title: `Rain likely today (${weather.precipProbMax}%)`,
        detail: `${Math.round(weather.tMinC)}–${Math.round(weather.tMaxC)} °C · Consider indoor swaps.`,
        href: `/trips/${tripId}/plan-b?trigger=weather&day=${day.id}`,
      };
    }
    const warnings = schedule && energy ? computeMemberWarnings(energy, schedule, myPace, day) : [];
    if (warnings.length > 0) {
      return {
        title: warnings[0].message,
        detail: warnings[0].fix,
        href: `/trips/${tripId}/plan-b?trigger=energy&day=${day.id}`,
      };
    }
    return null;
  }, [stops, day, weather, schedule, energy, myPace, tripId]);

  const memberIds = roster.map((r) => r.profile.id);
  const myNet = React.useMemo(() => {
    const balances = computeBalances(memberIds, expenses, expenseParticipants, settlements);
    return balances.find((b) => b.userId === me.id)?.netMinor ?? 0;
  }, [memberIds, expenses, expenseParticipants, settlements, me.id]);

  const openPlanB = proposals.filter((p) => p.status === "open" && p.dayId).length;
  const openIdeas = suggestions.filter((s) => s.status === "open").length;
  const pendingVotes = openPlanB + openIdeas;

  const toggleParticipation = useAction(
    (itemId: string, status: "in" | "out") => backend.setParticipation(itemId, status),
    { invalidate: true },
  );

  const featuredPlace = featuredStop?.item.placeId ? placeById.get(featuredStop.item.placeId) : undefined;
  const myStatus = featuredStop
    ? (participants.find((p) => p.itemId === featuredStop.item.id && p.userId === me.id)?.status ?? "in")
    : "in";

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Compact heading */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">
            Day {dayNo} of {totalDays} · {formatLongDate(day.date)} · {clock}
          </p>
          <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight text-foreground">
            {day.title || "Today"}
          </h1>
        </div>
        {!online ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-muted-foreground">
            <WifiOff className="size-3.5" aria-hidden /> Offline
          </span>
        ) : null}
      </div>

      {/* Mini Travellers — hidden by each traveller if they don't want it */}
      <MiniTravellersSlot />

      {/* 1. Next stop (tap to expand details) */}
      {featuredStop ? (
        <Card className="overflow-hidden p-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="flex w-full items-start justify-between gap-3 p-5 text-left transition-colors hover:bg-muted/25"
          >
            <div className="min-w-0">
              <p className="font-mono text-xs text-primary">
                {current ? "Happening now" : "Next stop"} · {formatTimeRange(featuredStop.startMin, featuredStop.endMin)}
              </p>
              <p
                className={cn(
                  "mt-1.5 font-sans text-base font-semibold leading-snug",
                  featuredDone ? "text-muted-foreground line-through decoration-line" : "text-foreground",
                )}
              >
                {featuredStop.item.title}
              </p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {current
                  ? `${formatDuration(Math.max(0, featuredStop.endMin - nowMin))} left`
                  : `In ${formatDuration(Math.max(0, featuredStop.startMin - nowMin))}`}
                {" · "}
                {doneCount}/{stops.length} done
                {featuredDone ? " · Done" : ""}
              </p>
            </div>
            <ChevronDown
              className={cn("mt-1 size-5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
              aria-hidden
            />
          </button>

          {expanded ? (
            <div className="space-y-4 border-t border-line/50 px-5 py-4">
              {featuredPlace?.address ? (
                <p className="flex items-start gap-2 text-sm text-muted-foreground">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{featuredPlace.address}</span>
                </p>
              ) : null}
              {featuredStop.item.notes ? (
                <p className="text-sm leading-relaxed text-muted-foreground">{featuredStop.item.notes}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={featuredDone ? "outline" : "default"}
                  disabled={completeFeatured.pending}
                  onClick={() => void completeFeatured.run(!featuredDone)}
                >
                  {completeFeatured.pending ? (
                    <Spinner className="size-4" />
                  ) : (
                    <Check className={cn("size-4", featuredDone && "text-primary")} aria-hidden />
                  )}
                  {featuredDone ? "Done · Undo" : "Mark stop done"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={myStatus === "in" ? "default" : "outline"}
                  disabled={toggleParticipation.pending}
                  onClick={() => void toggleParticipation.run(featuredStop.item.id, myStatus === "in" ? "out" : "in")}
                >
                  {myStatus === "in" ? <Check className="size-4" aria-hidden /> : null}
                  {myStatus === "in" ? "I’m in" : "I’m out"}
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={directionsUrl(featuredStop.item.title, featuredPlace)} target="_blank" rel="noreferrer">
                    Directions <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                </Button>
              </div>
              <div className="border-t border-line/40 pt-3">
                <CheckInControl item={featuredStop.item} place={featuredPlace} />
              </div>
            </div>
          ) : null}
        </Card>
      ) : stops.length > 0 ? (
        <Card className="p-5">
          <p className="font-mono text-xs text-primary">{allDone ? "All done" : "Wrapped for today"}</p>
          <p className="mt-1 font-sans text-base font-semibold text-foreground">
            {allDone
              ? `All ${stops.length} stops finished today`
              : `${doneCount} of ${stops.length} stops marked done`}
          </p>
          {!allDone ? (
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link href={`/trips/${tripId}`}>Mark remaining stops</Link>
            </Button>
          ) : null}
        </Card>
      ) : (
        <EmptyState
          icon={<Clock aria-hidden />}
          title="Nothing scheduled today"
          description="Enjoy a free day or add a stop on your plan."
          action={
            <Button asChild>
              <Link href={`/trips/${tripId}`}>Open plan</Link>
            </Button>
          }
        />
      )}

      {/* 2. One alert + conditional Plan B card */}
      {alert ? (
        <Card className="border-primary/40 bg-primary/5 p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              {alert.title.toLowerCase().includes("rain") ? (
                <CloudRain className="size-4" aria-hidden />
              ) : (
                <AlertTriangle className="size-4" aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">{alert.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{alert.detail}</p>
              <Link
                href={alert.href}
                className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                Review Plan B <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        </Card>
      ) : null}

      {/* 3. Amount owed */}
      <MoneyCard tripId={tripId} myNet={myNet} currency={trip.currency} />

      {/* 4. Pending votes */}
      {pendingVotes > 0 ? (
        <VotesCard tripId={tripId} openPlanB={openPlanB} openIdeas={openIdeas} />
      ) : null}

      {/* Pinned chat announcements (shown when admin pins up to 3 messages) */}
      {pinnedMsgs.length > 0 ? (
        <Link href={`/trips/${tripId}/chat`} className="block">
          <Card className="space-y-1.5 border-primary/35 bg-primary/5 px-4 py-3 transition-colors hover:bg-primary/10">
            <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-primary">
              <Pin className="size-3.5" aria-hidden /> Pinned from chat
            </p>
            {pinnedMsgs.map((pm) => (
              <p key={pm.id} className="truncate text-xs text-foreground">
                {pm.body || "Shared photo"}
              </p>
            ))}
          </Card>
        </Link>
      ) : null}

      {/* Quiet manual Plan B trigger */}
      <div className="flex items-center justify-between pt-1">
        <Link href={`/trips/${tripId}`} className="text-sm font-medium text-muted-foreground hover:text-foreground">
          See full schedule →
        </Link>
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
          <Link href={`/trips/${tripId}/plan-b`}>
            <Shuffle className="size-4" aria-hidden /> Change plan
          </Link>
        </Button>
      </div>
    </div>
  );
}

function MoneyCard({
  tripId,
  myNet,
  currency,
}: {
  tripId: string;
  myNet: number;
  currency: string;
}) {
  const owes = myNet < -1;
  const owed = myNet > 1;
  return (
    <Link href={`/trips/${tripId}/money`} className="block">
      <Card className="flex items-center justify-between gap-3 p-5 transition-colors hover:bg-muted/30">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <ReceiptText className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">Money</p>
            <p className="mt-0.5 truncate font-sans text-base font-semibold text-foreground">
              {owes
                ? `You owe ${formatMoney(Math.abs(myNet), currency)}`
                : owed
                  ? `You’re owed ${formatMoney(myNet, currency)}`
                  : "All settled up"}
            </p>
          </div>
        </div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Card>
    </Link>
  );
}

function VotesCard({
  tripId,
  openPlanB,
  openIdeas,
}: {
  tripId: string;
  openPlanB: number;
  openIdeas: number;
}) {
  const total = openPlanB + openIdeas;
  const href = openPlanB > 0 ? `/trips/${tripId}/plan-b` : `/trips/${tripId}?view=ideas`;
  const detail =
    openPlanB > 0 && openIdeas > 0
      ? `${openPlanB} plan change · ${openIdeas} ${openIdeas === 1 ? "idea" : "ideas"}`
      : openPlanB > 0
        ? `${openPlanB} plan change to vote on`
        : `${openIdeas} ${openIdeas === 1 ? "idea" : "ideas"} waiting for votes`;

  return (
    <Link href={href} className="block">
      <Card className="flex items-center justify-between gap-3 p-5 transition-colors hover:bg-muted/30">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Vote className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">Pending votes</p>
            <p className="mt-0.5 truncate font-sans text-base font-semibold text-foreground">
              {total} waiting for you
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</p>
          </div>
        </div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Card>
    </Link>
  );
}
