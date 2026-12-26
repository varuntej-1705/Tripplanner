"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarCog,
  Check,
  Clock,
  CloudRain,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Undo2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { FairnessPanel } from "@/components/trip/fairness-panel";
import { DaySettingsDialog } from "@/components/trip/plan/day-settings-dialog";
import { ItemDialog } from "@/components/trip/plan/item-dialog";
import { TripShareCard } from "@/components/trip/trip-share-card";
import { useTrip } from "@/components/trip/trip-context";
import { EnergyMeter, ItemKindIcon, WeatherIcon } from "@/components/trip/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/controls";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { computeAllWarnings, dayNeedsLightening } from "@/lib/domain/energy";
import type { ScheduleStop } from "@/lib/domain/schedule";
import { formatDayDate, formatDuration, formatTimeMinutes, todayInTimezone } from "@/lib/domain/time";
import { weatherLabel } from "@/lib/domain/weather";
import type { ItineraryItem } from "@/lib/data/types";
import { cn } from "@/lib/utils";

export default function PlanPage() {
  const {
    bundle,
    tripId,
    me,
    canManage,
    isOwner,
    paceById,
    roster,
    energyByDay,
    weatherByDayId,
    fairness,
    schedules,
    nameOf,
  } = useTrip();
  const backend = useBackend();
  const { trip, days, items, participants, paces } = bundle;
  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);

  const today = todayInTimezone(trip.timezone);
  const [selectedDayId, setSelectedDayId] = React.useState<string>(() => {
    const todayDay = sortedDays.find((d) => d.date === today);
    return todayDay?.id ?? sortedDays[0]?.id ?? "";
  });
  const day = sortedDays.find((d) => d.id === selectedDayId) ?? sortedDays[0];
  const dayNumber = day ? sortedDays.findIndex((d) => d.id === day.id) + 1 : 0;

  const [itemDialogOpen, setItemDialogOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<ItineraryItem | null>(null);
  const [daySettingsOpen, setDaySettingsOpen] = React.useState(false);
  const [showShareBanner, setShowShareBanner] = React.useState(false);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      if (new URLSearchParams(window.location.search).get("share") === "1") {
        setShowShareBanner(true);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const dismissShareBanner = () => {
    setShowShareBanner(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("share");
    window.history.replaceState({}, "", url.pathname + url.search);
  };

  const energy = day ? energyByDay[day.id] : undefined;
  const weather = day ? weatherByDayId[day.id] : undefined;
  const schedule = day ? schedules[day.id] : undefined;

  const confirmed = React.useMemo(
    () => (day ? items.filter((i) => i.dayId === day.id && i.status === "confirmed").sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt)) : []),
    [items, day],
  );
  const cancelled = React.useMemo(
    () => (day ? items.filter((i) => i.dayId === day.id && i.status === "cancelled") : []),
    [items, day],
  );

  const reorder = useAction((orderedIds: string[]) => backend.reorderDay(day!.id, orderedIds), {
    invalidate: true,
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = confirmed.findIndex((i) => i.id === active.id);
    const newIndex = confirmed.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const moved = arrayMove(confirmed, oldIndex, newIndex).map((i) => i.id);
    void reorder.run(moved);
  };

  if (!day) {
    return (
      <EmptyState
        icon={<Sparkles aria-hidden />}
        title="No days in this trip yet"
        description="This trip has no dates set up. Open trip settings to check its dates."
        action={
          <Button asChild>
            <Link href={`/trips/${tripId}/settings`}>Open settings</Link>
          </Button>
        }
      />
    );
  }

  const warnings = energy && schedule ? computeAllWarnings(energy, schedule, roster.map((r) => paceById.get(r.profile.id)!), day) : [];
  const needsLightening = energy && schedule ? dayNeedsLightening(energy, schedule, paces, day) : false;
  const myPace = paceById.get(me.id)!;

  return (
    <div className="space-y-6">
      {/* Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">Shared itinerary</p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide sm:text-5xl">
            {day.title || `Day ${dayNumber}`}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">Day {dayNumber} of {sortedDays.length}</span>
            <span aria-hidden>·</span>
            <span>{formatDayDate(day.date)}</span>
            {day.date === today ? (
              <span className="rounded-full border-2 border-line bg-sun px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-sun-foreground shadow-hard-xs">
                Today
              </span>
            ) : null}
            {day.delayMinutes > 0 ? (
              <span className="rounded-full border-2 border-line bg-primary px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary-foreground shadow-hard-xs">
                Running {formatDuration(day.delayMinutes)} late
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage ? (
            <>
              <Button variant="outline" onClick={() => setDaySettingsOpen(true)}>
                <Settings2 aria-hidden /> Day settings
              </Button>
              <Button
                onClick={() => {
                  setEditingItem(null);
                  setItemDialogOpen(true);
                }}
              >
                <Plus aria-hidden /> Add stop
              </Button>
            </>
          ) : (
            <p className="max-w-xs text-right text-xs leading-snug text-muted-foreground">
              Mark yourself in or out of any stop. Ask a planner if something on the plan needs changing.
            </p>
          )}
        </div>
      </div>

      {showShareBanner && isOwner ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow text-primary">Trip ready — invite your group</p>
            <Button type="button" size="sm" variant="ghost" onClick={dismissShareBanner}>
              <X aria-hidden /> Dismiss
            </Button>
          </div>
          <TripShareCard tripId={tripId} tripName={trip.name} />
        </div>
      ) : null}

      {/* Day ticket selector */}
      <div>
        <div className="scrollbar-none -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 pt-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Choose a day">
          {sortedDays.map((d, i) => {
            const load = energyByDay[d.id]?.load ?? 0;
            const count = items.filter((it) => it.dayId === d.id && it.status === "confirmed").length;
            const active = d.id === day.id;
            const isToday = d.date === today;
            return (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Day ${i + 1}, ${formatDayDate(d.date)}${isToday ? ", today" : ""}${d.title ? `, ${d.title}` : ""}, ${count} stops`}
                onClick={() => setSelectedDayId(d.id)}
                className={cn(
                  "group relative w-44 shrink-0 snap-start rounded-2xl border-2 border-line p-4 text-left transition-[transform,box-shadow,background-color] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-48",
                  active
                    ? "-translate-y-0.5 bg-foreground text-background shadow-hard"
                    : "bg-card text-card-foreground shadow-hard-xs hover:-translate-y-0.5 hover:shadow-hard",
                )}
              >
                <span aria-hidden className={cn("absolute inset-x-0 top-0 h-1.5 rounded-t-[14px]", active ? "bg-lime" : isToday ? "bg-sun" : "bg-primary/70")} />
                <span className="flex items-start justify-between gap-2">
                  <span>
                    <span className={cn("block font-mono text-[10px] font-semibold uppercase tracking-[0.16em]", active ? "text-background/70" : "text-muted-foreground")}>
                      {isToday ? "Today" : `Day ${String(i + 1).padStart(2, "0")}`}
                    </span>
                    <span className="mt-1 block font-display text-2xl uppercase leading-none tracking-wide">Day {i + 1}</span>
                  </span>
                  <span className={cn("flex size-8 items-center justify-center rounded-lg border-2 border-line font-mono text-[11px] font-bold shadow-hard-xs", active ? "bg-lime text-lime-foreground" : "bg-sun text-sun-foreground")}>
                    {load}
                  </span>
                </span>
                <span className={cn("mt-2.5 block font-mono text-[11px] font-medium", active ? "text-background/80" : "text-muted-foreground")}>
                  {formatDayDate(d.date)} · {d.startTime}
                </span>
                <span className="mt-1 flex items-center justify-between gap-2">
                  <span className="block truncate text-sm font-bold leading-tight">{d.title || `${count} ${count === 1 ? "stop" : "stops"}`}</span>
                </span>
                {isToday && active ? (
                  <span aria-hidden className="absolute -right-2 -top-2 flex size-6 items-center justify-center rounded-full border-2 border-line bg-sun text-sun-foreground">
                    <Check className="size-3.5" strokeWidth={3.5} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {!canManage && day.delayMinutes > 0 ? (
        <InlineAlert tone="warning" title={`This day is running ${formatDuration(day.delayMinutes)} late`}>
          Flexible stops have shifted later; timed bookings stay at their booked time.{" "}
          <Link href={`/trips/${tripId}/plan-b`} className="font-semibold underline underline-offset-2">
            Ask Plan B to rebuild the day →
          </Link>
        </InlineAlert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        {/* Timeline */}
        <section aria-label={`Day ${dayNumber} schedule`} className="space-y-4">
          {day.notes ? (
            <p className="rounded-xl border-2 border-dashed border-line/30 bg-muted/40 px-4 py-3 text-sm leading-relaxed">
              <span className="eyebrow mr-2 text-muted-foreground">Day note</span>
              {day.notes}
            </p>
          ) : null}

          {confirmed.length === 0 ? (
            <EmptyState
              tone="dashed"
              icon={<Clock aria-hidden />}
              title="Nothing planned for this day yet"
              description={
                canManage
                  ? "Add a stop from the ideas the group has collected, or type one in by hand. Fixed bookings stay pinned to their time."
                  : "No stops yet. Suggest an idea and the planners can add it to this day."
              }
              action={
                canManage ? (
                  <Button
                    onClick={() => {
                      setEditingItem(null);
                      setItemDialogOpen(true);
                    }}
                  >
                    <Plus aria-hidden /> Add the first stop
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link href={`/trips/${tripId}/ideas`}>
                      <Sparkles aria-hidden /> Browse ideas
                    </Link>
                  </Button>
                )
              }
            />
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={confirmed.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <ol className="space-y-3">
                  {confirmed.map((item, index) => {
                    const stop = schedule?.stops.find((s) => s.item.id === item.id);
                    return (
                      <SortableStop
                        key={item.id}
                        item={item}
                        stop={stop}
                        index={index}
                        canManage={canManage}
                        myUserId={me.id}
                        allParticipants={participants.filter((p) => p.itemId === item.id)}
                        roster={roster}
                        nameOf={nameOf}
                        draggable={canManage && confirmed.length > 1}
                        onEdit={() => {
                          setEditingItem(item);
                          setItemDialogOpen(true);
                        }}
                      />
                    );
                  })}
                </ol>
              </SortableContext>
            </DndContext>
          )}

          {cancelled.length > 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-line/35 bg-muted/25 p-4">
              <p className="eyebrow text-muted-foreground">Cancelled stops · {cancelled.length}</p>
              <ul className="mt-3 space-y-2">
                {cancelled.map((item) => (
                  <CancelledRow key={item.id} item={item} canManage={canManage} />
                ))}
              </ul>
            </div>
          ) : null}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              Fixed start times and anchors are respected by the schedule and never moved by Plan B. Times shown are local to {trip.destinationName.split(",")[0]} ({trip.timezone}).
            </span>
          </p>
        </section>

        {/* Right rail */}
        <aside className="space-y-5">
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <div>
                <p className="eyebrow text-muted-foreground">Energy balance</p>
                <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">How heavy is this day?</h2>
              </div>
              <span className="flex size-10 shrink-0 rotate-2 items-center justify-center rounded-xl border-2 border-line bg-sky text-sky-foreground shadow-hard-xs">
                <Users className="size-5" aria-hidden />
              </span>
            </div>
            <div className="space-y-4 px-5 py-4">
              {!energy || !schedule || confirmed.length === 0 ? (
                <p className="rounded-xl border-2 border-dashed border-line/40 bg-muted/30 px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
                  Add stops and the energy meter will estimate walking, activity time, day length and heat against each traveller’s pace.
                </p>
              ) : (
                <>
                  <div>
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <p className="font-display text-3xl uppercase leading-none tracking-wide">{energy.load}<span className="ml-1 font-mono text-sm font-semibold text-muted-foreground">/100</span></p>
                      <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {confirmed.length} stops · {formatDuration(energy.spanMin)} span
                      </p>
                    </div>
                    <EnergyMeter load={energy.load} profile={myPace.energyProfile} />
                  </div>

                  <dl className="grid grid-cols-2 gap-2.5 text-sm sm:grid-cols-4 lg:grid-cols-2">
                    <Stat label="Walking" value={formatDuration(energy.walkMin)} />
                    <Stat label="Transit" value={formatDuration(energy.transitMin)} />
                    <Stat label="At stops" value={formatDuration(energy.activityMin)} />
                    <Stat label="Ends around" value={schedule.endMin !== null ? formatTimeMinutes(schedule.endMin) : "—"} />
                  </dl>

                  {weather ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-line/15 bg-muted/40 px-3.5 py-2.5">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <WeatherIcon code={weather.code} className="size-4.5 text-secondary" />
                        {weatherLabel(weather.code)} · {Math.round(weather.tMinC)}–{Math.round(weather.tMaxC)} °C
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                        {weather.precipProbMax}% rain
                      </span>
                    </div>
                  ) : null}

                  {warnings.length > 0 ? (
                    <div className="space-y-2.5">
                      <p className="eyebrow flex items-center gap-1.5 text-primary">
                        <AlertTriangle className="size-3.5" aria-hidden /> Pace warnings ({warnings.length})
                      </p>
                      <ul className="space-y-2.5">
                        {warnings.map((w, i) => {
                          const profile = roster.find((r) => r.profile.id === w.userId)?.profile;
                          return (
                            <li key={`${w.userId}-${w.code}-${i}`} className="rounded-xl border-2 border-line/20 bg-sun/35 px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                <Avatar name={profile?.displayName ?? "Traveller"} tone={profile?.accent} size="xs" />
                                <p className="text-sm font-bold leading-tight">{profile?.displayName ?? "Traveller"}</p>
                              </div>
                              <p className="mt-1.5 text-sm leading-snug">{w.message}</p>
                              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Fix: {w.fix}</p>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : (
                    <p className="rounded-xl border-2 border-line/15 bg-lime/25 px-3.5 py-2.5 text-sm leading-snug">
                      Within every traveller’s walking limit, start and end times, and energy pace.
                    </p>
                  )}

                  {needsLightening ? (
                    <Button asChild variant="outline" className="w-full">
                      <Link href={`/trips/${tripId}/plan-b?trigger=energy&day=${day.id}`}>
                        <CloudRain aria-hidden /> Ask Plan B for a lighter day
                      </Link>
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </Card>

          <FairnessPanel compact />

          <p className="flex items-start gap-2 rounded-xl border-2 border-dashed border-line/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            <CalendarCog className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Credit for a stop goes to whoever suggested it — currently {fairness.totalCredited} credited {fairness.totalCredited === 1 ? "stop" : "stops"} across {fairness.memberCount} travellers.
            </span>
          </p>
        </aside>
      </div>

      {canManage ? (
        <>
          <ItemDialog open={itemDialogOpen} onOpenChange={setItemDialogOpen} item={editingItem} defaultDayId={day.id} />
          <DaySettingsDialog open={daySettingsOpen} onOpenChange={setDaySettingsOpen} day={day} dayNumber={dayNumber} />
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border-2 border-line/15 bg-muted/35 px-3 py-2">
      <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-extrabold leading-tight">{value}</dd>
    </div>
  );
}

function SortableStop({
  item,
  stop,
  index,
  canManage,
  myUserId,
  allParticipants,
  roster,
  nameOf,
  draggable,
  onEdit,
}: {
  item: ItineraryItem;
  stop: ScheduleStop | undefined;
  index: number;
  canManage: boolean;
  myUserId: string;
  allParticipants: Array<{ itemId: string; userId: string; status: "in" | "out" }>;
  roster: Array<{ profile: { id: string; displayName: string; accent?: string | null } }>;
  nameOf: (id: string | null | undefined) => string;
  draggable: boolean;
  onEdit: () => void;
}) {
  const backend = useBackend();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !draggable });
  const [confirmCancel, setConfirmCancel] = React.useState(false);

  const toggle = useAction(
    (next: "in" | "out") => backend.setParticipation(item.id, next),
    { invalidate: true },
  );
  const cancel = useAction((cancelled: boolean) => backend.cancelItem(item.id, cancelled), {
    success: (_, cancelled) => (cancelled ? "Stop cancelled" : "Stop restored to the plan"),
  });
  const myStatus = allParticipants.find((p) => p.userId === myUserId)?.status ?? "in";
  const outUsers = allParticipants.filter((p) => p.status === "out");

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <li ref={setNodeRef} style={style} className={cn("relative", isDragging && "z-20")}>
      <article
        aria-label={`Stop ${index + 1}: ${item.title}`}
        className={cn(
          "relative rounded-2xl border-2 border-line bg-card p-4 shadow-hard-sm transition-shadow sm:p-5",
          isDragging && "shadow-hard-lg ring-4 ring-lime/70",
          stop?.conflict && "border-destructive",
        )}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 rounded-l-[14px] bg-primary" />
        <div className="flex items-start gap-3 pl-1.5">
          {draggable ? (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Reorder ${item.title}. Press space then arrow keys to move.`}
              className="mt-0.5 flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg border-2 border-line/20 bg-muted/50 text-muted-foreground hover:border-line hover:text-foreground focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
            >
              <GripVertical className="size-4" aria-hidden />
            </button>
          ) : (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-line bg-lime font-mono text-xs font-bold text-lime-foreground shadow-hard-xs">
              {index + 1}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs font-semibold text-foreground">
                  <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                  {stop ? (
                    <>
                      <span>{formatTimeMinutes(stop.startMin)} – {formatTimeMinutes(stop.endMin)}</span>
                      <span className="text-muted-foreground">· {formatDuration(item.durationMinutes)}</span>
                      {stop.waitMin >= 5 ? <span className="text-muted-foreground">· waits {formatDuration(stop.waitMin)}</span> : null}
                    </>
                  ) : (
                    <span>{formatDuration(item.durationMinutes)}</span>
                  )}
                </p>
                <h3 className="mt-1 text-lg font-extrabold leading-tight tracking-tight">
                  {item.title}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="gap-1">
                  <ItemKindIcon kind={item.kind} className="size-3" /> {item.kind === "activity" ? "Activity" : item.kind === "food" ? "Food" : item.kind === "transport" ? "Transport" : item.kind === "stay" ? "Stay" : "Note"}
                </Badge>
                {item.fixedStartTime ? (
                  <Badge variant="sky"><Clock aria-hidden /> Fixed {item.fixedStartTime}</Badge>
                ) : null}
                {item.isFixed ? <Badge variant="default"><Lock aria-hidden /> Anchor</Badge> : null}
                {item.indoor ? <Badge variant="muted">Indoors</Badge> : null}
              </div>
            </div>

            {stop?.conflict ? (
              <p role="alert" className="mt-2.5 flex items-start gap-2 rounded-xl border-2 border-destructive bg-destructive/10 px-3 py-2 text-xs font-semibold leading-snug text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Conflict: you’d arrive {stop.conflictMinutes} min after the fixed {item.fixedStartTime} start. Move the stop or ask Plan B to rebuild the day.
                </span>
              </p>
            ) : null}

            {item.notes ? <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{item.notes}</p> : null}

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
              {item.sourceUserId ? (
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" aria-hidden />
                  {nameOf(item.sourceUserId)}’s idea{item.source === "plan_b" ? " · added by Plan B" : ""}
                </span>
              ) : (
                <span>Added by {nameOf(item.createdBy)}</span>
              )}
              {item.costEstimateMinor !== null ? (
                <span className="font-mono font-semibold">
                  ~{new Intl.NumberFormat("en", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(item.costEstimateMinor / 100)} pp est.
                </span>
              ) : null}
              {outUsers.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <UserMinus className="size-3.5" aria-hidden />
                  Sitting out: {outUsers.map((u) => nameOf(u.userId)).join(", ")}
                </span>
              ) : null}
            </div>

            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t-2 border-dashed border-line/15 pt-3">
              <Button
                type="button"
                size="sm"
                variant={myStatus === "in" ? "lime" : "outline"}
                disabled={toggle.pending}
                aria-pressed={myStatus === "in"}
                onClick={() => void toggle.run(myStatus === "in" ? "out" : "in")}
              >
                {myStatus === "in" ? <Check aria-hidden /> : <UserPlus aria-hidden />}
                {myStatus === "in" ? "I’m in" : "I’m out — count me in"}
              </Button>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {roster.filter((r) => (allParticipants.find((p) => p.userId === r.profile.id)?.status ?? "in") === "in").length} of {roster.length} in
              </span>
              <span className="ml-auto flex flex-wrap items-center gap-1.5">
                {canManage ? (
                  <>
                    <Button type="button" size="sm" variant="ghost" onClick={onEdit}>
                      <Pencil aria-hidden /> Edit
                    </Button>
                    {confirmCancel ? (
                      <span className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={cancel.pending}
                          onClick={() => void cancel.run(true)}
                        >
                          {cancel.pending ? <Spinner className="size-3.5" /> : <X aria-hidden />} Cancel stop
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmCancel(false)}>
                          Keep
                        </Button>
                      </span>
                    ) : (
                      <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmCancel(true)}>
                        <X aria-hidden /> Cancel stop
                      </Button>
                    )}
                  </>
                ) : null}
              </span>
            </div>
          </div>
        </div>
      </article>
    </li>
  );
}

function CancelledRow({ item, canManage }: { item: ItineraryItem; canManage: boolean }) {
  const backend = useBackend();
  const restore = useAction(() => backend.cancelItem(item.id, false), { success: "Stop restored to the plan" });
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-line/15 bg-card px-3 py-2.5">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border-2 border-line/30 bg-muted text-muted-foreground">
        <Undo2 className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold line-through decoration-line/50">{item.title}</span>
        <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Cancelled · {formatDuration(item.durationMinutes)}
        </span>
      </span>
      {canManage ? (
        <Button type="button" size="sm" variant="outline" disabled={restore.pending} onClick={() => void restore.run()}>
          {restore.pending ? <Spinner className="size-3.5" /> : <RotateCcw aria-hidden />} Restore
        </Button>
      ) : null}
    </li>
  );
}
