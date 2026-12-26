"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BatteryLow,
  CalendarClock,
  Check,
  CircleCheck,
  CircleX,
  CloudRain,
  DoorClosed,
  Send,
  ShieldCheck,
  ThermometerSun,
  Timer,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { EnergyBadge, EnergyMeter, WeatherIcon } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { buildPlanB, type PlanBResult } from "@/lib/domain/plan-b";
import { tallyVotes } from "@/lib/domain/voting";
import { formatDayDate, formatInstant, formatTimeMinutes } from "@/lib/domain/time";
import { isWetCode } from "@/lib/domain/weather";
import type {
  Day,
  DiffEntry,
  PlanBTrigger,
  PlanProposal,
  ProposalKind,
} from "@/lib/data/types";
import { cn } from "@/lib/utils";

type TriggerType = "weather" | "closure" | "delay" | "energy";

const KIND_META: Record<ProposalKind, { label: string; icon: LucideIcon; tone: string }> = {
  weather: { label: "Weather plan", icon: CloudRain, tone: "bg-sky text-sky-foreground" },
  closure: { label: "Closure plan", icon: DoorClosed, tone: "bg-sun text-sun-foreground" },
  delay: { label: "Delay plan", icon: Timer, tone: "bg-sun text-sun-foreground" },
  energy: { label: "Lighter day", icon: BatteryLow, tone: "bg-lime text-lime-foreground" },
};

const DIFF_META: Record<DiffEntry["kind"], { label: string; tone: string }> = {
  swap: { label: "Swap", tone: "bg-sky text-sky-foreground" },
  move: { label: "Move", tone: "bg-secondary text-secondary-foreground" },
  cancel: { label: "Cancel", tone: "bg-primary text-primary-foreground" },
  delay: { label: "Delay", tone: "bg-sun text-sun-foreground" },
  shorten: { label: "Shorten", tone: "bg-sun text-sun-foreground" },
  drop: { label: "Drop", tone: "bg-primary text-primary-foreground" },
  insert: { label: "Add", tone: "bg-lime text-lime-foreground" },
};

const TRIGGERS: Array<{ value: TriggerType; label: string; hint: string; icon: LucideIcon; tone: string }> = [
  { value: "weather", label: "Weather", hint: "Rain or heat hits outdoor stops", icon: CloudRain, tone: "bg-sky text-sky-foreground" },
  { value: "closure", label: "Closure", hint: "A place is shut when you arrive", icon: DoorClosed, tone: "bg-sun text-sun-foreground" },
  { value: "delay", label: "Delay", hint: "A stop runs long or you start late", icon: Timer, tone: "bg-sun text-sun-foreground" },
  { value: "energy", label: "Too tiring", hint: "The day is too heavy for someone", icon: BatteryLow, tone: "bg-lime text-lime-foreground" },
];

