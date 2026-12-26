"use client";

import * as React from "react";
import { Check, Loader2, MapPin, Plus, Search, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { InlineAlert, Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { formatMoney, minorToInput, parseAmountToMinor } from "@/lib/domain/money";
import { formatDayDate, isValidTime } from "@/lib/domain/time";
import { CATEGORY_LABELS, ITEM_KIND_LABELS, type ItemKind, type ItineraryItem } from "@/lib/data/types";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OSM,
  type CityBoundary,
  type CityResolveResponse,
  type DiscoveredPlace,
  type PlaceCategoryFilter,
  type PlacesPageInfo,
  type PlacesPageResponse,
} from "@/lib/places-types";
import { cn } from "@/lib/utils";
import { useTrip } from "../trip-context";

const KINDS: ItemKind[] = ["activity", "food", "transport", "stay", "note"];
const SEARCH_PAGE_SIZE = 10;

const QUICK_CATEGORIES: Array<{ value: PlaceCategoryFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "sights", label: "Sights" },
  { value: "food", label: "Food" },
  { value: "nature", label: "Nature" },
  { value: "worship", label: "Temples" },
  { value: "shopping", label: "Markets" },
  { value: "stay", label: "Stays" },
];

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
      {/* Fresh form each time the dialog opens, seeded from the stop being edited (or defaults). */}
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
  const { bundle, tripId, dayById, placeById } = useTrip();
  const { trip, days, places } = bundle;
  const editing = !!item;
  const { city: parsedCity, state: parsedState } = React.useMemo(
    () => parseCityState(trip.destinationName),
    [trip.destinationName],
  );

  const [title, setTitle] = React.useState(() => item?.title ?? "");
  const [autoFilledTitle, setAutoFilledTitle] = React.useState<string | null>(null);
  const [kind, setKind] = React.useState<ItemKind>(() => item?.kind ?? "activity");
  const [dayId, setDayId] = React.useState(() => item?.dayId ?? defaultDayId);
  const [duration, setDuration] = React.useState(() => String(item?.durationMinutes ?? 60));
  const [hasFixedTime, setHasFixedTime] = React.useState(() => !!item?.fixedStartTime);
  const [fixedStartTime, setFixedStartTime] = React.useState(() => item?.fixedStartTime || "10:00");
  const [isFixed, setIsFixed] = React.useState(() => item?.isFixed ?? false);
  const [indoor, setIndoor] = React.useState(() => item?.indoor ?? false);
  const [cost, setCost] = React.useState(() =>
    item && item.costEstimateMinor !== null ? minorToInput(item.costEstimateMinor, trip.currency) : "",
  );
  const [notes, setNotes] = React.useState(() => item?.notes ?? "");
  const [placeId, setPlaceId] = React.useState(() =>
    item?.placeId && placeById.has(item.placeId) ? item.placeId : "none",
  );
  const [selectedNewPlace, setSelectedNewPlace] = React.useState<DiscoveredPlace | null>(null);
  const [placeMode, setPlaceMode] = React.useState<"saved" | "search">(() =>
    editing || places.length > 0 ? "saved" : "search",
  );

  // Live Geoapify place search state (page by page within the trip city boundary)
  const [cityBoundary, setCityBoundary] = React.useState<CityBoundary | null>(null);
  const [searchInput, setSearchInput] = React.useState("");
  const [activeQuery, setActiveQuery] = React.useState("");
  const [searchCategory, setSearchCategory] = React.useState<PlaceCategoryFilter>("all");
  const [searchResults, setSearchResults] = React.useState<DiscoveredPlace[]>([]);
  const [pageInfo, setPageInfo] = React.useState<PlacesPageInfo | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const reqSeqRef = React.useRef(0);

  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  // Resolve the trip's destination city boundary lazily when Search tab is opened.
  React.useEffect(() => {
    if (editing || placeMode !== "search" || cityBoundary) return;
    let cancelled = false;
    const fallback: CityBoundary = {
      name: parsedCity || trip.destinationName,
      state: parsedState,
      lat: trip.destinationLat,
      lng: trip.destinationLng,
      placeId: null,
      bbox: null,
      boundaryMode: "circle",
    };

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!online || !parsedState) {
        setCityBoundary(fallback);
        return;
      }
      const params = new URLSearchParams({ mode: "resolve", city: parsedCity, state: parsedState });
      void fetch(`/api/places?${params.toString()}`, { cache: "no-store" })
        .then(async (res) => {
          const data = (await res.json()) as CityResolveResponse;
          if (cancelled) return;
          setCityBoundary(res.ok && data.city ? data.city : fallback);
        })
        .catch(() => {
          if (!cancelled) setCityBoundary(fallback);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editing, placeMode, cityBoundary, online, parsedCity, parsedState, trip.destinationName, trip.destinationLat, trip.destinationLng]);

  const fetchSearchPage = React.useCallback(
    async (opts: { offset: number; append: boolean; boundary: CityBoundary }) => {
      if (!online) return;
      const reqId = ++reqSeqRef.current;
      if (opts.append) setLoadingMore(true);
      else setSearching(true);
      setSearchError(null);

      try {
        const b = opts.boundary;
        const params = new URLSearchParams({
          mode: "places",
          city: b.name,
          state: parsedState || b.state,
          category: searchCategory,
          limit: String(SEARCH_PAGE_SIZE),
          offset: String(opts.offset),
          lat: String(b.lat),
          lng: String(b.lng),
        });
        if (b.placeId) params.set("placeId", b.placeId);
        if (b.bbox) params.set("bbox", b.bbox.join(","));
        if (opts.append && b.boundaryMode) params.set("boundaryMode", b.boundaryMode);
        if (activeQuery.trim()) params.set("q", activeQuery.trim());

        const res = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
        const body = (await res.json()) as PlacesPageResponse & { message?: string };
        if (reqId !== reqSeqRef.current) return;
        if (!res.ok) throw new Error(body?.message || "Couldn’t load places right now.");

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
    [online, parsedState, searchCategory, activeQuery],
  );

  // Load page 1 when searching city places, or when category/query changes.
  React.useEffect(() => {
    if (editing || placeMode !== "search" || !cityBoundary || !online) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void fetchSearchPage({ offset: 0, append: false, boundary: cityBoundary });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, placeMode, cityBoundary?.placeId, cityBoundary?.name, cityBoundary?.lat, searchCategory, activeQuery, online]);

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
    { success: editing ? "Stop updated" : "Stop added to the plan", onSuccess: () => onOpenChange(false) },
  );

  const remove = useAction((itemId: string) => backend.deleteItem(itemId), {
    success: "Stop deleted",
    onSuccess: () => onOpenChange(false),
  });

  const chooseSavedPlace = (value: string) => {
    setPlaceId(value);
    setSelectedNewPlace(null);
    if (value === "none") return;
    const place = placeById.get(value);
    if (!place) return;
    if (!editing) {
      if (!title.trim() || title === autoFilledTitle) {
        setTitle(place.name);
        setAutoFilledTitle(place.name);
      }
      setKind(kindFromCategory(place.category));
      setIndoor(place.indoor);
      if (place.estimatedDurationMinutes) setDuration(String(place.estimatedDurationMinutes));
      if (place.estimatedCostMinor !== null) setCost(minorToInput(place.estimatedCostMinor, trip.currency));
    }
  };

  const chooseDiscoveredPlace = (place: DiscoveredPlace) => {
    setSelectedNewPlace(place);
    setPlaceId("none");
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

  const handlePlaceSearchSubmit = () => {
    setActiveQuery(searchInput.trim());
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const trimmed = title.trim();
    if (!trimmed) next.title = "Give this stop a title.";
    else if (trimmed.length > 120) next.title = "Keep the title to 120 characters or fewer.";
    const dur = Number(duration);
    if (duration.trim() === "" || !Number.isFinite(dur) || !Number.isInteger(dur) || dur < 0 || dur > 1440) {
      next.duration = "Enter whole minutes between 0 and 1440.";
    }
    if (hasFixedTime && !isValidTime(fixedStartTime)) next.fixedStartTime = "Enter a time as HH:MM.";
    let costMinor: number | null = null;
    if (cost.trim()) {
      const parsed = parseAmountToMinor(cost, trip.currency);
      if (parsed === null) next.cost = "Enter an amount like 12.50, or leave it blank.";
      else costMinor = parsed;
    }
    if (notes.trim().length > 400) next.notes = "Keep notes to 400 characters or fewer.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      title: trimmed,
      kind,
      dayId,
      durationMinutes: dur,
      fixedStartTime: hasFixedTime ? fixedStartTime : null,
      isFixed,
      indoor,
      notes: notes.trim() ? notes.trim() : null,
      costEstimateMinor: costMinor,
      placeId: placeId === "none" ? null : placeId,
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
  const selectedSavedPlace = placeId !== "none" ? placeById.get(placeId) : null;

  return (
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit stop" : "Add a stop"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "Changes are shared with everyone in the trip room right away."
            : `Pick a saved place, search live places in ${parsedCity || trip.destinationName}, or type a stop by hand.`}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-4" noValidate>
        {/* Place picker */}
        <div className="space-y-2.5 rounded-xl border-2 border-line/15 bg-muted/25 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={placeMode === "saved" ? "item-place" : "item-place-search"}>
              <MapPin className="size-3.5 text-primary" aria-hidden /> Place (optional)
            </Label>
            {!editing ? (
              <div className="flex gap-1 rounded-lg border border-line/20 bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setPlaceMode("saved")}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors",
                    placeMode === "saved" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Saved ({places.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPlaceMode("search")}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors",
                    placeMode === "search" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Search {parsedCity || "city"}
                </button>
              </div>
            ) : null}
          </div>

          {selectedNewPlace ? (
            <div className="flex items-start justify-between gap-2 rounded-xl border-2 border-line bg-lime/20 px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-bold text-foreground">
                  <Check className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{selectedNewPlace.name}</span>
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {CATEGORY_LABELS[selectedNewPlace.category]}
                  {selectedNewPlace.subtitle ? ` · ${selectedNewPlace.subtitle}` : ""}
                  {" · pinned on map"}
                </p>
                {selectedNewPlace.address ? (
                  <p className="mt-0.5 line-clamp-1 text-muted-foreground">{selectedNewPlace.address}</p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="iconXs"
                aria-label="Clear selected place"
                onClick={() => setSelectedNewPlace(null)}
              >
                <X className="size-3.5" aria-hidden />
              </Button>
            </div>
          ) : null}

          {placeMode === "saved" || editing ? (
            <div className="space-y-1.5">
              <Select value={placeId} onValueChange={chooseSavedPlace}>
                <SelectTrigger id="item-place">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No pinned place — just a title</SelectItem>
                  {places.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                      {p.lat === null || p.lng === null ? " (no map pin)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedSavedPlace ? (
                <FieldHint>
                  {CATEGORY_LABELS[selectedSavedPlace.category]}
                  {selectedSavedPlace.address ? ` · ${selectedSavedPlace.address}` : ""}
                </FieldHint>
              ) : places.length === 0 && !editing ? (
                <FieldHint>
                  No saved places yet. Switch to{" "}
                  <button
                    type="button"
                    onClick={() => setPlaceMode("search")}
                    className="font-semibold text-secondary underline underline-offset-2"
                  >
                    Search {parsedCity || "city"}
                  </button>{" "}
                  to pick one directly from the map catalog.
                </FieldHint>
              ) : (
                <FieldHint>Picking a saved place fills in its details and pins it on the map.</FieldHint>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1">
                {QUICK_CATEGORIES.map((cat) => {
                  const active = searchCategory === cat.value;
                  return (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setSearchCategory(cat.value)}
                      className={cn(
                        "rounded-md border px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors",
                        active
                          ? "border-line bg-foreground text-background"
                          : "border-line/20 bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <Input
                  id="item-place-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handlePlaceSearchSubmit();
                    }
                  }}
                  placeholder={`Search in ${parsedCity || trip.destinationName}…`}
                  className="h-9 text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!online || searching}
                  onClick={handlePlaceSearchSubmit}
                >
                  <Search className="size-3.5" aria-hidden /> Find
                </Button>
                {activeQuery ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSearchInput("");
                      setActiveQuery("");
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>

              {!online ? (
                <InlineAlert tone="warning" title="You’re offline">
                  Live place search needs a connection. You can still type a stop manually below.
                </InlineAlert>
              ) : searchError ? (
                <InlineAlert tone="error">{searchError}</InlineAlert>
              ) : searching || !cityBoundary ? (
                <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
                  <Spinner label="Searching places" />
                  <span>Loading places in {parsedCity || trip.destinationName}…</span>
                </div>
              ) : searchResults.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line/25 px-3 py-4 text-center text-xs text-muted-foreground">
                  No places found for that filter. Try “All” or a different name.
                </p>
              ) : (
                <div className="space-y-2">
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {searchResults.map((place) => {
                      const active = selectedNewPlace?.id === place.id;
                      return (
                        <li key={place.id}>
                          <button
                            type="button"
                            onClick={() => chooseDiscoveredPlace(place)}
                            className={cn(
                              "flex w-full items-start justify-between gap-2 rounded-lg border-2 px-2.5 py-2 text-left transition-colors",
                              active
                                ? "border-line bg-lime/25"
                                : "border-line/15 bg-card hover:border-line/50",
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-bold leading-snug">{place.name}</span>
                              <span className="mt-0.5 block font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                                {CATEGORY_LABELS[place.category]}
                                {place.subtitle ? ` · ${place.subtitle}` : ""}
                              </span>
                              {place.address ? (
                                <span className="mt-0.5 line-clamp-1 block text-[11px] text-muted-foreground">
                                  {place.address}
                                </span>
                              ) : null}
                            </span>
                            <Badge variant={active ? "lime" : "outline"} className="shrink-0 text-[10px]">
                              {active ? <Check className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
                              {active ? "Selected" : "Use"}
                            </Badge>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {pageInfo?.hasMore && pageInfo.nextOffset !== null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full"
                      disabled={loadingMore || !online}
                      onClick={() =>
                        void fetchSearchPage({
                          offset: pageInfo.nextOffset!,
                          append: true,
                          boundary: cityBoundary,
                        })
                      }
                    >
                      {loadingMore ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" aria-hidden />}
                      {loadingMore ? "Loading…" : "Load more places"}
                    </Button>
                  ) : null}
                </div>
              )}

              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Places{" "}
                <a
                  href={ATTRIBUTION_GEOAPIFY.href}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  {ATTRIBUTION_GEOAPIFY.label}
                </a>{" "}
                ·{" "}
                <a
                  href={ATTRIBUTION_OSM.href}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2"
                >
                  {ATTRIBUTION_OSM.label}
                </a>
                .
              </p>
            </div>
          )}
        </div>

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
            placeholder="e.g. Sunset at the viewpoint"
            aria-invalid={!!errors.title || undefined}
            aria-describedby={errors.title ? "item-title-error" : undefined}
          />
          {errors.title ? <FieldError id="item-title-error">{errors.title}</FieldError> : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="item-kind">Type of stop</Label>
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
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="item-duration">Duration (minutes)</Label>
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
              aria-describedby={errors.duration ? "item-duration-error" : undefined}
            />
            {errors.duration ? <FieldError id="item-duration-error">{errors.duration}</FieldError> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="item-cost">Estimated cost per person ({bundle.trip.currency})</Label>
            <Input
              id="item-cost"
              inputMode="decimal"
              placeholder="Optional — e.g. 250.00"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              aria-invalid={!!errors.cost || undefined}
              aria-describedby={errors.cost ? "item-cost-error" : "item-cost-hint"}
            />
            {errors.cost ? (
              <FieldError id="item-cost-error">{errors.cost}</FieldError>
            ) : (
              <FieldHint id="item-cost-hint">Just a planning estimate. Real costs go in Money.</FieldHint>
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border-2 border-line/15 bg-muted/35 p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold leading-tight">Fixed start time</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                For timed tickets, reservations or trains. The schedule waits for it.
              </p>
            </div>
            <Switch checked={hasFixedTime} onCheckedChange={setHasFixedTime} aria-label="Has a fixed start time" />
          </div>
          {hasFixedTime ? (
            <div className="space-y-1.5">
              <Label htmlFor="item-fixed-time">Starts at (local time)</Label>
              <Input
                id="item-fixed-time"
                type="time"
                value={fixedStartTime}
                onChange={(e) => setFixedStartTime(e.target.value)}
                className="max-w-40"
                aria-invalid={!!errors.fixedStartTime || undefined}
              />
              {errors.fixedStartTime ? <FieldError>{errors.fixedStartTime}</FieldError> : null}
            </div>
          ) : null}
          <div className="flex items-start justify-between gap-3 border-t-2 border-dashed border-line/20 pt-3">
            <div>
              <p className="text-sm font-bold leading-tight">Anchor stop</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                Plan B will never move, shorten or cancel an anchor. Use it for things you’ve paid for and can’t change.
              </p>
            </div>
            <Switch checked={isFixed} onCheckedChange={setIsFixed} aria-label="Anchor stop — Plan B never moves it" />
          </div>
          <div className="flex items-start justify-between gap-3 border-t-2 border-dashed border-line/20 pt-3">
            <div>
              <p className="text-sm font-bold leading-tight">Indoors</p>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                Sheltered from rain and heat. Plan B prefers swapping outdoor stops for indoor ones.
              </p>
            </div>
            <Switch checked={indoor} onCheckedChange={setIndoor} aria-label="Indoor stop" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="item-notes">Notes (optional)</Label>
          <Textarea
            id="item-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={400}
            rows={3}
            placeholder="Booking reference, meeting point, what to order…"
            aria-invalid={!!errors.notes || undefined}
          />
          {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
        </div>

        {editing && item ? (
          <div className="rounded-xl border-2 border-line/15 bg-muted/35 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                On{" "}
                <strong className="font-semibold text-foreground">
                  Day {days.findIndex((d) => d.id === item.dayId) + 1} · {formatDayDate(dayById.get(item.dayId)?.date ?? "")}
                </strong>
                . Moving it to another day is done by changing the Day above.
                {item.costEstimateMinor !== null
                  ? ` Planning estimate: ${formatMoney(item.costEstimateMinor, trip.currency)} per person.`
                  : ""}
              </span>
            </p>
          </div>
        ) : null}

        {editing && item ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-line/20 pt-3">
            {canDelete ? (
              confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Delete this stop for good?</span>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={remove.pending}
                    onClick={() => void remove.run(item.id)}
                  >
                    {remove.pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Yes, delete
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 aria-hidden /> Delete stop
                </Button>
              )
            ) : (
              <p className="max-w-xs text-xs leading-snug text-muted-foreground">
                {item.source === "manual"
                  ? "This stop has expenses linked to it, so it can only be cancelled — that keeps the money honest."
                  : "Stops from ideas or Plan B can be cancelled, not deleted, so the history stays honest."}
              </p>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.pending}>
            {save.pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {save.pending ? "Saving…" : editing ? "Save changes" : "Add stop"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
