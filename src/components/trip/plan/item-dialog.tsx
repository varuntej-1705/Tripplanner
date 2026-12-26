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
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit stop" : "Add stop"}</DialogTitle>
        <DialogDescription>
          {editing ? "Update the details for this stop." : `Search a place in ${parsedCity || trip.destinationName} or enter it manually.`}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4" noValidate>
        {/* Simple Place Picker */}
        <div className="space-y-1.5">
          <Label htmlFor="item-place-input">Place (optional)</Label>

          {activePlaceLabel ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-line bg-lime/20 px-3 py-2.5">
              <div className="flex min-w-0 items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold leading-tight">{activePlaceLabel}</p>
                  {activePlaceAddress ? (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{activePlaceAddress}</p>
                  ) : null}
                </div>
              </div>
              <Button type="button" variant="ghost" size="iconXs" aria-label="Remove place" onClick={clearPlace}>
                <X className="size-3.5" aria-hidden />
              </Button>
            </div>
          ) : editing ? (
            <Select value={placeId || "none"} onValueChange={(v) => (v === "none" ? clearPlace() : selectSavedPlace(v))}>
              <SelectTrigger id="item-place-input">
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
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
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
                  placeholder={`Search places in ${parsedCity || trip.destinationName}`}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={searching || !online}
                  onClick={() => void runSearch({ offset: 0, append: false, query: searchInput })}
                >
                  {searching ? <Spinner className="size-4" /> : <Search className="size-4" aria-hidden />}
                  Search
                </Button>
              </div>

              {places.length > 0 && !resultsOpen ? (
                <Select value="none" onValueChange={(v) => (v === "none" ? clearPlace() : selectSavedPlace(v))}>
                  <SelectTrigger aria-label="Pick from saved trip places" className="h-9 text-xs text-muted-foreground">
                    <SelectValue placeholder="Or pick a saved place" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Or pick a saved place ({places.length})</SelectItem>
                    {places.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              {resultsOpen ? (
                <div className="rounded-xl border-2 border-line/20 bg-card p-2">
                  {searchError ? (
                    <p className="px-2 py-2 text-xs font-medium text-destructive">{searchError}</p>
                  ) : searching ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                      <Spinner label="Searching" /> Searching…
                    </div>
                  ) : searchResults.length === 0 ? (
                    <p className="px-2 py-3 text-center text-xs text-muted-foreground">No places found. Try another name.</p>
                  ) : (
                    <ul className="max-h-44 space-y-1 overflow-y-auto">
                      {searchResults.map((place) => (
                        <li key={place.id}>
                          <button
                            type="button"
                            onClick={() => selectDiscoveredPlace(place)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{place.name}</span>
                              {place.address ? (
                                <span className="block truncate text-xs text-muted-foreground">{place.address}</span>
                              ) : null}
                            </span>
                            <Check className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/10 px-1 pt-2">
                    <span className="text-[10px] text-muted-foreground">
                      <a href={ATTRIBUTION_GEOAPIFY.href} target="_blank" rel="noreferrer" className="underline">
                        Geoapify
                      </a>{" "}
                      ·{" "}
                      <a href={ATTRIBUTION_OSM.href} target="_blank" rel="noreferrer" className="underline">
                        OpenStreetMap
                      </a>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {pageInfo?.hasMore && pageInfo.nextOffset !== null ? (
                        <button
                          type="button"
                          disabled={loadingMore}
                          onClick={() => void runSearch({ offset: pageInfo.nextOffset!, append: true, query: searchInput })}
                          className="text-xs font-semibold text-secondary hover:underline disabled:opacity-50"
                        >
                          {loadingMore ? "Loading…" : "Load more"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setResultsOpen(false)}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Title */}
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
            placeholder="e.g. Borra Caves"
            aria-invalid={!!errors.title || undefined}
          />
          {errors.title ? <FieldError>{errors.title}</FieldError> : null}
        </div>

        {/* Day + Duration */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="item-day">Day</Label>
            <Select value={dayId} onValueChange={setDayId}>
              <SelectTrigger id="item-day">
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

        {/* Type + Cost */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="item-kind">Type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as ItemKind)}>
              <SelectTrigger id="item-kind">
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
            <Label htmlFor="item-cost">Cost ({trip.currency}, optional)</Label>
            <Input
              id="item-cost"
              inputMode="decimal"
              placeholder="e.g. 250"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              aria-invalid={!!errors.cost || undefined}
            />
            {errors.cost ? <FieldError>{errors.cost}</FieldError> : null}
          </div>
        </div>

        {/* Collapsible More options */}
        <div className="border-t border-line/15 pt-2">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="flex w-full items-center justify-between py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>More options{hasMoreDetails && !showMore ? " · added" : ""}</span>
            <ChevronDown className={cn("size-4 transition-transform", showMore && "rotate-180")} aria-hidden />
          </button>

          {showMore ? (
            <div className="mt-2.5 space-y-3.5 pb-1">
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
                <span className="text-sm font-medium">Keep fixed when plans change</span>
                <Switch checked={isFixed} onCheckedChange={setIsFixed} aria-label="Keep fixed when plans change" />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">Indoor place</span>
                <Switch checked={indoor} onCheckedChange={setIndoor} aria-label="Indoor place" />
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-wrap items-center justify-between gap-2 border-t border-line/15 pt-4 sm:justify-between">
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
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {save.pending ? "Saving…" : editing ? "Save" : "Add stop"}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
