"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Footprints,
  Lock,
  MapPin,
  Navigation,
  PartyPopper,
  Sun,
  Ticket,
  UserMinus,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import {
  BookingIcon,
  EnergyBadge,
  EnergyMeter,
  ItemKindIcon,
  TRAVEL_MODE_ICONS,
  TRAVEL_MODE_LABELS,
  WeatherIcon,
} from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { computeMemberWarnings } from "@/lib/domain/energy";
import { placePoint } from "@/lib/domain/schedule";
import {
  diffDays,
  formatDayDate,
  formatDuration,
  formatInstantTime,
  formatLongDate,
  formatTimeMinutes,
  formatTimeRange,
  nowMinutesInTimezone,
  todayInTimezone,
} from "@/lib/domain/time";
import { isWetCode } from "@/lib/domain/weather";
import { saveTodaySnapshot } from "@/lib/offline/snapshot";
import type { Booking, Day, Place } from "@/lib/data/types";
import type { ScheduleStop as Stop } from "@/lib/domain/schedule";
import { cn } from "@/lib/utils";

function localDateOfInstant(iso: string | null, timezone: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return todayInTimezone(timezone, d);
}

function directionsLinks(item: { title: string }, place: Place | undefined): { google: string; osm: string } {
  const pt = placePoint(place);
  const q = encodeURIComponent(place?.address ?? `${item.title}${place?.name ? ", " + place.name : ""}`);
  if (pt) {
    return {
      google: `https://www.google.com/maps/dir/?api=1&destination=${pt.lat},${pt.lng}&travelmode=walking`,
      osm: `https://www.openstreetmap.org/?mlat=${pt.lat}&mlon=${pt.lng}#map=17/${pt.lat}/${pt.lng}`,
    };
  }
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
    osm: `https://www.openstreetmap.org/search?query=${q}`,
  };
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

  // Keep an offline copy of today's plan on this device while we have a connection.
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!online) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void saveTodaySnapshot(tripId, me.id, bundle)
        .then((ok) => {
          if (!cancelled && ok) setSavedAt(new Date().toISOString());
        })
        .catch(() => {
          /* storage may be unavailable (private mode); the page still works */
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [online, tripId, me.id, bundle]);

  /* ── Before the trip ─────────────────────────────────────────────────── */
  if (!day) {
    const startsIn = diffDays(today, trip.startDate);
    const endsAgo = diffDays(trip.endDate, today);
    const before = today < trip.startDate;
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="text-center">
          <p className="eyebrow text-primary">Today · {formatLongDate(today)}</p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">
            {before ? "Not quite there yet" : "The trip has wrapped"}
          </h1>
        </div>

        <Card className="overflow-hidden text-center" padding="none">
          <div className={cn("halftone border-b-2 border-line px-6 py-8", before ? "bg-sky/60" : "bg-lime/60")}>
            <span className="mx-auto flex size-16 rotate-2 items-center justify-center rounded-2xl border-2 border-line bg-card text-foreground shadow-hard">
              {before ? <CalendarDays className="size-7" aria-hidden /> : <PartyPopper className="size-7" aria-hidden />}
            </span>
            <p className="mt-4 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-foreground/80">
              {formatDayDate(trip.startDate)} → {formatDayDate(trip.endDate)}
            </p>
            <p className="mt-2 font-display text-6xl uppercase leading-none tracking-wide sm:text-7xl">
              {before ? `${Math.max(1, startsIn)} ${startsIn === 1 ? "day" : "days"}` : `${Math.max(1, endsAgo)} ${endsAgo === 1 ? "day" : "days"}`}
            </p>
            <p className="mt-2 text-sm font-semibold text-foreground/80">
              {before ? `until ${city} begins` : `since ${city} ended`}
            </p>
          </div>
          <div className="space-y-4 px-6 py-6">
            <p className="text-sm leading-relaxed text-muted-foreground">
              {before
                ? "Today isn’t one of the trip days, so there’s no live plan to follow yet. Everything you’ve planned is waiting for you in the Plan tab, and this page switches to the live day view automatically on your first day."
                : "Today isn’t one of the trip days. Head to the Recap to relive the route, photos and spending, or back to Plan to look through the days."}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              {before ? (
                <>
                  <Button asChild>
                    <Link href={`/trips/${tripId}`}>
                      Open the plan <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href={`/trips/${tripId}/vault`}>
                      <Ticket aria-hidden /> Check the vault
                    </Link>
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild>
                    <Link href={`/trips/${tripId}/recap`}>
                      See the recap <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href={`/trips/${tripId}`}>Open the plan</Link>
                  </Button>
                </>
              )}
            </div>
            {!online ? (
              <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <WifiOff className="size-3.5" aria-hidden /> Offline
              </p>
            ) : null}
          </div>
        </Card>
      </div>
    );
  }

  /* ── A live trip day ─────────────────────────────────────────────────── */
  return (
    <TodayLive
      day={day}
      dayNo={dayIndex + 1}
      nowMin={nowMin}
      clock={clock}
      online={online}
      savedAt={savedAt}
      sortedDays={sortedDays}
    />
  );
}

