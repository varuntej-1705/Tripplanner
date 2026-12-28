"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  CloudRain,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Shuffle,
  Sparkles,
  UserPlus,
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
import { CityBookDialog, type CityBookAddPayload } from "@/components/city-book";
import { DaySettingsDialog } from "@/components/trip/plan/day-settings-dialog";
import { IdeasView } from "@/components/trip/plan/ideas-view";
import { ItemDialog } from "@/components/trip/plan/item-dialog";
import { MapView } from "@/components/trip/plan/map-view";
import { SplitRegroupCard } from "@/components/trip/plan/split-regroup-card";
import { TripShareCard } from "@/components/trip/trip-share-card";
import { useTrip } from "@/components/trip/trip-context";
import { EnergyMeter } from "@/components/trip/ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Spinner } from "@/components/ui/feedback";
import { useAction, useBackend } from "@/lib/hooks/provider";
import { computeAllWarnings, dayNeedsLightening } from "@/lib/domain/energy";
import type { ScheduleStop } from "@/lib/domain/schedule";
import { formatDayDate, formatDuration, formatTimeMinutes, todayInTimezone } from "@/lib/domain/time";
import { isWetCode, weatherLabel } from "@/lib/domain/weather";
import { ITEM_KIND_LABELS, type ItineraryItem } from "@/lib/data/types";
import { cn } from "@/lib/utils";

