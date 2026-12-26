"use client";

import * as React from "react";
import { Check, ChevronDown, Loader2, MapPin, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { minorToInput, parseAmountToMinor } from "@/lib/domain/money";
import { formatDayDate, isValidTime } from "@/lib/domain/time";
import { ITEM_KIND_LABELS, type ItemKind, type ItineraryItem } from "@/lib/data/types";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OSM,
  type CityBoundary,
  type CityResolveResponse,
  type DiscoveredPlace,
  type PlacesPageInfo,
  type PlacesPageResponse,
} from "@/lib/places-types";
import { cn } from "@/lib/utils";
import { useTrip } from "../trip-context";

const KINDS: ItemKind[] = ["activity", "food", "transport", "stay", "note"];
const SEARCH_PAGE_SIZE = 8;

function parseCityState(destinationName: string): { city: string; state: string } {
  const parts = destinationName
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return { city: parts[0], state: parts[1] };
  return { city: destinationName.trim(), state: "" };
}

function kindFromCategory(category: string): ItemKind {
  if (category === "food") return "food";
  if (category === "transport") return "transport";
  if (category === "stay") return "stay";
  return "activity";
}

export function ItemDialog({
  open,
  onOpenChange,
  item,
  defaultDayId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item?: ItineraryItem | null;
  defaultDayId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ItemDialogForm
          key={`${item?.id ?? "new"}:${defaultDayId}`}
          item={item}
          defaultDayId={defaultDayId}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function ItemDialogForm({
  item,
  defaultDayId,
  onOpenChange,
}: {
  item?: ItineraryItem | null;
  defaultDayId: string;
  onOpenChange: (v: boolean) => void;
}) {
  const backend = useBackend();
  const online = useOnline();
  const { bundle, tripId, placeById } = useTrip();
  const { trip, days, places } = bundle;
  const editing = !!item;
  const { city: parsedCity, state: parsedState } = React.useMemo(
    () => parseCityState(trip.destinationName),
    [trip.destinationName],
  );

  // Core fields
  const [title, setTitle] = React.useState(() => item?.title ?? "");
  const [autoFilledTitle, setAutoFilledTitle] = React.useState<string | null>(null);
  const [kind, setKind] = React.useState<ItemKind>(() => item?.kind ?? "activity");
  const [dayId, setDayId] = React.useState(() => item?.dayId ?? defaultDayId);
  const [duration, setDuration] = React.useState(() => String(item?.durationMinutes ?? 60));
  const [cost, setCost] = React.useState(() =>
    item && item.costEstimateMinor !== null ? minorToInput(item.costEstimateMinor, trip.currency) : "",
  );

  // Optional fields (collapsed by default for a cleaner form)
  const [showMore, setShowMore] = React.useState(() =>
    Boolean(item?.fixedStartTime || item?.isFixed || item?.indoor || item?.notes),
  );
  const [fixedStartTime, setFixedStartTime] = React.useState(() => item?.fixedStartTime ?? "");
  const [isFixed, setIsFixed] = React.useState(() => item?.isFixed ?? false);
  const [indoor, setIndoor] = React.useState(() => item?.indoor ?? false);
  const [notes, setNotes] = React.useState(() => item?.notes ?? "");

  // Place selection (either an existing saved place ID or a newly picked Geoapify place)
  const [placeId, setPlaceId] = React.useState(() =>
    item?.placeId && placeById.has(item.placeId) ? item.placeId : "",
  );
  const [selectedNewPlace, setSelectedNewPlace] = React.useState<DiscoveredPlace | null>(null);
  const [entryMode, setEntryMode] = React.useState<"search" | "manual">(() =>
    editing || !online ? "manual" : "search",
  );

  // Simple live search state
  const [searchInput, setSearchInput] = React.useState("");
  const [resultsOpen, setResultsOpen] = React.useState(false);
  const [cityBoundary, setCityBoundary] = React.useState<CityBoundary | null>(null);
  const [searchResults, setSearchResults] = React.useState<DiscoveredPlace[]>([]);
  const [pageInfo, setPageInfo] = React.useState<PlacesPageInfo | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const reqSeqRef = React.useRef(0);

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const resolveBoundary = React.useCallback(async (): Promise<CityBoundary> => {
    if (cityBoundary) return cityBoundary;
    const fallback: CityBoundary = {
      name: parsedCity || trip.destinationName,
      state: parsedState,
      lat: trip.destinationLat,
      lng: trip.destinationLng,
      placeId: null,
      bbox: null,
      boundaryMode: "circle",
    };
    if (!online || !parsedState) {
      setCityBoundary(fallback);
      return fallback;
    }
    try {
      const params = new URLSearchParams({ mode: "resolve", city: parsedCity, state: parsedState });
      const res = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as CityResolveResponse;
      const resolved = res.ok && data.city ? data.city : fallback;
      setCityBoundary(resolved);
      return resolved;
    } catch {
      setCityBoundary(fallback);
      return fallback;
    }
  }, [cityBoundary, online, parsedCity, parsedState, trip.destinationName, trip.destinationLat, trip.destinationLng]);

  const runSearch = React.useCallback(
    async (opts: { offset: number; append: boolean; query: string }) => {
      if (!online) {
        setSearchError("You’re offline. Type a stop title below instead.");
        return;
      }
      const reqId = ++reqSeqRef.current;
      if (opts.append) setLoadingMore(true);
      else setSearching(true);
      setSearchError(null);
      setResultsOpen(true);

      try {
        const b = await resolveBoundary();
        const params = new URLSearchParams({
          mode: "places",
          city: b.name,
          state: parsedState || b.state,
          category: "all",
          limit: String(SEARCH_PAGE_SIZE),
          offset: String(opts.offset),
          lat: String(b.lat),
          lng: String(b.lng),
        });
        if (b.placeId) params.set("placeId", b.placeId);
        if (b.bbox) params.set("bbox", b.bbox.join(","));
        if (opts.append && b.boundaryMode) params.set("boundaryMode", b.boundaryMode);
        if (opts.query.trim()) params.set("q", opts.query.trim());

        const res = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
        const body = (await res.json()) as PlacesPageResponse & { message?: string };
        if (reqId !== reqSeqRef.current) return;
        if (!res.ok) throw new Error(body?.message || "Couldn’t load places.");

        setCityBoundary(body.boundary);
        setPageInfo(body.page);
        setSearchResults((prev) => {
          if (!opts.append) return body.places;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...body.places.filter((p) => !seen.has(p.id))];
        });
      } catch (err) {
        if (reqId !== reqSeqRef.current) return;
        setSearchError(err instanceof Error ? err.message : "Couldn’t load places.");
      } finally {
        if (reqId === reqSeqRef.current) {
          setSearching(false);
          setLoadingMore(false);
        }
      }
    },
    [online, resolveBoundary, parsedState],
  );

  const save = useAction(
    async (payload: {
      title: string;
      kind: ItemKind;
      dayId: string;
      durationMinutes: number;
      fixedStartTime: string | null;
      isFixed: boolean;
      indoor: boolean;
      notes: string | null;
      costEstimateMinor: number | null;
      placeId: string | null;
      newPlace: {
        name: string;
        category: DiscoveredPlace["category"];
        address: string | null;
        lat: number;
        lng: number;
        indoor: boolean;
      } | null;
    }) => {
      if (item) {
        await backend.updateItem(item.id, {
          title: payload.title,
          kind: payload.kind,
          dayId: payload.dayId,
          durationMinutes: payload.durationMinutes,
          fixedStartTime: payload.fixedStartTime,
          isFixed: payload.isFixed,
          indoor: payload.indoor,
          notes: payload.notes,
          costEstimateMinor: payload.costEstimateMinor,
          placeId: payload.placeId,
        });
      } else {
        await backend.createItem({
          tripId,
          title: payload.title,
          kind: payload.kind,
          dayId: payload.dayId,
          durationMinutes: payload.durationMinutes,
          fixedStartTime: payload.fixedStartTime,
          isFixed: payload.isFixed,
          indoor: payload.indoor,
          notes: payload.notes,
          costEstimateMinor: payload.costEstimateMinor,
          placeId: payload.placeId,
          newPlace: payload.newPlace,
        });
      }
    },
    { success: editing ? "Stop updated" : "Stop added", onSuccess: () => onOpenChange(false) },
  );

  const remove = useAction((itemId: string) => backend.deleteItem(itemId), {
    success: "Stop deleted",
    onSuccess: () => onOpenChange(false),
  });

  const clearPlace = () => {
    setPlaceId("");
    setSelectedNewPlace(null);
  };

  const selectSavedPlace = (id: string) => {
    setPlaceId(id);
    setSelectedNewPlace(null);
    setResultsOpen(false);
    const place = placeById.get(id);
    if (!place || editing) return;
    if (!title.trim() || title === autoFilledTitle) {
      setTitle(place.name);
      setAutoFilledTitle(place.name);
    }
    setKind(kindFromCategory(place.category));
    setIndoor(place.indoor);
    if (place.estimatedDurationMinutes) setDuration(String(place.estimatedDurationMinutes));
    if (place.estimatedCostMinor !== null) setCost(minorToInput(place.estimatedCostMinor, trip.currency));
    setEntryMode("manual");
  };

  const selectDiscoveredPlace = (place: DiscoveredPlace) => {
    setSelectedNewPlace(place);
    setPlaceId("");
    setResultsOpen(false);
    setSearchInput("");
    if (!title.trim() || title === autoFilledTitle) {
      setTitle(place.name.slice(0, 120));
      setAutoFilledTitle(place.name.slice(0, 120));
    }
    setKind(kindFromCategory(place.category));
    setIndoor(place.indoor);
    setEntryMode("manual");
    setErrors((prev) => {
      if (!prev.title) return prev;
      const next = { ...prev };
      delete next.title;
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmed = title.trim();
    if (!trimmed) next.title = "Enter a title for this stop.";
    else if (trimmed.length > 120) next.title = "Keep it under 120 characters.";

    const dur = Number(duration);
    if (duration.trim() === "" || !Number.isFinite(dur) || !Number.isInteger(dur) || dur < 0 || dur > 1440) {
      next.duration = "Enter minutes between 0 and 1440.";
    }

    const trimmedTime = fixedStartTime.trim();
    if (trimmedTime && !isValidTime(trimmedTime)) {
      next.fixedStartTime = "Use HH:MM format (e.g. 10:30).";
      setShowMore(true);
    }

    let costMinor: number | null = null;
    if (cost.trim()) {
      const parsed = parseAmountToMinor(cost, trip.currency);
      if (parsed === null) next.cost = "Enter a valid amount (e.g. 250).";
      else costMinor = parsed;
    }

    if (notes.trim().length > 400) {
      next.notes = "Keep notes under 400 characters.";
      setShowMore(true);
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      title: trimmed,
      kind,
      dayId,
      durationMinutes: dur,
      fixedStartTime: trimmedTime || null,
      isFixed,
      indoor,
      notes: notes.trim() || null,
      costEstimateMinor: costMinor,
      placeId: placeId || null,
      newPlace:
        !editing && selectedNewPlace
          ? {
              name: selectedNewPlace.name.slice(0, 80),
              category: selectedNewPlace.category,
              address: selectedNewPlace.address ? selectedNewPlace.address.slice(0, 160) : null,
              lat: selectedNewPlace.lat,
              lng: selectedNewPlace.lng,
              indoor: selectedNewPlace.indoor,
            }
          : null,
    });
  };

  const linkedExpenses = item ? bundle.expenses.filter((e) => e.itineraryItemId === item.id).length : 0;
  const canDelete = editing && item?.source === "manual" && linkedExpenses === 0;
  const savedPlace = placeId ? placeById.get(placeId) : null;
  const activePlaceLabel = selectedNewPlace?.name ?? savedPlace?.name ?? null;
  const activePlaceAddress = selectedNewPlace?.address ?? savedPlace?.address ?? null;
  const hasMoreDetails = Boolean(fixedStartTime.trim() || isFixed || indoor || notes.trim());

  return (
    <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md sm:p-0">
      <form onSubmit={submit} className="flex max-h-[88dvh] flex-col" noValidate>
        {/* Fixed header */}
        <DialogHeader className="shrink-0 border-b border-line/60 px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
          <DialogTitle>{editing ? "Edit stop" : "Add a stop"}</DialogTitle>
          <DialogDescription className="text-[13px]">
            {editing
              ? "Update details for this stop."
              : `In ${parsedCity || trip.destinationName}.`}
          </DialogDescription>
        </DialogHeader>

        {/* Clean scrollable body */}
        <div className="scrollbar-none flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {!editing && !activePlaceLabel ? (
            <div
              role="tablist"
              aria-label="How to add a stop"
              className="grid grid-cols-2 rounded-2xl border border-line/60 bg-muted/60 p-1"
            >
              {(
                [
                  { key: "search", label: "Search place" },
                  { key: "manual", label: "Enter manually" },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.key}
                  type="button"
                  role="tab"
                  aria-selected={entryMode === mode.key}
                  onClick={() => setEntryMode(mode.key)}
                  className={cn(
                    "h-9 rounded-xl text-[13px] font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                    entryMode === mode.key
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          ) : null}

          {/* Attached place pill */}
          {activePlaceLabel ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/35 bg-primary/10 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary">
                  <MapPin className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium leading-tight text-foreground">{activePlaceLabel}</p>
                  {activePlaceAddress ? (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{activePlaceAddress}</p>
                  ) : null}
                </div>
              </div>
              <Button type="button" variant="ghost" size="iconXs" aria-label="Remove place" onClick={clearPlace}>
                <X className="size-3.5" aria-hidden />
              </Button>
            </div>
          ) : null}

          {/* Mode 1: Search place */}
          {!editing && !activePlaceLabel && entryMode === "search" ? (
            <div className="space-y-4">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    id="item-place-input"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void runSearch({ offset: 0, append: false, query: searchInput });
                      }
                    }}
                    placeholder={`Search in ${parsedCity || trip.destinationName}`}
                    className="pl-10"
                    autoFocus
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 shrink-0 rounded-xl px-4"
                  disabled={searching || !online}
                  onClick={() => void runSearch({ offset: 0, append: false, query: searchInput })}
                >
                  {searching ? <Spinner className="size-4" /> : "Find"}
                </Button>
              </div>

              {resultsOpen ? (
                <div className="overflow-hidden rounded-2xl border border-line/70 bg-muted/25">
                  {searchError ? (
                    <p className="px-4 py-4 text-[13px] text-destructive">{searchError}</p>
                  ) : searching ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-muted-foreground">
                      <Spinner label="Searching" /> Finding places…
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-4 py-6 text-center">
                      <p className="text-[13px] text-muted-foreground">No matching places found.</p>
                      <button
                        type="button"
                        onClick={() => setEntryMode("manual")}
                        className="mt-2 text-[13px] font-medium text-primary hover:underline"
                      >
                        Enter stop manually instead
                      </button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-line/50">
                      {searchResults.map((place) => (
                        <li key={place.id}>
                          <button
                            type="button"
                            onClick={() => selectDiscoveredPlace(place)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-foreground">{place.name}</span>
                              {place.address ? (
                                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{place.address}</span>
                              ) : null}
                            </span>
                            <Check className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t border-line/50 bg-card/50 px-3.5 py-2">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      <a href={ATTRIBUTION_GEOAPIFY.href} target="_blank" rel="noreferrer" className="underline">
                        Geoapify
                      </a>{" "}
                      ·{" "}
                      <a href={ATTRIBUTION_OSM.href} target="_blank" rel="noreferrer" className="underline">
                        OSM
                      </a>
                    </span>
                    {pageInfo?.hasMore && pageInfo.nextOffset !== null ? (
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => void runSearch({ offset: pageInfo.nextOffset!, append: true, query: searchInput })}
                        className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                      >
                        {loadingMore ? "Loading…" : "Load more"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {places.length > 0 && !resultsOpen ? (
                <div className="space-y-2">
                  <p className="font-mono text-[11px] text-muted-foreground">Saved on this trip</p>
                  <div className="flex flex-wrap gap-2">
                    {places.slice(0, 8).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectSavedPlace(p.id)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line/70 bg-muted/40 px-3 py-1.5 text-[13px] text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10"
                      >
                        <MapPin className="size-3 shrink-0 text-primary" aria-hidden />
                        <span className="truncate">{p.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="text-center text-xs text-muted-foreground">
                Don’t see your spot?{" "}
                <button
                  type="button"
                  onClick={() => setEntryMode("manual")}
                  className="font-medium text-primary hover:underline"
                >
                  Enter it manually
                </button>
              </p>
            </div>
          ) : (
            /* Mode 2: Manual / details form */
            <div className="space-y-4">
              {editing && !activePlaceLabel && places.length > 0 ? (
                <div className="space-y-1.5">
                  <Label htmlFor="item-place-input">Saved place (optional)</Label>
                  <Select value={placeId || "none"} onValueChange={(v) => (v === "none" ? clearPlace() : selectSavedPlace(v))}>
                    <SelectTrigger id="item-place-input" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                      <SelectValue placeholder="No pinned place" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No pinned place</SelectItem>
                      {places.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="item-title">Title</Label>
                <Input
                  id="item-title"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setAutoFilledTitle(null);
                  }}
                  maxLength={120}
                  placeholder="e.g. Sunset at the fort"
                  aria-invalid={!!errors.title || undefined}
                />
                {errors.title ? <FieldError>{errors.title}</FieldError> : null}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="item-day">Day</Label>
                  <Select value={dayId} onValueChange={setDayId}>
                    <SelectTrigger id="item-day" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {days.map((d, i) => (
                        <SelectItem key={d.id} value={d.id}>
                          Day {i + 1} · {formatDayDate(d.date)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-duration">Duration (min)</Label>
                  <Input
                    id="item-duration"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1440}
                    step={5}
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    aria-invalid={!!errors.duration || undefined}
                  />
                  {errors.duration ? <FieldError>{errors.duration}</FieldError> : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="item-kind">Type</Label>
                  <Select value={kind} onValueChange={(v) => setKind(v as ItemKind)}>
                    <SelectTrigger id="item-kind" className="h-11 rounded-xl border border-line/80 bg-muted/55">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {ITEM_KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-cost">Cost ({trip.currency})</Label>
                  <Input
                    id="item-cost"
                    inputMode="decimal"
                    placeholder="Optional"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    aria-invalid={!!errors.cost || undefined}
                  />
                  {errors.cost ? <FieldError>{errors.cost}</FieldError> : null}
                </div>
              </div>

              <div className="rounded-2xl border border-line/50 bg-muted/25 px-3.5 py-1">
                <button
                  type="button"
                  onClick={() => setShowMore((v) => !v)}
                  aria-expanded={showMore}
                  className="flex w-full items-center justify-between py-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>More details{hasMoreDetails && !showMore ? " · added" : ""}</span>
                  <ChevronDown className={cn("size-4 transition-transform", showMore && "rotate-180")} aria-hidden />
                </button>

                {showMore ? (
                  <div className="space-y-4 border-t border-line/40 pb-3.5 pt-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="item-fixed-time">Start time (optional)</Label>
                      <Input
                        id="item-fixed-time"
                        type="time"
                        value={fixedStartTime}
                        onChange={(e) => setFixedStartTime(e.target.value)}
                        className="max-w-44"
                        aria-invalid={!!errors.fixedStartTime || undefined}
                      />
                      {errors.fixedStartTime ? <FieldError>{errors.fixedStartTime}</FieldError> : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="item-notes">Notes (optional)</Label>
                      <Textarea
                        id="item-notes"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        maxLength={400}
                        rows={2}
                        placeholder="Meeting point, booking code, tips…"
                        aria-invalid={!!errors.notes || undefined}
                      />
                      {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] text-foreground/90">Keep fixed when plans change</span>
                      <Switch checked={isFixed} onCheckedChange={setIsFixed} aria-label="Keep fixed when plans change" />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] text-foreground/90">Indoor place</span>
                      <Switch checked={indoor} onCheckedChange={setIndoor} aria-label="Indoor place" />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Sticky footer with one primary action */}
        <DialogFooter className="mt-0 shrink-0 flex-row items-center justify-between gap-2 border-t border-line/60 bg-card px-5 py-4 sm:px-6">
          <div>
            {editing && item && canDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={remove.pending}
                    onClick={() => void remove.run(item.id)}
                  >
                    {remove.pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />}
                    Confirm
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="px-2 text-destructive hover:text-destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="size-4" aria-hidden /> Delete
                </Button>
              )
            ) : (
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            )}
          </div>

          <Button
            type="submit"
            disabled={save.pending || (!editing && entryMode === "search" && !activePlaceLabel)}
            className="min-w-28"
          >
            {save.pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {save.pending ? "Saving…" : editing ? "Save changes" : "Add stop"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