function TodayLive({
  day,
  dayNo,
  nowMin,
  clock,
  online,
  savedAt,
  sortedDays,
}: {
  day: Day;
  dayNo: number;
  nowMin: number;
  clock: string;
  online: boolean;
  savedAt: string | null;
  sortedDays: Day[];
}) {
  const { bundle, tripId, schedules, energyByDay, weatherByDayId, weatherSourceLabel, myPace } = useTrip();
  const { trip, bookings } = bundle;
  const city = trip.destinationName.split(",")[0];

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
  const doneCount = stops.filter((s) => s.endMin <= nowMin).length;
  const allDone = stops.length > 0 && doneCount === stops.length;
  const beforeFirst = stops.length > 0 && nowMin < stops[0].startMin;

  const warnings = React.useMemo(
    () => (schedule && energy ? computeMemberWarnings(energy, schedule, myPace, day) : []),
    [energy, schedule, myPace, day],
  );

  const todaysBookings = React.useMemo(() => {
    return bookings
      .filter((b) => localDateOfInstant(b.startsAt, trip.timezone) === day.date || localDateOfInstant(b.endsAt, trip.timezone) === day.date)
      .sort((a, b) => {
        const ta = a.startsAt ? new Date(a.startsAt).getTime() : Number.POSITIVE_INFINITY;
        const tb = b.startsAt ? new Date(b.startsAt).getTime() : Number.POSITIVE_INFINITY;
        return ta - tb;
      });
  }, [bookings, trip.timezone, day.date]);

  const nextDay = sortedDays.find((d) => d.date > day.date);
  const prevDay = [...sortedDays].reverse().find((d) => d.date < day.date);

  return (
    <div className="space-y-6">
      {/* ── Hero ticket ─────────────────────────────────────────────────── */}
      <section className="overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard">
        <div className="grid lg:grid-cols-[1.5fr_1fr]">
          <div className="halftone relative border-b-2 border-line bg-sun px-5 pb-5 pt-5 text-sun-foreground sm:px-7 sm:pb-6 sm:pt-6 lg:border-b-0 lg:border-r-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border-2 border-line bg-foreground px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-lime">
                <Sun className="size-3.5" aria-hidden /> Today · Day {dayNo} of {sortedDays.length}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border-2 border-line bg-card px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-foreground">
                <Clock className="size-3.5" aria-hidden /> {clock} in {city}
              </span>
            </div>
            <h1 className="mt-3 font-display text-4xl uppercase leading-[0.88] tracking-wide sm:text-6xl">{day.title || formatLongDate(day.date)}</h1>
            <p className="mt-2 font-mono text-xs font-bold uppercase tracking-[0.12em] text-sun-foreground/80">
              {formatLongDate(day.date)}
              {day.delayMinutes > 0 ? ` · running ${day.delayMinutes} min behind` : ""}
            </p>

            {/* What's happening right now */}
            <div className="mt-5 rounded-xl border-2 border-line bg-card px-4 py-3 text-foreground shadow-hard-sm">
              {stops.length === 0 ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Nothing is scheduled for today. A free day in {city} — or add a stop from the Plan tab.
                </p>
              ) : current ? (
                <div>
                  <p className="eyebrow text-primary">Happening now</p>
                  <p className="mt-1 text-lg font-extrabold leading-tight">{current.item.title}</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-muted-foreground">
                    {formatTimeRange(current.startMin, current.endMin)} · {formatDuration(Math.max(0, current.endMin - nowMin))} left
                  </p>
                  {next ? (
                    <p className="mt-2 border-t-2 border-dashed border-line/15 pt-2 text-sm leading-snug">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Next up · </span>
                      <strong className="font-bold">{next.item.title}</strong> at {formatTimeMinutes(next.startMin)}
                      {next.travelFromPrev ? ` · ${next.travelFromPrev.minutes} min ${TRAVEL_MODE_LABELS[next.travelFromPrev.mode].toLowerCase()} from here` : ""}
                    </p>
                  ) : (
                    <p className="mt-2 border-t-2 border-dashed border-line/15 pt-2 text-sm leading-snug text-muted-foreground">
                      This is the last stop of the day. {allDone ? "" : "Enjoy the rest of your evening."}
                    </p>
                  )}
                </div>
              ) : allDone ? (
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line bg-lime text-lime-foreground shadow-hard-xs">
                    <PartyPopper className="size-5" aria-hidden />
                  </span>
                  <div>
                    <p className="text-base font-extrabold leading-tight">That’s the day done</p>
                    <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                      All {stops.length} {stops.length === 1 ? "stop is" : "stops are"} wrapped up. {nextDay ? `Day ${dayNo + 1} starts ${formatDayDate(nextDay.date)}.` : "Tomorrow is the journey home — safe travels."}
                    </p>
                  </div>
                </div>
              ) : beforeFirst && stops[0] ? (
                <div>
                  <p className="eyebrow text-primary">Up first</p>
                  <p className="mt-1 text-lg font-extrabold leading-tight">{stops[0].item.title}</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-muted-foreground">
                    Starts at {formatTimeMinutes(stops[0].startMin)} — in {formatDuration(stops[0].startMin - nowMin)}
                  </p>
                  <p className="mt-1 text-sm leading-snug text-muted-foreground">
                    {day.startTime ? `The day is set to begin at ${day.startTime}.` : "Enjoy a slow start."}
                  </p>
                </div>
              ) : next ? (
                <div>
                  <p className="eyebrow text-primary">Next up</p>
                  <p className="mt-1 text-lg font-extrabold leading-tight">{next.item.title}</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-muted-foreground">
                    {formatTimeRange(next.startMin, next.endMin)} · in {formatDuration(Math.max(0, next.startMin - nowMin))}
                  </p>
                  <p className="mt-1 text-sm leading-snug text-muted-foreground">
                    {doneCount} of {stops.length} stops done so far.
                  </p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">A free moment in {city}.</p>
              )}
            </div>
          </div>

          {/* Side rail: weather, energy, progress */}
          <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
            {/* Weather */}
            <div>
              <p className="eyebrow text-muted-foreground">Weather in {city}</p>
              {weather ? (
                <div className="mt-2 flex items-start gap-3">
                  <span className={cn("flex size-12 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs", isWetCode(weather.code) ? "bg-secondary text-secondary-foreground" : "bg-sky text-sky-foreground")}>
                    <WeatherIcon code={weather.code} className="size-6" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-4xl uppercase leading-none tracking-wide">
                      {Math.round(weather.tMaxC)}° <span className="text-2xl text-muted-foreground">/ {Math.round(weather.tMinC)}°</span>
                    </p>
                    <p className="mt-1 text-sm font-bold leading-tight">{weather.label}</p>
                    <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                      {weather.precipProbMax}% chance of rain · {weather.precipMm.toFixed(1)} mm
                      {weather.windGustKmh >= 35 ? ` · gusts ${Math.round(weather.windGustKmh)} km/h` : ""} · feels like {Math.round(weather.feelsLikeMaxC)}°
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-sm text-muted-foreground">No forecast for today yet. Check the Plan tab or try again once you’re online.</p>
              )}
              {weather ? (
                <p className="mt-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Source: {weatherSourceLabel}</p>
              ) : null}
            </div>

            {/* Day energy */}
            {energy && stops.length > 0 ? (
              <div className="border-t-2 border-dashed border-line/20 pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="eyebrow text-muted-foreground">Energy balance</p>
                  <EnergyBadge load={energy.load} profile={myPace.energyProfile} />
                </div>
                <EnergyMeter className="mt-2.5" load={energy.load} profile={myPace.energyProfile} showScale={false} />
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Footprints className="size-3" aria-hidden /> {energy.walkMin} min walking</span>
                  <span>{energy.activityMin} min activities</span>
                  <span>{formatDuration(energy.spanMin)} span</span>
                </p>
                {warnings.length > 0 ? (
                  <ul className="mt-2.5 space-y-1.5">
                    {warnings.slice(0, 2).map((w) => (
                      <li key={w.code} className="flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                        <span>
                          <strong className="font-semibold text-foreground">For you:</strong> {w.message} <span className="text-muted-foreground/90">{w.fix}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2.5 text-xs leading-snug text-muted-foreground">Fits your walking limit, start and end times and energy pace.</p>
                )}
              </div>
            ) : null}

            {/* Progress + quick links */}
            <div className="mt-auto space-y-2.5 border-t-2 border-dashed border-line/20 pt-3.5">
              {stops.length > 0 ? (
                <div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>Day progress</span>
                    <span>{doneCount} / {stops.length} stops</span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border-2 border-line bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={stops.length} aria-valuenow={doneCount} aria-label="Stops completed today">
                    <div className="h-full rounded-full bg-lime transition-[width] duration-500" style={{ width: `${Math.round((doneCount / stops.length) * 100)}%` }} />
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/trips/${tripId}`}>
                    <CalendarDays aria-hidden /> Full plan
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/trips/${tripId}/map`}>
                    <Navigation aria-hidden /> Map
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/trips/${tripId}/vault`}>
                    <Ticket aria-hidden /> Vault
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {!online ? (
        <InlineAlert tone="warning" title="You’re offline — showing today’s saved plan">
          This copy was saved on this device{savedAt ? ` at ${formatInstantTime(savedAt, trip.timezone)}` : ""}. You can read everything and use directions links, but checking in or out and other changes need a connection.
        </InlineAlert>
      ) : savedAt ? (
        <p className="flex items-center justify-end gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <Check className="size-3.5 text-success" aria-hidden /> Today’s plan saved for offline use at {formatInstantTime(savedAt, trip.timezone)}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] lg:items-start">
        {/* ── Timeline ────────────────────────────────────────────────────── */}
        <section aria-labelledby="today-timeline-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="eyebrow text-primary">Step by step</p>
              <h2 id="today-timeline-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">Today’s plan</h2>
            </div>
            {schedule && stops.length > 0 ? (
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {formatTimeRange(schedule.firstStartMin!, schedule.endMin!)} · {stops.length} {stops.length === 1 ? "stop" : "stops"}
              </p>
            ) : null}
          </div>

          {stops.length === 0 ? (
            <EmptyState
              tone="dashed"
              icon={<Sun aria-hidden />}
              title="Nothing scheduled today"
              description="Enjoy a free day — or open the Plan tab to add a stop or pick up an idea from the group."
              action={
                <Button asChild>
                  <Link href={`/trips/${tripId}`}>
                    Open the plan <ArrowRight aria-hidden />
                  </Link>
                </Button>
              }
            />
          ) : (
            <ol className="relative space-y-3.5">
              {stops.map((stop, index) => {
                const status: "done" | "now" | "upcoming" = stop.endMin <= nowMin ? "done" : nowMin >= stop.startMin ? "now" : "upcoming";
                return (
                  <li key={stop.item.id}>
                    <TodayStopCard stop={stop} index={index} status={status} nowMin={nowMin} online={online} day={day} />
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {prevDay ? (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/trips/${tripId}/plan-b?day=${day.id}`}>
                  Something changed? <span className="underline underline-offset-2">Ask Plan B</span>
                </Link>
              </Button>
            ) : (
              <span />
            )}
            {nextDay ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/trips/${tripId}/map`}>
                  Tomorrow · {formatDayDate(nextDay.date)} on the map <ArrowRight aria-hidden />
                </Link>
              </Button>
            ) : null}
          </div>
        </section>

        {/* ── Side column: bookings + notes ───────────────────────────────── */}
        <aside className="space-y-5">
          <Card padding="none">
            <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <div>
                <p className="eyebrow text-muted-foreground">Booking vault</p>
                <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">Today’s bookings</h2>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link href={`/trips/${tripId}/vault`}>All bookings</Link>
              </Button>
            </div>
            <div className="px-5 py-4">
              {todaysBookings.length === 0 ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  No bookings start or end today. Tickets, tables and check-ins live in the Vault — including any you’ve kept private to yourself.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {todaysBookings.map((b) => (
                    <li key={b.id}>
                      <TodayBookingRow booking={b} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card variant="muted" padding="default" className="space-y-2">
            <p className="eyebrow text-muted-foreground">Good to know</p>
            <p className="text-sm leading-relaxed">
              Times are in {city} time ({trip.timezone}). Tap <strong className="font-semibold">Directions</strong> on any stop to open it in Google Maps or OpenStreetMap. Tapping <strong className="font-semibold">I’m out</strong> tells the group you’re skipping that stop — it stays on the plan for everyone else.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

/* ── Stop card ───────────────────────────────────────────────────────────── */

function TodayStopCard({
  stop,
  index,
  status,
  nowMin,
  online,
  day,
}: {
  stop: Stop;
  index: number;
  status: "done" | "now" | "upcoming";
  nowMin: number;
  online: boolean;
  day: Day;
}) {
  const backend = useBackend();
  const { bundle, me, roster, placeById, nameOf } = useTrip();
  const itemParticipants = bundle.participants;
  const item = stop.item;
  const place = item.placeId ? placeById.get(item.placeId) : undefined;
  const mine = itemParticipants.find((p) => p.itemId === item.id && p.userId === me.id)?.status ?? "in";
  const outUsers = itemParticipants.filter((p) => p.itemId === item.id && p.status === "out");
  const inCount = roster.filter((r) => (itemParticipants.find((p) => p.itemId === item.id && p.userId === r.profile.id)?.status ?? "in") === "in").length;

  const toggle = useAction((next: "in" | "out") => backend.setParticipation(item.id, next), {
    success: (_r, next) => (next === "out" ? `You’re sitting out “${item.title}”` : `You’re back in for “${item.title}”`),
    invalidate: true,
  });

  const links = directionsLinks(item, place);
  const ModeIcon = stop.travelFromPrev ? TRAVEL_MODE_ICONS[stop.travelFromPrev.mode] : null;

  return (
    <article
      aria-label={`Stop ${index + 1}: ${item.title}${status === "now" ? " — happening now" : status === "done" ? " — done" : ""}`}
      className={cn(
        "relative rounded-2xl border-2 border-line bg-card p-4 shadow-hard-sm transition-shadow sm:p-5",
        status === "now" && "shadow-hard ring-4 ring-sun/70",
        status === "done" && "bg-card/70 opacity-80",
        stop.conflict && "border-destructive",
      )}
    >
      {/* Left rail: step marker + connector hint */}
      <div className="flex items-start gap-3.5">
        <div className="flex flex-col items-center gap-1.5">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl border-2 border-line font-mono text-sm font-extrabold shadow-hard-xs",
              status === "done" ? "bg-muted text-muted-foreground" : status === "now" ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
            )}
            aria-hidden
          >
            {status === "done" ? <Check className="size-4" strokeWidth={3} /> : index + 1}
          </span>
          {ModeIcon && stop.travelFromPrev ? (
            <span className="inline-flex flex-col items-center gap-0.5 font-mono text-[9px] font-bold uppercase tracking-tight text-muted-foreground" title={`${stop.travelFromPrev.minutes} min ${TRAVEL_MODE_LABELS[stop.travelFromPrev.mode].toLowerCase()} from the previous stop`}>
              <ModeIcon className="size-3.5" aria-hidden />
              {stop.travelFromPrev.minutes}m
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold">
              <Clock className="size-3.5 text-muted-foreground" aria-hidden />
              {formatTimeRange(stop.startMin, stop.endMin)}
              <span className="font-semibold text-muted-foreground">· {formatDuration(item.durationMinutes)}</span>
            </span>
            {status === "now" ? (
              <Badge variant="sun">
                <span className="relative flex size-2" aria-hidden><span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-current" /></span>
                Now · {formatDuration(Math.max(1, stop.endMin - nowMin))} left
              </Badge>
            ) : status === "done" ? (
              <Badge variant="muted"><Check className="size-3" aria-hidden /> Done</Badge>
            ) : (
              <Badge variant="outline">Starts in {formatDuration(Math.max(0, stop.startMin - nowMin))}</Badge>
            )}
          </div>

          <h3 className={cn("mt-1.5 text-lg font-extrabold leading-tight tracking-tight sm:text-xl", status === "done" && "text-muted-foreground")}>
            {item.title}
          </h3>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="gap-1">
              <ItemKindIcon kind={item.kind} className="size-3" /> {item.kind === "activity" ? "Activity" : item.kind === "food" ? "Food" : item.kind === "transport" ? "Transport" : item.kind === "stay" ? "Stay" : "Note"}
            </Badge>
            {item.fixedStartTime ? <Badge variant="sky"><Clock aria-hidden /> Fixed {item.fixedStartTime}</Badge> : null}
            {item.isFixed ? <Badge variant="default"><Lock aria-hidden /> Anchor</Badge> : null}
            {item.indoor ? <Badge variant="muted">Indoors</Badge> : null}
            {stop.waitMin >= 5 && !stop.conflict ? <Badge variant="muted">{formatDuration(stop.waitMin)} free before</Badge> : null}
          </div>

          {stop.conflict ? (
            <p role="alert" className="mt-2.5 flex items-start gap-2 rounded-xl border-2 border-destructive bg-destructive/10 px-3 py-2 text-xs font-semibold leading-snug text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Running behind: you’d arrive {stop.conflictMinutes} min after the fixed {item.fixedStartTime} start. Check the Plan tab or ask Plan B.</span>
            </p>
          ) : null}

          {day.delayMinutes > 0 && index === 0 ? (
            <p className="mt-2 text-xs font-semibold text-muted-foreground">Today is running {day.delayMinutes} min behind schedule.</p>
          ) : null}

          {place?.address || item.notes ? (
            <div className="mt-2.5 space-y-1.5">
              {place?.address ? (
                <p className="flex items-start gap-1.5 text-sm leading-snug text-muted-foreground">
                  <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {place.address}
                </p>
              ) : null}
              {item.notes ? <p className="text-sm leading-relaxed text-muted-foreground">{item.notes}</p> : null}
            </div>
          ) : null}

          {outUsers.length > 0 ? (
            <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
              <UserMinus className="size-3.5" aria-hidden /> Sitting out: {outUsers.map((u) => nameOf(u.userId)).join(", ")}
            </p>
          ) : null}

          {/* Actions */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t-2 border-dashed border-line/15 pt-3">
            <Button
              type="button"
              size="sm"
              variant={mine === "in" ? "lime" : "outline"}
              disabled={toggle.pending || !online}
              aria-pressed={mine === "in"}
              title={!online ? "Reconnect to change your plans" : undefined}
              onClick={() => void toggle.run(mine === "in" ? "out" : "in")}
            >
              {toggle.pending ? <Spinner className="size-3.5" /> : mine === "in" ? <Check aria-hidden /> : <UserPlus aria-hidden />}
              {mine === "in" ? "I’m in" : "I’m out — count me in"}
            </Button>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {inCount} of {roster.length} in
            </span>
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <Button asChild size="sm" variant="outline">
                <a href={links.google} target="_blank" rel="noopener noreferrer">
                  <Navigation aria-hidden /> Directions <ExternalLink className="size-3" aria-hidden />
                </a>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <a href={links.osm} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.title} in OpenStreetMap`}>
                  OSM <ExternalLink className="size-3" aria-hidden />
                </a>
              </Button>
            </span>
          </div>
        </div>
      </div>

      {toggle.error ? (
        <p className="mt-2 text-xs font-semibold text-destructive" role="alert">
          {toggle.error}
        </p>
      ) : null}
    </article>
  );
}