type PlanView = "schedule" | "map" | "ideas";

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
    schedules,
    nameOf,
  } = useTrip();
  const backend = useBackend();
  const { trip, days, items, participants, paces, proposals, suggestions } = bundle;
  const completedItemIds = React.useMemo(
    () => new Set((bundle.completions ?? []).map((c) => c.itemId)),
    [bundle.completions],
  );
  const sortedDays = React.useMemo(() => [...days].sort((a, b) => a.date.localeCompare(b.date)), [days]);

  const today = todayInTimezone(trip.timezone);
  const [view, setView] = React.useState<PlanView>("schedule");
  const [selectedDayId, setSelectedDayId] = React.useState<string>(() => {
    const todayDay = sortedDays.find((d) => d.date === today);
    return todayDay?.id ?? sortedDays[0]?.id ?? "";
  });
  const day = sortedDays.find((d) => d.id === selectedDayId) ?? sortedDays[0];
  const dayNumber = day ? sortedDays.findIndex((d) => d.id === day.id) + 1 : 0;

  const [itemDialogOpen, setItemDialogOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<ItineraryItem | null>(null);
  const [daySettingsOpen, setDaySettingsOpen] = React.useState(false);
  const [cityBookOpen, setCityBookOpen] = React.useState(false);
  const [showShareBanner, setShowShareBanner] = React.useState(false);

  const cityBookParts = React.useMemo(() => {
    const parts = trip.destinationName.split(",").map((p) => p.trim()).filter(Boolean);
    return { city: parts[0] ?? trip.destinationName, state: parts[1] ?? "" };
  }, [trip.destinationName]);

  const existingIdeaNames = React.useMemo(() => {
    const placeNameById = new Map(bundle.places.map((p) => [p.id, p.name]));
    return new Set([
      ...suggestions
        .map((s) => placeNameById.get(s.placeId)?.toLowerCase() ?? "")
        .filter(Boolean),
      ...items.filter((i) => i.status === "confirmed").map((i) => i.title.toLowerCase()),
    ]);
  }, [bundle.places, suggestions, items]);

  const addFromCityBook = useAction(
    (payload: CityBookAddPayload) =>
      backend.addSuggestion({
        tripId,
        name: payload.name,
        category: payload.category,
        address: payload.address ? payload.address.slice(0, 160) : null,
        lat: payload.lat,
        lng: payload.lng,
        externalUrl: payload.externalUrl ? payload.externalUrl.slice(0, 500) : null,
        indoor: false,
        preferredDayId: day?.id ?? null,
        pitch: payload.notes ? payload.notes.slice(0, 220) : `Added from ${cityBookParts.city} City Book`,
      }),
    {
      invalidate: true,
      success: (_r, payload) => `Added ${payload.name} to Ideas`,
    },
  );

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("share") === "1") setShowShareBanner(true);
      const requestedView = params.get("view");
      if (requestedView === "map" || requestedView === "ideas" || requestedView === "schedule") {
        setView(requestedView);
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

  const changeView = (next: PlanView) => {
    setView(next);
    const url = new URL(window.location.href);
    if (next === "schedule") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    window.history.replaceState({}, "", url.pathname + url.search);
  };

  const energy = day ? energyByDay[day.id] : undefined;
  const weather = day ? weatherByDayId[day.id] : undefined;
  const schedule = day ? schedules[day.id] : undefined;

  const confirmed = React.useMemo(
    () =>
      day
        ? items
            .filter((i) => i.dayId === day.id && i.status === "confirmed")
            .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
        : [],
    [items, day],
  );
  const cancelled = React.useMemo(
    () => (day ? items.filter((i) => i.dayId === day.id && i.status === "cancelled") : []),
    [items, day],
  );

  const openIdeasCount = suggestions.filter((s) => s.status === "open").length;
  const openPlanBCount = proposals.filter((p) => p.status === "open" && p.dayId).length;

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
    void reorder.run(arrayMove(confirmed, oldIndex, newIndex).map((i) => i.id));
  };

  const warnings =
    day && energy && schedule
      ? computeAllWarnings(energy, schedule, roster.map((r) => paceById.get(r.profile.id)!), day)
      : [];
  const needsLightening =
    day && energy && schedule ? dayNeedsLightening(energy, schedule, paces, day) : false;
  const hasConflict = !!schedule?.stops.some((s) => s.conflict);
  const wetWarning = !!weather && isWetCode(weather.code) && weather.precipProbMax >= 55;
  const problemMessage = !day
    ? null
    : openPlanBCount > 0
      ? `${openPlanBCount} plan change ${openPlanBCount === 1 ? "proposal is" : "proposals are"} waiting for a vote.`
      : hasConflict
        ? "One or more stops arrive past a fixed start time."
        : day.delayMinutes > 0
          ? `This day is running ${formatDuration(day.delayMinutes)} behind.`
          : wetWarning
            ? `Rain likely (${weather!.precipProbMax}%). Consider indoor swaps.`
            : needsLightening
              ? "This day looks heavy for someone’s pace."
              : null;

  const myPace = paceById.get(me.id);

  return (
    <div className="space-y-5">
      {/* Plan view switch: Schedule | Map | Ideas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Plan view"
          className="grid w-full grid-cols-3 rounded-2xl border border-line/70 bg-muted/50 p-1 sm:w-auto sm:min-w-72"
        >
          {(
            [
              { key: "schedule", label: "Schedule", badge: 0 },
              { key: "map", label: "Map", badge: 0 },
              { key: "ideas", label: "Ideas", badge: openIdeasCount },
            ] as const
          ).map((tab) => {
            const active = view === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => changeView(tab.key)}
                className={cn(
                  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  active
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {tab.badge > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/20 px-1 font-mono text-[10px] font-bold leading-none text-primary">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Quiet City Book + manual Plan B buttons */}
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCityBookOpen(true)}
            className="gap-1.5"
          >
            <BookOpen className="size-4 text-primary" aria-hidden /> City book
          </Button>
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
            <Link href={day ? `/trips/${tripId}/plan-b?day=${day.id}` : `/trips/${tripId}/plan-b`}>
              <Shuffle className="size-4" aria-hidden /> Change plan
            </Link>
          </Button>
        </div>
      </div>

      {/* Conditional Plan B card: shown ONLY when there is a problem or open vote */}
      {problemMessage ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/40 bg-primary/5 px-4 py-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              {wetWarning ? <CloudRain className="size-4" aria-hidden /> : <AlertTriangle className="size-4" aria-hidden />}
            </span>
            <p className="text-sm leading-snug text-foreground">{problemMessage}</p>
          </div>
          <Link
            href={day ? `/trips/${tripId}/plan-b?day=${day.id}` : `/trips/${tripId}/plan-b`}
            className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open Plan B <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Card>
      ) : null}

      {view === "map" ? (
        <MapView embedded />
      ) : view === "ideas" ? (
        <IdeasView embedded />
      ) : !day ? (
        <EmptyState
          icon={<Sparkles aria-hidden />}
          title="No days in this trip yet"
          description="Check your trip dates in settings."
          action={
            <Button asChild>
              <Link href={`/trips/${tripId}/settings`}>Open settings</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Heading + single main button */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate font-sans text-2xl font-semibold tracking-tight text-foreground">
                {day.title || `Day ${dayNumber}`}
              </h1>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                Day {dayNumber} of {sortedDays.length} · {formatDayDate(day.date)}
                {day.date === today ? " · Today" : ""}
              </p>
            </div>
            {canManage ? (
              <Button
                onClick={() => {
                  setEditingItem(null);
                  setItemDialogOpen(true);
                }}
              >
                <Plus aria-hidden /> Add stop
              </Button>
            ) : null}
          </div>

          {showShareBanner && isOwner ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-primary">Trip ready — invite your friends</p>
                <Button type="button" size="sm" variant="ghost" onClick={dismissShareBanner}>
                  <X aria-hidden /> Dismiss
                </Button>
              </div>
              <TripShareCard tripId={tripId} tripName={trip.name} />
            </div>
          ) : null}

          {/* Compact day pills */}
          <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="tablist" aria-label="Choose a day">
            {sortedDays.map((d, i) => {
              const count = items.filter((it) => it.dayId === d.id && it.status === "confirmed").length;
              const active = d.id === day.id;
              const isToday = d.date === today;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedDayId(d.id)}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-2 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-line/70 bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {isToday ? "Today" : `Day ${i + 1}`} · {formatDayDate(d.date)}
                  {count > 0 ? <span className="ml-1.5 opacity-75">({count})</span> : null}
                </button>
              );
            })}
          </div>

          {/* Schedule list */}
          {confirmed.length === 0 ? (
            <EmptyState
              tone="dashed"
              icon={<Clock aria-hidden />}
              title="No stops for this day"
              description={
                canManage
                  ? "Search a place or enter a stop manually to build the day."
                  : "No stops scheduled yet. Suggest an idea for the group."
              }
              action={
                canManage ? (
                  <Button
                    onClick={() => {
                      setEditingItem(null);
                      setItemDialogOpen(true);
                    }}
                  >
                    <Plus aria-hidden /> Add stop
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => changeView("ideas")}>
                    <Sparkles aria-hidden /> Add idea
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
                        completed={completedItemIds.has(item.id)}
                        canManage={canManage}
                        myUserId={me.id}
                        allParticipants={participants.filter((p) => p.itemId === item.id)}
                        rosterCount={roster.length}
                        currency={trip.currency}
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
            <details className="rounded-2xl border border-line/60 bg-muted/20 px-4 py-3">
              <summary className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-foreground">
                Cancelled stops ({cancelled.length})
              </summary>
              <ul className="mt-3 space-y-2">
                {cancelled.map((item) => (
                  <CancelledRow key={item.id} item={item} canManage={canManage} />
                ))}
              </ul>
            </details>
          ) : null}

          <SplitRegroupCard dayId={day.id} />

          {/* Tucked secondary info: Day settings, Energy balance, Fairness */}
          <details className="rounded-2xl border border-line/60 bg-card/60 px-4 py-3">
            <summary className="flex cursor-pointer items-center justify-between text-sm font-medium text-muted-foreground hover:text-foreground">
              <span>Day details & pace</span>
              <span className="font-mono text-xs">
                {energy ? `${energy.load}/100` : ""}
                {weather ? ` · ${Math.round(weather.tMaxC)}°C` : ""}
              </span>
            </summary>
            <div className="mt-4 space-y-4 border-t border-line/40 pt-4">
              {canManage ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setDaySettingsOpen(true)}>
                  <Settings2 className="size-4" aria-hidden /> Day settings
                </Button>
              ) : null}
              {day.notes ? (
                <p className="text-sm leading-relaxed text-muted-foreground">{day.notes}</p>
              ) : null}
              {energy && myPace && confirmed.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 font-mono text-xs text-muted-foreground">
                    <span>Energy load: {energy.load}/100</span>
                    <span>{formatDuration(energy.walkMin)} walking · {formatDuration(energy.spanMin)} span</span>
                  </div>
                  <EnergyMeter load={energy.load} profile={myPace.energyProfile} />
                  {weather ? (
                    <p className="text-xs text-muted-foreground">
                      {weatherLabel(weather.code)} · {Math.round(weather.tMinC)}–{Math.round(weather.tMaxC)} °C · {weather.precipProbMax}% rain
                    </p>
                  ) : null}
                  {warnings.length > 0 ? (
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                      {warnings.map((w, idx) => (
                        <li key={`${w.userId}-${w.code}-${idx}`}>• {w.message}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <FairnessPanel compact />
            </div>
          </details>

          {canManage ? (
            <>
              <ItemDialog open={itemDialogOpen} onOpenChange={setItemDialogOpen} item={editingItem} defaultDayId={day.id} />
              <DaySettingsDialog open={daySettingsOpen} onOpenChange={setDaySettingsOpen} day={day} dayNumber={dayNumber} />
            </>
          ) : null}
        </div>
      )}

      <CityBookDialog
        open={cityBookOpen}
        onOpenChange={setCityBookOpen}
        tripId={tripId}
        city={cityBookParts.city}
        state={cityBookParts.state}
        lat={trip.destinationLat}
        lng={trip.destinationLng}
        addedNames={existingIdeaNames}
        onAddPlace={async (payload) => {
          await addFromCityBook.run(payload);
        }}
      />
    </div>
  );
}

function SortableStop({
  item,
  stop,
  index,
  completed,
  canManage,
  myUserId,
  allParticipants,
  rosterCount,
  currency,
  nameOf,
  draggable,
  onEdit,
}: {
  item: ItineraryItem;
  stop: ScheduleStop | undefined;
  index: number;
  completed: boolean;
  canManage: boolean;
  myUserId: string;
  allParticipants: Array<{ itemId: string; userId: string; status: "in" | "out" }>;
  rosterCount: number;
  currency: string;
  nameOf: (id: string | null | undefined) => string;
  draggable: boolean;
  onEdit: () => void;
}) {
  const backend = useBackend();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !draggable,
  });
  const [expanded, setExpanded] = React.useState(false);
  const [confirmCancel, setConfirmCancel] = React.useState(false);

  const toggle = useAction(
    (next: "in" | "out") => backend.setParticipation(item.id, next),
    { invalidate: true },
  );
  const complete = useAction((next: boolean) => backend.setItemCompleted(item.id, next), {
    success: (_, next) => (next ? `“${item.title}” marked done` : `“${item.title}” reopened`),
  });
  const cancel = useAction((cancelled: boolean) => backend.cancelItem(item.id, cancelled), {
    success: (_, cancelled) => (cancelled ? "Stop cancelled" : "Stop restored"),
  });

  const myStatus = allParticipants.find((p) => p.userId === myUserId)?.status ?? "in";
  const inCount = Math.max(0, rosterCount - allParticipants.filter((p) => p.status === "out").length);
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <li ref={setNodeRef} style={style} className={cn("relative", isDragging && "z-20")}>
      <article
        className={cn(
          "overflow-hidden rounded-2xl border bg-card transition-shadow",
          stop?.conflict ? "border-destructive/70" : "border-line/70",
          isDragging && "shadow-xl ring-2 ring-primary/50",
        )}
      >
        {/* Compact row: done toggle, time, title, short meta. Tap to open details */}
        <div className="flex items-center gap-2 p-4">
          <button
            type="button"
            aria-pressed={completed}
            aria-label={completed ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`}
            disabled={complete.pending}
            onClick={() => void complete.run(!completed)}
            className={cn(
              "relative flex size-8 shrink-0 items-center justify-center rounded-full border-2 font-mono text-[11px] font-semibold transition-colors after:absolute after:-inset-1.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60",
              completed
                ? "border-primary bg-primary text-primary-foreground"
                : "border-line/70 bg-card text-muted-foreground hover:border-primary hover:text-primary",
            )}
          >
            {completed ? <Check className="size-3.5" aria-hidden /> : index + 1}
          </button>

          {draggable ? (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Reorder ${item.title}`}
              className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-4" aria-hidden />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <p className="font-mono text-xs text-muted-foreground">
                {stop
                  ? `${formatTimeMinutes(stop.startMin)} – ${formatTimeMinutes(stop.endMin)}`
                  : formatDuration(item.durationMinutes)}
                {item.isFixed ? " · Fixed" : ""}
              </p>
              <p
                className={cn(
                  "mt-0.5 truncate font-sans text-base font-medium leading-snug",
                  completed ? "text-muted-foreground line-through decoration-line" : "text-foreground",
                )}
              >
                {item.title}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {ITEM_KIND_LABELS[item.kind]} · {inCount}/{rosterCount} in
                {completed ? " · Done" : ""}
                {stop?.conflict ? " · Time conflict" : ""}
              </p>
            </div>
            <ChevronDown
              className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
              aria-hidden
            />
          </button>
        </div>

        {/* Expanded details on tap */}
        {expanded ? (
          <div className="space-y-3 border-t border-line/50 bg-muted/15 px-4 py-3.5">
            {item.notes ? <p className="text-sm leading-relaxed text-muted-foreground">{item.notes}</p> : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {item.isFixed ? (
                <span className="inline-flex items-center gap-1">
                  <Lock className="size-3.5" aria-hidden /> Anchor stop
                </span>
              ) : null}
              <span>{formatDuration(item.durationMinutes)}</span>
              {item.costEstimateMinor !== null ? (
                <span className="font-mono">
                  ~{new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(item.costEstimateMinor / 100)} pp
                </span>
              ) : null}
              <span>
                {item.sourceUserId ? `${nameOf(item.sourceUserId)}’s idea` : `Added by ${nameOf(item.createdBy)}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant={myStatus === "in" ? "default" : "outline"}
                disabled={toggle.pending}
                onClick={() => void toggle.run(myStatus === "in" ? "out" : "in")}
              >
                {myStatus === "in" ? <Check className="size-3.5" aria-hidden /> : <UserPlus className="size-3.5" aria-hidden />}
                {myStatus === "in" ? "I’m in" : "I’m out"}
              </Button>
              {canManage ? (
                <>
                  <Button type="button" size="sm" variant="outline" onClick={onEdit}>
                    <Pencil className="size-3.5" aria-hidden /> Edit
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
                        {cancel.pending ? <Spinner className="size-3.5" /> : "Confirm"}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmCancel(false)}>
                        Keep
                      </Button>
                    </span>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setConfirmCancel(true)}
                    >
                      Cancel stop
                    </Button>
                  )}
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </article>
    </li>
  );
}

function CancelledRow({ item, canManage }: { item: ItineraryItem; canManage: boolean }) {
  const backend = useBackend();
  const restore = useAction(() => backend.cancelItem(item.id, false), { success: "Stop restored" });
  return (
    <li className="flex items-center justify-between gap-2 rounded-xl border border-line/50 bg-card px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground line-through">
        {item.title}
      </span>
      {canManage ? (
        <Button type="button" size="sm" variant="ghost" disabled={restore.pending} onClick={() => void restore.run()}>
          {restore.pending ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" aria-hidden />} Restore
        </Button>
      ) : null}
    </li>
  );
}