export default function PlanBPage() {
  const {
    bundle,
    tripId,
    roster,
    fairness,
    weatherByDayId,
    weatherByDate,
    weatherSourceLabel,
    energyByDay,
  } = useTrip();
  const backend = useBackend();
  const { trip, days, items, places, suggestions, suggestionVotes, paces, legs, proposals } = bundle;
  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const dayNumber = (dayId: string) => sortedDays.findIndex((d) => d.id === dayId) + 1;

  const today = React.useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: trip.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  }, [trip.timezone]);
  const initialDay = sortedDays.find((d) => d.date === today)?.id ?? sortedDays[0]?.id ?? "";

  const [type, setType] = React.useState<TriggerType>("weather");
  const [dayId, setDayId] = React.useState<string>(initialDay);
  const [weatherKind, setWeatherKind] = React.useState<"rain" | "heat">("rain");
  const [closureItemId, setClosureItemId] = React.useState("");
  const [closureReason, setClosureReason] = React.useState("");
  const [delayItemId, setDelayItemId] = React.useState("");
  const [delayMinutes, setDelayMinutes] = React.useState("20");
  const [delayReason, setDelayReason] = React.useState("");
  const [proposeError, setProposeError] = React.useState<string | null>(null);

  // Read ?trigger=energy&day=… once on mount (avoids needing a Suspense boundary).
  const urlApplied = React.useRef(false);
  React.useEffect(() => {
    if (urlApplied.current) return;
    urlApplied.current = true;
    const params = new URLSearchParams(window.location.search);
    const t = params.get("trigger");
    const d = params.get("day");
    // Apply on the next tick so the deep link lands after hydration without a mismatch.
    const timer = window.setTimeout(() => {
      if (t === "weather" || t === "closure" || t === "delay" || t === "energy") setType(t);
      if (d && days.some((x) => x.id === d)) setDayId(d);
    }, 0);
    return () => window.clearTimeout(timer);
    // Only the first successful run should apply the URL; `days` arrives with the bundle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.length]);

  const day: Day | undefined = sortedDays.find((d) => d.id === dayId) ?? sortedDays[0];
  const dayNo = day ? dayNumber(day.id) : 0;
  const weather = day ? weatherByDayId[day.id] : undefined;

  const dayItems = React.useMemo(
    () =>
      day
        ? items
            .filter((i) => i.dayId === day.id && i.status === "confirmed")
            .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
        : [],
    [items, day],
  );

  const changeDay = (next: string) => {
    setDayId(next);
    setClosureItemId("");
    setDelayItemId("");
    setProposeError(null);
  };

  const { trigger, problem } = React.useMemo((): { trigger: PlanBTrigger | null; problem: string | null } => {
    if (!day) return { trigger: null, problem: "This trip has no days yet." };
    if (type === "weather") {
      if (!weatherByDayId[day.id]) {
        return { trigger: null, problem: "There’s no forecast for this day yet, so Plan B can’t judge the weather. Pick another day or try again once the forecast arrives." };
      }
      return { trigger: { type: "weather", dayId: day.id, kind: weatherKind }, problem: null };
    }
    if (type === "closure") {
      const item = dayItems.find((i) => i.id === closureItemId);
      if (!item) return { trigger: null, problem: "Pick the stop that’s closed." };
      if (item.isFixed) return { trigger: null, problem: `“${item.title}” is a fixed anchor, so Plan B won’t move or cancel it. Pick a flexible stop.` };
      const reason = closureReason.trim();
      if (reason.length > 140) return { trigger: null, problem: "Keep the reason to 140 characters or fewer." };
      return { trigger: { type: "closure", dayId: day.id, itemId: item.id, reason: reason || "Reported closed by a member" }, problem: null };
    }
    if (type === "delay") {
      const item = dayItems.find((i) => i.id === delayItemId);
      if (!item) return { trigger: null, problem: "Pick the stop that’s running late." };
      const mins = Number(delayMinutes);
      if (delayMinutes.trim() === "" || !Number.isFinite(mins) || !Number.isInteger(mins) || mins < 5 || mins > 720) {
        return { trigger: null, problem: "Enter a delay between 5 and 720 whole minutes." };
      }
      if (delayReason.trim().length > 140) return { trigger: null, problem: "Keep the note to 140 characters or fewer." };
      return {
        trigger: { type: "delay", dayId: day.id, itemId: item.id, delayMinutes: mins, reason: delayReason.trim() || undefined },
        problem: null,
      };
    }
    return { trigger: { type: "energy", dayId: day.id }, problem: null };
  }, [type, day, weatherKind, weatherByDayId, dayItems, closureItemId, closureReason, delayItemId, delayMinutes, delayReason]);

  const result: PlanBResult | null = React.useMemo(() => {
    if (!trigger) return null;
    return buildPlanB({
      trip,
      days,
      items,
      places,
      suggestions,
      votes: suggestionVotes,
      paces,
      fairness,
      weatherByDate,
      legs,
      trigger,
      sourceLabel: weatherSourceLabel,
    });
  }, [trigger, trip, days, items, places, suggestions, suggestionVotes, paces, fairness, weatherByDate, legs, weatherSourceLabel]);

  const propose = useAction(
    (r: PlanBResult) => backend.createProposal({ tripId, result: r }),
    {
      success: "Proposal shared — everyone can vote on it now",
      onSuccess: () => setProposeError(null),
    },
  );

  const open = React.useMemo(
    () => proposals.filter((p) => p.status === "open").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [proposals],
  );
  const decided = React.useMemo(
    () => proposals.filter((p) => p.status !== "open").sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt)),
    [proposals],
  );

  const duplicateOpen = !!result && open.some((p) => p.dayId === result.dayId && p.summary === result.summary);

  const submitProposal = async () => {
    if (!result) return;
    setProposeError(null);
    await propose.run(result);
  };

  if (!day) {
    return (
      <EmptyState
        tone="dashed"
        icon={<CloudRain aria-hidden />}
        title="Plan B needs a day to work with"
        description="This trip has no days yet. Check the trip dates in settings first."
        action={
          <Button asChild>
            <Link href={`/trips/${tripId}/settings`}>Open settings</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">Plan B · bend, don’t break</p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">When plans go sideways</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Tell Quorum what changed. The engine drafts a revised day, shows its reasoning and evidence, and puts it to a group vote. Nothing moves on the itinerary until the group approves it.
          </p>
        </div>
        <Badge variant="outline" className="h-8 px-3 font-mono">
          <ShieldCheck className="size-3.5" aria-hidden /> Needs {Math.floor(trip.approvalThreshold * roster.length + 1e-9) + 1} of {roster.length} votes
        </Badge>
      </div>

      {/* How it works */}
      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          { n: "1", title: "Describe the disruption", text: "Weather, a closure, a delay or a day that’s simply too much." },
          { n: "2", title: "The engine drafts a fix", text: "Rule-based, deterministic, and every choice comes with its evidence." },
          { n: "3", title: "The group decides", text: "A strict majority at your trip’s threshold approves it before anything changes." },
        ].map((s) => (
          <li key={s.n} className="flex items-start gap-3 rounded-2xl border-2 border-line bg-card px-4 py-3 shadow-hard-xs">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-line bg-foreground font-mono text-xs font-bold text-background">{s.n}</span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold leading-tight">{s.title}</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        {/* ── Builder ─────────────────────────────────────────────────────── */}
        <Card padding="none" className="overflow-hidden">
          <div className="border-b-2 border-line bg-muted/40 px-5 pb-4 pt-5">
            <p className="eyebrow text-muted-foreground">Step 1 & 2 · Draft a plan</p>
            <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">What’s changed?</h2>
          </div>

          <div className="space-y-5 px-5 py-5">
            {/* Trigger picker */}
            <div role="radiogroup" aria-label="What kind of disruption?" className="grid gap-2.5 sm:grid-cols-2">
              {TRIGGERS.map((t) => {
                const active = type === t.value;
                const Icon = t.icon;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setType(t.value);
                      setProposeError(null);
                    }}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left transition-[transform,box-shadow,background-color] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active ? "border-line bg-card shadow-hard-sm" : "border-line/15 bg-transparent hover:border-line/40 hover:bg-muted/30",
                    )}
                  >
                    <span className={cn("flex size-9 shrink-0 -rotate-2 items-center justify-center rounded-lg border-2 border-line shadow-hard-xs", t.tone, !active && "opacity-80")}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold leading-tight">{t.label}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{t.hint}</span>
                    </span>
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2",
                        active ? "border-line bg-foreground text-background" : "border-line/30 bg-card",
                      )}
                    >
                      {active ? <Check className="size-3" strokeWidth={3} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Day picker */}
            <div className="space-y-1.5">
              <Label htmlFor="pb-day">Which day?</Label>
              <Select value={day?.id ?? ""} onValueChange={changeDay}>
                <SelectTrigger id="pb-day">
                  <SelectValue placeholder="Pick a day" />
                </SelectTrigger>
                <SelectContent>
                  {sortedDays.map((d, i) => (
                    <SelectItem key={d.id} value={d.id}>
                      Day {i + 1} · {formatDayDate(d.date)}
                      {d.date === today ? " · Today" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Type-specific inputs */}
            {type === "weather" ? (
              <div className="space-y-3 rounded-xl border-2 border-line/15 bg-muted/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">What’s coming?</p>
                  {weather ? (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <WeatherIcon code={weather.code} className={cn("size-4", isWetCode(weather.code) && "text-secondary")} />
                      {weather.label} · {Math.round(weather.tMinC)}–{Math.round(weather.tMaxC)} °C · {weather.precipProbMax}% rain · feels {Math.round(weather.feelsLikeMaxC)} °C
                    </span>
                  ) : null}
                </div>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Weather risk">
                  {(
                    [
                      { value: "rain" as const, label: "Rain or wind", hint: "Outdoor stops get swapped indoors or moved." },
                      { value: "heat" as const, label: "Heat", hint: "Outdoor stops when it feels like 32 °C or more." },
                    ]
                  ).map((opt) => {
                    const active = weatherKind === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setWeatherKind(opt.value)}
                        className={cn(
                          "rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          active ? "border-line bg-card shadow-hard-xs" : "border-line/15 hover:bg-card/60",
                        )}
                      >
                        <span className="flex items-center gap-2 text-sm font-bold">
                          {opt.value === "rain" ? <CloudRain className="size-4" aria-hidden /> : <ThermometerSun className="size-4" aria-hidden />}
                          {opt.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Plan B reads the hourly forecast for each flexible outdoor stop, preferring indoor ideas first, then moving the stop to the calmest other day, and only cancelling as a last resort. Fixed anchors never move.
                </p>
              </div>
            ) : null}

            {type === "closure" ? (
              <div className="space-y-4 rounded-xl border-2 border-line/15 bg-muted/30 p-4">
                <div className="space-y-1.5">
                  <Label htmlFor="pb-closure-item">Which stop is closed?</Label>
                  <Select value={closureItemId} onValueChange={setClosureItemId}>
                    <SelectTrigger id="pb-closure-item">
                      <SelectValue placeholder="Pick a stop on this day" />
                    </SelectTrigger>
                    <SelectContent>
                      {dayItems.length === 0 ? (
                        <SelectItem value="__none" disabled>
                          No confirmed stops on this day
                        </SelectItem>
                      ) : (
                        dayItems.map((it) => (
                          <SelectItem key={it.id} value={it.id} disabled={it.isFixed}>
                            {it.title}
                            {it.isFixed ? " · fixed anchor (won’t move)" : ""}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  <FieldHint>Member-reported: if you’re standing at a locked door or a sold-out site, say so here.</FieldHint>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pb-closure-reason">What did you hear or see? (optional)</Label>
                  <Input
                    id="pb-closure-reason"
                    value={closureReason}
                    onChange={(e) => setClosureReason(e.target.value)}
                    maxLength={140}
                    placeholder="e.g. Closed for renovation until next month"
                  />
                  <FieldHint>The reason is shown as evidence on the proposal so the group can judge it. {closureReason.length}/140</FieldHint>
                </div>
              </div>
            ) : null}

            {type === "delay" ? (
              <div className="space-y-4 rounded-xl border-2 border-line/15 bg-muted/30 p-4">
                <div className="grid gap-4 sm:grid-cols-[1.4fr_0.6fr]">
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-delay-item">What’s running late?</Label>
                    <Select value={delayItemId} onValueChange={setDelayItemId}>
                      <SelectTrigger id="pb-delay-item">
                        <SelectValue placeholder="Pick a stop on this day" />
                      </SelectTrigger>
                      <SelectContent>
                        {dayItems.length === 0 ? (
                          <SelectItem value="__none" disabled>
                            No confirmed stops on this day
                          </SelectItem>
                        ) : (
                          dayItems.map((it) => (
                            <SelectItem key={it.id} value={it.id}>
                              {it.title}
                              {it.isFixed ? " · fixed anchor" : ""}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-delay-mins">How late? (minutes)</Label>
                    <Input
                      id="pb-delay-mins"
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={720}
                      step={5}
                      value={delayMinutes}
                      onChange={(e) => setDelayMinutes(e.target.value)}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[10, 20, 30, 45, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDelayMinutes(String(m))}
                      aria-pressed={delayMinutes === String(m)}
                      className={cn(
                        "rounded-lg border-2 px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        delayMinutes === String(m) ? "border-line bg-sun text-sun-foreground shadow-hard-xs" : "border-line/20 bg-card hover:bg-muted",
                      )}
                    >
                      +{m} min
                    </button>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pb-delay-reason">Note (optional)</Label>
                  <Input
                    id="pb-delay-reason"
                    value={delayReason}
                    onChange={(e) => setDelayReason(e.target.value)}
                    maxLength={140}
                    placeholder="e.g. The kitchen is backed up"
                  />
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  A flexible stop simply runs longer. A fixed anchor (a timed ticket or booking) shifts the whole day instead. Either way, Plan B protects later fixed anchors and everyone’s latest end time by moving, shortening, or only lastly dropping stops.
                </p>
              </div>
            ) : null}

            {type === "energy" ? (
              <div className="space-y-2 rounded-xl border-2 border-line/15 bg-muted/30 p-4 text-sm leading-relaxed">
                <p className="font-bold">Make Day {dayNo} lighter</p>
                <p className="text-muted-foreground">
                  Plan B looks at the walking, activity time, day span, transfers and heat, plus everyone’s pace limits. It then drops the lowest-voted optional stops one at a time until the day fits. Fixed anchors, meals booked as anchors and notes stay put.
                </p>
              </div>
            ) : null}
          </div>
        </Card>

        {/* ── Preview / result ────────────────────────────────────────────── */}
        <div className="space-y-5">
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b-2 border-line bg-foreground px-5 py-4 text-background">
              <div>
                <p className="eyebrow text-lime">Draft preview</p>
                <h2 className="mt-0.5 font-display text-2xl uppercase leading-none tracking-wide">The proposed change</h2>
              </div>
              <span className="flex size-10 shrink-0 rotate-2 items-center justify-center rounded-xl border-2 border-line bg-primary text-primary-foreground shadow-hard-sm">
                <CloudRain className="size-5" aria-hidden />
              </span>
            </div>

            <div className="space-y-4 px-5 py-5">
              {!trigger || problem ? (
                <InlineAlert tone="info" title="Tell us a little more">
                  {problem ?? "Pick what changed to see a draft."}
                </InlineAlert>
              ) : result ? (
                <>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">Day {dayNo} · {formatDayDate(day.date)}</Badge>
                      {result.trigger.type === "weather" ? (
                        <Badge variant="sky">{result.trigger.kind === "rain" ? "Rain or wind" : "Heat"}</Badge>
                      ) : result.trigger.type === "closure" ? (
                        <Badge variant="sun">Closure</Badge>
                      ) : result.trigger.type === "delay" ? (
                        <Badge variant="sun">Delay</Badge>
                      ) : (
                        <Badge variant="lime">Too tiring</Badge>
                      )}
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {result.diff.length} {result.diff.length === 1 ? "change" : "changes"}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-xl font-extrabold leading-tight tracking-tight">{result.summary}</h3>
                  </div>

                  {/* Energy before → after */}
                  <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3.5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="eyebrow text-muted-foreground">Energy load</span>
                      <span className="flex items-center gap-2">
                        <EnergyBadge load={result.energyBefore} />
                        <ArrowRight className="size-4 text-muted-foreground" aria-label="changes to" />
                        <EnergyBadge load={result.energyAfter} />
                      </span>
                    </div>
                    <EnergyMeter className="mt-3" load={result.energyAfter} showScale={false} />
                  </div>

                  {/* Rationale with evidence */}
                  <div>
                    <p className="eyebrow text-muted-foreground">Why these changes</p>
                    <ul className="mt-2 space-y-2.5">
                      {result.rationale.map((r, i) => (
                        <li key={`${r.code}-${i}`} className="rounded-xl border-2 border-line/15 bg-card px-3.5 py-2.5">
                          <p className="text-sm font-bold leading-snug">{r.text}</p>
                          <p className="mt-1 font-mono text-[11px] leading-relaxed text-muted-foreground">{r.evidence}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Diff */}
                  <div>
                    <p className="eyebrow text-muted-foreground">What actually changes</p>
                    <ul className="mt-2 space-y-1.5">
                      {result.diff.map((d, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-sm">
                          <span className={cn("mt-0.5 inline-flex shrink-0 items-center rounded-md border-2 border-line px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider", DIFF_META[d.kind].tone)}>
                            {DIFF_META[d.kind].label}
                          </span>
                          <span className="leading-snug">{d.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <p className="rounded-xl border-2 border-dashed border-line/25 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                    Deterministic and private: no AI model is guessing here, and nobody’s private budget is ever consulted. Linked expenses stay untouched even if a stop is cancelled — they’re flagged for review instead.
                  </p>

                  {duplicateOpen ? (
                    <InlineAlert tone="info" title="This exact plan is already up for a vote">
                      Scroll to the open votes below to approve or reject it — proposing it again would just replace it with a fresh deadline.
                    </InlineAlert>
                  ) : null}
                  {proposeError ? <FieldError>{proposeError}</FieldError> : null}

                  <Button type="button" className="w-full" disabled={propose.pending || duplicateOpen} onClick={() => void submitProposal()}>
                    {propose.pending ? <Spinner className="size-4" /> : <Send aria-hidden />}
                    {propose.pending ? "Sharing proposal…" : "Propose this to the group"}
                  </Button>
                  <p className="text-center text-xs text-muted-foreground">
                    Proposing doesn’t change the itinerary. Everyone gets a vote, and it only applies once the group approves it.
                  </p>
                </>
              ) : (
                <div className="space-y-3">
                  <InlineAlert tone="info" title="Nothing to change for this scenario">
                    {emptyReason(type, dayNo, weatherKind, !!weather)}
                  </InlineAlert>
                  <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3.5 py-3">
                    <p className="eyebrow text-muted-foreground">Current state</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-bold">Energy load</span>
                      <EnergyBadge load={energyByDay[day.id]?.load ?? 0} />
                      <span className="text-xs text-muted-foreground">
                        {weather ? `${weather.label} · ${weather.precipProbMax}% rain · feels ${Math.round(weather.feelsLikeMaxC)} °C` : "No forecast for this day"}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Try another trigger or day — or if you’re reporting a closure or delay, check the details above. Nothing is wrong with a day that needs no Plan B.
                  </p>
                </div>
              )}
            </div>
          </Card>

          {open.length === 0 && decided.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">No Plan B proposals yet for this trip.</p>
          ) : null}
        </div>
      </div>

      {/* ── Open votes ────────────────────────────────────────────────────── */}
      <section aria-labelledby="open-votes-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow text-primary">Group decision</p>
            <h2 id="open-votes-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">
              Open votes {open.length > 0 ? <span className="text-primary">· {open.length}</span> : null}
            </h2>
          </div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Strict majority · threshold {Math.round(trip.approvalThreshold * 100)}%
          </p>
        </div>

        {open.length === 0 ? (
          <EmptyState
            tone="dashed"
            icon={<CircleCheck aria-hidden />}
            title="No open Plan B votes"
            description="When someone drafts a plan above and shares it, it lands here for everyone to approve or reject."
          />
        ) : (
          <ul className="space-y-4">
            {open.map((p) => (
              <li key={p.id}>
                <ProposalCard proposal={p} dayNo={dayNumber(p.dayId)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── History ──────────────────────────────────────────────────────── */}
      {decided.length > 0 ? (
        <section aria-labelledby="history-heading" className="space-y-4">
          <div>
            <p className="eyebrow text-primary">Record</p>
            <h2 id="history-heading" className="mt-1 font-display text-3xl uppercase leading-none tracking-wide">Decided proposals</h2>
          </div>
          <ul className="space-y-3">
            {decided.map((p) => (
              <li key={p.id}>
                <HistoryCard proposal={p} dayNo={dayNumber(p.dayId)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function emptyReason(type: TriggerType, dayNo: number, weatherKind: "rain" | "heat", hasWeather: boolean): string {
  if (type === "weather") {
    if (!hasWeather) return `There’s no forecast for Day ${dayNo} yet, so the weather risk can’t be assessed.`;
    return weatherKind === "rain"
      ? `The forecast doesn’t put any flexible outdoor stop on Day ${dayNo} at risk of rain, heavy showers or strong gusts. Every outdoor stop is safe for now — if the forecast changes, draft a fresh plan.`
      : `It won’t feel hot enough during any flexible outdoor stop on Day ${dayNo} (32 °C or more) to need a heat plan.`;
  }
  if (type === "closure") {
    return `Plan B couldn’t find a workable replacement for this closure on Day ${dayNo}. The stop may have changed already — pick another stop or refresh the day.`;
  }
  if (type === "delay") {
    return `That delay can’t be absorbed on Day ${dayNo}. Try a shorter delay, or pick a different stop.`;
  }
  return `Day ${dayNo} is already within every traveller’s walking limit, start and end times and energy pace. Nothing needs lightening.`;
}

/* ── Open proposal card ──────────────────────────────────────────────────── */

function ProposalCard({ proposal, dayNo }: { proposal: PlanProposal; dayNo: number }) {
  const { bundle, roster, profileOf, nameOf, dayById, me, canManage, tripId } = useTrip();
  const backend = useBackend();
  const { trip, proposalVotes, days } = bundle;
  const meta = KIND_META[proposal.kind];
  const Icon = meta.icon;

  const votes = React.useMemo(
    () => proposalVotes.filter((v) => v.proposalId === proposal.id),
    [proposalVotes, proposal.id],
  );
  const eligibleIds = React.useMemo(() => roster.map((r) => r.profile.id), [roster]);
  const tally = React.useMemo(
    () => tallyVotes(roster.length, proposal.threshold, votes, eligibleIds),
    [roster.length, proposal.threshold, votes, eligibleIds],
  );
  const mine = votes.find((v) => v.userId === me.id)?.vote ?? null;
  // Clock state driven by an interval (never read during render) so expiry flips live.
  const [nowMs, setNowMs] = React.useState(0);
  React.useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);
  const expired = nowMs > 0 && new Date(proposal.expiresAt).getTime() <= nowMs;
  const canWithdraw = proposal.proposedBy === me.id || canManage;
  const [confirmWithdraw, setConfirmWithdraw] = React.useState(false);
  const day = dayById.get(proposal.dayId);
  const dayIndex = [...days].sort((a, b) => a.date.localeCompare(b.date)).findIndex((d) => d.id === proposal.dayId) + 1 || dayNo;

  const vote = useAction(
    (value: "approve" | "reject") => backend.voteProposal(proposal.id, value),
    {
      success: (_result, value) => (value === "approve" ? "Approval recorded" : "Rejection recorded"),
      invalidate: true,
    },
  );
  const withdraw = useAction(() => backend.withdrawProposal(proposal.id), {
    success: "Proposal withdrawn",
    onSuccess: () => setConfirmWithdraw(false),
  });
  const apply = useAction(() => backend.applyProposal(proposal.id), {
    success: "Approved plan applied — the itinerary is updated",
    invalidate: true,
  });

  return (
    <article className={cn("overflow-hidden rounded-2xl border-2 border-line bg-card shadow-hard", proposal.status === "approved" ? "ring-4 ring-lime/60" : "")}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-dashed border-line/25 px-5 pb-4 pt-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className={cn("flex size-11 shrink-0 -rotate-2 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs", meta.tone)}>
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-muted-foreground">
              {meta.label} · Day {dayIndex} · {day ? formatDayDate(day.date) : ""}
            </p>
            <h3 className="mt-1 text-lg font-extrabold leading-tight tracking-tight sm:text-xl">{proposal.summary}</h3>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Avatar name={profileOf(proposal.proposedBy).displayName} tone={profileOf(proposal.proposedBy).accent} size="xs" />
                <span className="font-semibold text-foreground">{nameOf(proposal.proposedBy)}</span> proposed
              </span>
              <span>·</span>
              <span>{formatInstant(proposal.createdAt, trip.timezone)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {proposal.status === "approved" ? (
            <Badge variant="lime"><Check className="size-3" aria-hidden /> Approved</Badge>
          ) : proposal.status === "rejected" ? (
            <Badge variant="destructive"><X className="size-3" aria-hidden /> Rejected</Badge>
          ) : expired ? (
            <Badge variant="muted">Expired</Badge>
          ) : (
            <Badge variant="sun">Voting open</Badge>
          )}
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <CalendarClock className="size-3" aria-hidden /> {expired ? "Closed" : "Closes"} {formatInstant(proposal.expiresAt, trip.timezone)}
          </span>
        </div>
      </div>

      <div className="grid gap-5 px-5 py-4 lg:grid-cols-[1.25fr_1fr]">
        {/* Reasoning */}
        <div className="space-y-4">
          <div>
            <p className="eyebrow text-muted-foreground">Why</p>
            <ul className="mt-2 space-y-2">
              {proposal.rationale.map((r, i) => (
                <li key={`${r.code}-${i}`} className="rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-2.5">
                  <p className="text-sm font-bold leading-snug">{r.text}</p>
                  <p className="mt-1 font-mono text-[11px] leading-relaxed text-muted-foreground">{r.evidence}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="eyebrow text-muted-foreground">Changes if approved</p>
            <ul className="mt-2 space-y-1.5">
              {proposal.diff.map((d, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm">
                  <span className={cn("mt-0.5 inline-flex shrink-0 items-center rounded-md border-2 border-line px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider", DIFF_META[d.kind].tone)}>
                    {DIFF_META[d.kind].label}
                  </span>
                  <span className="leading-snug">{d.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-line/15 bg-muted/25 px-3.5 py-2.5">
            <span className="eyebrow text-muted-foreground">Energy load today</span>
            <EnergyBadge load={proposal.beforeSnapshot.energyLoad} />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {proposal.ops.length} {proposal.ops.length === 1 ? "change" : "changes"} queued · load after approval is shown in the draft preview
            </span>
          </div>
        </div>

        {/* Vote panel */}
        <div className="space-y-4 rounded-xl border-2 border-line bg-muted/25 p-4">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="eyebrow text-muted-foreground">The vote</p>
              <p className="font-mono text-[11px] font-semibold text-muted-foreground">
                More than {Math.round(proposal.threshold * 100)}% needed
              </p>
            </div>
            <p className="mt-1.5 font-display text-3xl uppercase leading-none tracking-wide">
              {tally.approvals} <span className="text-muted-foreground">of {tally.required} needed</span>
            </p>
            <p className="mt-1.5 text-xs leading-snug text-muted-foreground">
              {tally.rejections} rejected · {tally.pending} yet to vote · {tally.blocking} rejection{tally.blocking === 1 ? "" : "s"} would block it.
            </p>

            {/* Member pips */}
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="How each traveller voted">
              {roster.map(({ profile }) => {
                const v = votes.find((x) => x.userId === profile.id)?.vote;
                return (
                  <li
                    key={profile.id}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border-2 py-0.5 pl-0.5 pr-2 text-[11px] font-semibold",
                      v === "approve" ? "border-line bg-lime text-lime-foreground" : v === "reject" ? "border-line bg-primary text-primary-foreground" : "border-line/20 bg-card text-muted-foreground",
                    )}
                    title={v === "approve" ? `${profile.displayName} approved` : v === "reject" ? `${profile.displayName} rejected` : `${profile.displayName} hasn’t voted`}
                  >
                    <Avatar name={profile.displayName} tone={profile.accent} size="xs" />
                    {profile.displayName.split(" ")[0]}
                    {v === "approve" ? <Check className="size-3" aria-hidden /> : v === "reject" ? <X className="size-3" aria-hidden /> : null}
                    <span className="sr-only">{v === "approve" ? "approved" : v === "reject" ? "rejected" : "hasn’t voted yet"}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {proposal.status === "open" && !expired ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={mine === "approve" ? "lime" : "outline"}
                  disabled={vote.pending}
                  aria-pressed={mine === "approve"}
                  onClick={() => void vote.run("approve")}
                >
                  {vote.pending ? <Spinner className="size-3.5" /> : <CircleCheck aria-hidden />}
                  {mine === "approve" ? "You approved" : "Approve"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={mine === "reject" ? "destructive" : "outline"}
                  disabled={vote.pending}
                  aria-pressed={mine === "reject"}
                  onClick={() => void vote.run("reject")}
                >
                  {vote.pending ? <Spinner className="size-3.5" /> : <CircleX aria-hidden />}
                  {mine === "reject" ? "You rejected" : "Reject"}
                </Button>
              </div>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {mine === "approve"
                  ? "You approved this. Changing your mind? Cast the other vote to switch."
                  : mine === "reject"
                    ? "You rejected this. You can still switch to approve."
                    : "One vote each. The tally updates live as travellers vote, and the proposal locks the moment it’s mathematically decided."}
              </p>
              {canWithdraw ? (
                confirmWithdraw ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-line/15 bg-card px-2.5 py-2">
                    <span className="text-xs font-semibold">Withdraw it?</span>
                    <Button type="button" size="sm" variant="destructive" disabled={withdraw.pending} onClick={() => void withdraw.run()}>
                      {withdraw.pending ? <Spinner className="size-3.5" /> : <Undo2 aria-hidden />} Withdraw
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmWithdraw(false)}>
                      Keep it
                    </Button>
                  </div>
                ) : (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmWithdraw(true)}>
                    <Undo2 aria-hidden /> Withdraw proposal
                  </Button>
                )
              ) : null}
            </div>
          ) : null}

          {expired && proposal.status === "open" ? (
            <InlineAlert tone="warning" title="The voting window has closed">
              This proposal expired without enough votes to pass. Build a fresh plan above if it’s still relevant.
            </InlineAlert>
          ) : null}

          {proposal.status === "approved" ? (
            proposal.appliedAt ? (
              <div className="space-y-2">
                <InlineAlert tone="success" title="Applied to the itinerary">
                  {nameOf(proposal.appliedBy)} applied this plan on {formatInstant(proposal.appliedAt, trip.timezone)}. The day has been updated, and any cancelled stops are listed at the bottom of that day in Plan.
                </InlineAlert>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link href={`/trips/${tripId}`}>
                    View updated plan <ArrowRight aria-hidden />
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <InlineAlert tone="success" title="The group approved this plan">
                  {tally.approvals} of {tally.eligible} travellers approved it ({tally.approvals} of {tally.required} required). Anyone in the trip can now apply it to the itinerary — that’s the only step left.
                </InlineAlert>
                <Button type="button" className="w-full" disabled={apply.pending} onClick={() => void apply.run()}>
                  {apply.pending ? <Spinner className="size-4" /> : <ShieldCheck aria-hidden />}
                  {apply.pending ? "Applying…" : "Apply approved plan to the itinerary"}
                </Button>
              </div>
            )
          ) : null}

          {proposal.status === "rejected" ? (
            <InlineAlert tone="error" title="The group rejected this plan">
              {tally.rejections} traveller{tally.rejections === 1 ? "" : "s"} rejected it — enough to block approval. The itinerary was not changed. You can draft a different option above.
            </InlineAlert>
          ) : null}

          {day && proposal.beforeSnapshot.items.length > 0 ? (
            <details className="group text-xs">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold text-secondary underline-offset-2 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Snapshot before any change
                <span className="font-mono text-[10px] text-muted-foreground transition-transform group-open:rotate-90">▸</span>
              </summary>
              <ul className="mt-2 space-y-1 rounded-lg border-2 border-line/15 bg-card px-3 py-2">
                {proposal.beforeSnapshot.items.map((it) => (
                  <li key={it.id} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate font-semibold">{it.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      {formatTimeMinutes(it.startMin)}–{formatTimeMinutes(it.endMin)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-muted-foreground">
                Day started at {proposal.beforeSnapshot.startTime}
                {proposal.beforeSnapshot.delayMinutes > 0 ? ` with a ${proposal.beforeSnapshot.delayMinutes} min delay` : ""} · energy load {proposal.beforeSnapshot.energyLoad}.
              </p>
            </details>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/* ── History row ─────────────────────────────────────────────────────────── */

function HistoryCard({ proposal, dayNo }: { proposal: PlanProposal; dayNo: number }) {
  const { profileOf, nameOf, bundle } = useTrip();
  const meta = KIND_META[proposal.kind];
  const Icon = meta.icon;
  const day = bundle.days.find((d) => d.id === proposal.dayId);
  const applied = !!proposal.appliedAt;

  return (
    <article className="rounded-2xl border-2 border-line/60 bg-card px-4 py-3.5 shadow-hard-xs sm:px-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border-2 border-line shadow-hard-xs", meta.tone)}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={proposal.status === "approved" ? "lime" : proposal.status === "rejected" ? "destructive" : proposal.status === "expired" ? "muted" : "outline"}>
              {proposal.status === "approved" ? (applied ? "Applied" : "Approved") : proposal.status === "rejected" ? "Rejected" : proposal.status === "withdrawn" ? "Withdrawn" : "Expired"}
            </Badge>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {meta.label} · Day {dayNo}
              {day ? ` · ${formatDayDate(day.date)}` : ""}
            </span>
          </div>
          <h3 className="mt-1.5 text-base font-extrabold leading-snug">{proposal.summary}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Proposed by {nameOf(proposal.proposedBy)}
            {proposal.decidedAt ? ` · decided ${formatInstant(proposal.decidedAt, bundle.trip.timezone)}` : ""}
            {applied && proposal.appliedAt ? ` · applied by ${nameOf(proposal.appliedBy)} ${formatInstant(proposal.appliedAt, bundle.trip.timezone)}` : ""}
          </p>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {proposal.diff.map((d, i) => (
              <li key={i} className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span className={cn("inline-block size-2 rounded-full border border-line", DIFF_META[d.kind].tone.split(" ")[0])} aria-hidden />
                {d.text}
              </li>
            ))}
          </ul>
        </div>
        <Avatar name={profileOf(proposal.proposedBy).displayName} tone={profileOf(proposal.proposedBy).accent} size="sm" />
      </div>
    </article>
  );
}