/* ── Booking row ─────────────────────────────────────────────────────────── */

function TodayBookingRow({ booking }: { booking: Booking }) {
  const { bundle, tripId, profileOf } = useTrip();
  const { trip } = bundle;
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const start = booking.startsAt ? formatInstantTime(booking.startsAt, trip.timezone) : null;
  const end = booking.endsAt ? formatInstantTime(booking.endsAt, trip.timezone) : null;
  const when = start && end ? `${start} → ${end}` : start ?? end;
  const isPrivate = booking.visibility === "private";
  const mapHref =
    typeof booking.lat === "number" && typeof booking.lng === "number"
      ? `https://www.google.com/maps/dir/?api=1&destination=${booking.lat},${booking.lng}`
      : booking.address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.address)}`
        : null;

  const copy = async () => {
    if (!booking.confirmationCode) return;
    try {
      await navigator.clipboard.writeText(booking.confirmationCode);
      setCopied(true);
      toast.success("Confirmation code copied");
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Couldn’t copy automatically — select the code and copy it manually.");
    }
  };

  const creator = profileOf(booking.createdBy);

  return (
    <div className={cn("rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-3", isPrivate && "border-line/25 bg-sun/20")}>
      <div className="flex items-start gap-2.5">
        <span className={cn("flex size-9 shrink-0 -rotate-2 items-center justify-center rounded-lg border-2 border-line shadow-hard-xs", isPrivate ? "bg-sun text-sun-foreground" : "bg-secondary text-secondary-foreground")}>
          <BookingIcon kind={booking.kind} className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-extrabold leading-tight">{booking.title}</p>
            {isPrivate ? <Badge variant="sun"><Lock className="size-2.5" aria-hidden /> Only you</Badge> : null}
          </div>
          <p className="mt-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {when ? `${when} · ` : ""}
            {booking.provider ?? "Booking"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Added by {creator.displayName.split(" ")[0]}{booking.createdBy === useTrip().me.id ? " (you)" : ""}
          </p>
        </div>
      </div>

      {booking.confirmationCode ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed border-line/30 bg-card px-2.5 py-1.5">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Code</span>
          <span className="font-mono text-sm font-bold tracking-[0.12em]">{booking.confirmationCode}</span>
          <Button type="button" size="sm" variant={copied ? "lime" : "outline"} className="ml-auto h-7 px-2 text-xs" onClick={() => void copy()}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}

      {booking.address ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
          <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{booking.address}</span>
        </p>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {mapHref ? (
          <Button asChild size="sm" variant="outline" className="h-7 px-2 text-xs">
            <a href={mapHref} target="_blank" rel="noopener noreferrer">
              <Navigation aria-hidden /> Directions <ExternalLink className="size-3" aria-hidden />
            </a>
          </Button>
        ) : null}
        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
          <Link href={`/trips/${tripId}/vault`}>Open in vault</Link>
        </Button>
      </div>
    </div>
  );
}
