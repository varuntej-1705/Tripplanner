"use client";

import * as React from "react";
import { Check, ExternalLink, Loader2, MapPin, Plus, Search } from "lucide-react";
import { PlacesMap, type MapRouteLine, type MapStop } from "@/components/places-map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATEGORY_LABELS, type Category } from "@/lib/data/types";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OPENFREEMAP,
  ATTRIBUTION_OSM,
  PLACE_CATEGORY_OPTIONS,
  type CityBoundary,
  type DiscoveredPlace,
  type PlaceCategoryFilter,
  type PlacesPageInfo,
  type PlacesPageResponse,
} from "@/lib/places-types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

export function PlacesAttribution({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs leading-relaxed text-muted-foreground", className)}>
      Places{" "}
      <a
        href={ATTRIBUTION_GEOAPIFY.href}
        target="_blank"
        rel="noreferrer"
        className="font-semibold underline underline-offset-2 hover:text-foreground"
      >
        {ATTRIBUTION_GEOAPIFY.label}
      </a>{" "}
      · Map data{" "}
      <a
        href={ATTRIBUTION_OSM.href}
        target="_blank"
        rel="noreferrer"
        className="font-semibold underline underline-offset-2 hover:text-foreground"
      >
        {ATTRIBUTION_OSM.label}
      </a>{" "}
      · Tiles by{" "}
      <a
        href={ATTRIBUTION_OPENFREEMAP.href}
        target="_blank"
        rel="noreferrer"
        className="font-semibold underline underline-offset-2 hover:text-foreground"
      >
        {ATTRIBUTION_OPENFREEMAP.label}
      </a>
      .
    </p>
  );
}

export function PlacesExplorer({
  city,
  stateName,
  selectedPlaces = [],
  onTogglePlace,
  actionLabel = "Add",
  selectedLabel = "Added",
  stops = [],
  routes = [],
  online = true,
  className,
}: {
  city: CityBoundary | null;
  stateName: string;
  selectedPlaces?: DiscoveredPlace[];
  onTogglePlace?: (place: DiscoveredPlace) => void | Promise<void>;
  actionLabel?: string;
  selectedLabel?: string;
  stops?: MapStop[];
  routes?: MapRouteLine[];
  online?: boolean;
  className?: string;
}) {
  const [category, setCategory] = React.useState<PlaceCategoryFilter>("all");
  const [searchInput, setSearchInput] = React.useState("");
  const [activeQuery, setActiveQuery] = React.useState("");
  const [places, setPlaces] = React.useState<DiscoveredPlace[]>([]);
  const [pageInfo, setPageInfo] = React.useState<PlacesPageInfo | null>(null);
  const [activeBoundary, setActiveBoundary] = React.useState<CityBoundary | null>(city);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [focusedPlaceId, setFocusedPlaceId] = React.useState<string | null>(null);
  const [busyPlaceId, setBusyPlaceId] = React.useState<string | null>(null);
  const [showMissingForm, setShowMissingForm] = React.useState(false);
  const [missingName, setMissingName] = React.useState("");
  const [missingAddress, setMissingAddress] = React.useState("");
  const [missingCategory, setMissingCategory] = React.useState<Category>("sight");
  const [missingError, setMissingError] = React.useState<string | null>(null);

  const requestSeqRef = React.useRef(0);
  const savedIds = React.useMemo(() => new Set(selectedPlaces.map((p) => p.id)), [selectedPlaces]);
  const cityKey = city
    ? `${city.placeId ?? ""}|${city.bbox?.join(",") ?? ""}|${city.name}|${stateName}|${city.lat.toFixed(3)},${city.lng.toFixed(3)}`
    : "";

  const fetchPage = React.useCallback(
    async (opts: { offset: number; append: boolean; boundaryOverride?: CityBoundary | null }) => {
      if (!city || !online) return;
      const reqId = ++requestSeqRef.current;
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const target = opts.boundaryOverride ?? city;
        const params = new URLSearchParams({
          mode: "places",
          city: target.name,
          state: stateName || target.state,
          category,
          limit: String(PAGE_SIZE),
          offset: String(opts.offset),
          lat: String(target.lat),
          lng: String(target.lng),
        });
        if (target.placeId) params.set("placeId", target.placeId);
        if (target.bbox) params.set("bbox", target.bbox.join(","));
        if (opts.append && target.boundaryMode) params.set("boundaryMode", target.boundaryMode);
        if (activeQuery.trim()) params.set("q", activeQuery.trim());

        const response = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
        const body = (await response.json()) as PlacesPageResponse & { message?: string };
        if (reqId !== requestSeqRef.current) return;

        if (!response.ok) {
          throw new Error(body?.message || "Couldn’t load places from Geoapify.");
        }

        setActiveBoundary(body.boundary);
        setPageInfo(body.page);
        setPlaces((prev) => {
          if (!opts.append) return body.places;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...body.places.filter((p) => !seen.has(p.id))];
        });
      } catch (err) {
        if (reqId !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : "Couldn’t load places.");
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [city, stateName, category, activeQuery, online],
  );

  // Reset and load ONLY page 1 whenever city, category, or search query changes.
  React.useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setFocusedPlaceId(null);
      setActiveBoundary(city);
      setPlaces([]);
      setPageInfo(null);
      if (city && online) {
        void fetchPage({ offset: 0, append: false, boundaryOverride: city });
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cityKey, category, activeQuery, online]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const handleToggle = async (place: DiscoveredPlace) => {
    if (!onTogglePlace) return;
    setBusyPlaceId(place.id);
    try {
      await onTogglePlace(place);
    } finally {
      setBusyPlaceId(null);
    }
  };

  const handleAddMissing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!city || !onTogglePlace) return;
    const cleanName = missingName.trim();
    if (cleanName.length < 2) {
      setMissingError("Enter the place name.");
      return;
    }
    setMissingError(null);
    const manualPlace: DiscoveredPlace = {
      id: `manual:${Date.now()}:${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name: cleanName.slice(0, 80),
      category: missingCategory,
      address: missingAddress.trim().slice(0, 160) || `${city.name}${stateName ? `, ${stateName}` : ""}`,
      subtitle: "Added manually",
      lat: activeBoundary?.lat ?? city.lat,
      lng: activeBoundary?.lng ?? city.lng,
      indoor: missingCategory === "food" || missingCategory === "stay",
      website: null,
      rawCategories: [],
    };
    await onTogglePlace(manualPlace);
    setPlaces((prev) => [manualPlace, ...prev]);
    setMissingName("");
    setMissingAddress("");
    setShowMissingForm(false);
  };

  const pageCount = pageInfo ? Math.floor(pageInfo.offset / pageInfo.limit) + 1 : 0;
  const boundaryLabel =
    activeBoundary?.boundaryMode === "place"
      ? "City boundary polygon"
      : activeBoundary?.boundaryMode === "rect"
        ? "City bounding box"
        : "15 km around city centre";

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">Places in {city ? city.name : "your city"}</p>
          <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide sm:text-3xl">
            Browse & pick places
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {city
              ? `Searching within ${city.name}${stateName ? `, ${stateName}` : ""}. Results load one page (${PAGE_SIZE}) at a time — click Load more to keep exploring.`
              : "Choose an Indian state and city above to search places inside its boundary."}
          </p>
        </div>
        {city && activeBoundary ? (
          <Badge variant="outline" className="font-mono text-[10px]">
            <MapPin className="size-3" aria-hidden /> {boundaryLabel}
          </Badge>
        ) : null}
      </div>

      {/* Category pills + Top places shortcut + search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Place categories">
          <button
            type="button"
            onClick={() => {
              setCategory("sights");
              setSearchInput("");
              setActiveQuery("");
            }}
            disabled={!city}
            className={cn(
              "rounded-full border px-3 py-1.5 font-mono text-[11px] font-medium transition-colors disabled:opacity-45",
              category === "sights" && !activeQuery
                ? "border-primary bg-primary text-primary-foreground"
                : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20",
            )}
          >
            Top places
          </button>
          {PLACE_CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(opt.value)}
                disabled={!city}
                className={cn(
                  "rounded-full border px-3 py-1.5 font-mono text-[11px] font-medium transition-colors disabled:opacity-45",
                  active
                    ? "border-line bg-foreground text-background"
                    : "border-line/60 bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex w-full gap-2 lg:max-w-xs">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={city ? `Search in ${city.name}…` : "Pick a city first…"}
            disabled={!city}
            aria-label="Filter places by name"
            className="h-9 text-sm"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!city || loading}>
            <Search className="size-4" aria-hidden /> Go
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
        </form>
      </div>

      {!online ? (
        <InlineAlert tone="warning" title="You’re offline">
          Live place search needs a connection. Reconnect to browse places in {city?.name ?? "India"}.
        </InlineAlert>
      ) : null}

      {error ? (
        <InlineAlert
          tone="error"
          title="Couldn’t load places"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void fetchPage({ offset: 0, append: false, boundaryOverride: city })}
            >
              Retry
            </Button>
          }
        >
          {error}
        </InlineAlert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div className="space-y-2">
          <PlacesMap
            center={activeBoundary ? { lat: activeBoundary.lat, lng: activeBoundary.lng } : null}
            bbox={activeBoundary?.bbox ?? null}
            showBoundaryOutline={activeBoundary?.boundaryMode === "rect"}
            places={places}
            stops={stops}
            routes={routes}
            selectedPlaceId={focusedPlaceId}
            savedPlaceIds={savedIds}
            onSelectPlace={setFocusedPlaceId}
            heightClass="h-[420px] lg:h-[520px]"
          />
          <PlacesAttribution />
        </div>

        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-line/25 px-4 py-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {loading
                  ? "Loading page 1…"
                  : pageInfo
                    ? `${places.length} loaded · Page ${pageCount}${pageInfo.hasMore ? " · More available" : ""}`
                    : "Ready"}
              </p>
            </div>
            {selectedPlaces.length > 0 ? (
              <Badge variant="lime">{selectedPlaces.length} selected</Badge>
            ) : null}
          </div>

          <div className="max-h-[430px] overflow-y-auto p-3">
            {!city ? (
              <EmptyState
                tone="dashed"
                icon={<MapPin aria-hidden />}
                title="Pick a city first"
                description="Choose a state and city above to list places within that city’s boundary."
              />
            ) : loading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
                <Spinner label={`Loading places in ${city.name}`} />
                <span>Loading places in {city.name}…</span>
              </div>
            ) : places.length === 0 ? (
              <EmptyState
                tone="dashed"
                icon={<Search aria-hidden />}
                title="No places found on this page"
                description={
                  activeQuery
                    ? `No matches for “${activeQuery}” in this category. Try clearing the search or choosing All places.`
                    : "Try switching to All places or picking a broader city."
                }
              />
            ) : (
              <div className="space-y-4">
                {(() => {
                  const inCity = places.filter((p) => p.zone !== "nearby");
                  const nearby = places.filter((p) => p.zone === "nearby");
                  const renderRow = (place: DiscoveredPlace) => {
                    const isFocused = focusedPlaceId === place.id;
                    const isSaved = savedIds.has(place.id);
                    const isBusy = busyPlaceId === place.id;
                    return (
                      <li
                        key={place.id}
                        className={cn(
                          "rounded-xl border-2 px-3 py-2.5 transition-colors",
                          isFocused
                            ? "border-secondary bg-secondary/10"
                            : isSaved
                              ? "border-line bg-lime/20"
                              : "border-line/15 bg-muted/20 hover:border-line/40",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() => setFocusedPlaceId(place.id)}
                            className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            <p className="truncate text-sm font-bold leading-snug">{place.name}</p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              <span>{CATEGORY_LABELS[place.category]}</span>
                              {place.subtitle ? <span>· {place.subtitle}</span> : null}
                              {place.zone === "nearby" && typeof place.distanceKm === "number" ? (
                                <span className="text-primary">· Nearby ({place.distanceKm} km)</span>
                              ) : null}
                              {place.indoor ? <span>· Indoor</span> : null}
                            </p>
                            {place.address ? (
                              <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground">
                                {place.address}
                              </p>
                            ) : null}
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {place.website ? (
                              <a
                                href={place.website}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open website for ${place.name}`}
                                className="inline-flex size-8 items-center justify-center rounded-lg border-2 border-line/20 bg-card text-muted-foreground transition-colors hover:border-line hover:text-foreground"
                              >
                                <ExternalLink className="size-3.5" aria-hidden />
                              </a>
                            ) : null}
                            {onTogglePlace ? (
                              <Button
                                type="button"
                                size="sm"
                                variant={isSaved ? "lime" : "outline"}
                                disabled={isBusy}
                                onClick={() => void handleToggle(place)}
                                className="h-8 px-2.5 text-xs"
                              >
                                {isBusy ? (
                                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                                ) : isSaved ? (
                                  <Check className="size-3.5" aria-hidden />
                                ) : (
                                  <Plus className="size-3.5" aria-hidden />
                                )}
                                {isSaved ? selectedLabel : actionLabel}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  };

                  return (
                    <>
                      {inCity.length > 0 ? (
                        <div className="space-y-2">
                          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                            In the city ({inCity.length})
                          </p>
                          <ul className="space-y-2">{inCity.map(renderRow)}</ul>
                        </div>
                      ) : null}
                      {nearby.length > 0 ? (
                        <div className="space-y-2 border-t border-dashed border-line/40 pt-3">
                          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                            Nearby · within 50 km ({nearby.length})
                          </p>
                          <ul className="space-y-2">{nearby.map(renderRow)}</ul>
                        </div>
                      ) : null}
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          {city && pageInfo?.hasMore && pageInfo.nextOffset !== null ? (
            <div className="border-t-2 border-dashed border-line/25 p-3">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={loadingMore || !online}
                onClick={() =>
                  void fetchPage({
                    offset: pageInfo.nextOffset!,
                    append: true,
                    boundaryOverride: activeBoundary ?? city,
                  })
                }
              >
                {loadingMore ? <Spinner className="size-4" /> : <Plus className="size-4" aria-hidden />}
                {loadingMore ? "Loading next page…" : `Load more places (next ${PAGE_SIZE})`}
              </Button>
            </div>
          ) : null}

          {city && onTogglePlace ? (
            <div className="border-t border-line/40 bg-muted/15 p-3.5">
              {!showMissingForm ? (
                <button
                  type="button"
                  onClick={() => setShowMissingForm(true)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Can’t find a spot? Add missing place manually
                </button>
              ) : (
                <form onSubmit={(e) => void handleAddMissing(e)} className="space-y-3" noValidate>
                  <p className="font-sans text-xs font-semibold text-foreground">Add missing place</p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="missing-place-name">Place name</Label>
                      <Input
                        id="missing-place-name"
                        value={missingName}
                        onChange={(e) => setMissingName(e.target.value)}
                        maxLength={80}
                        placeholder="e.g. Local chai stall"
                        className="h-9 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="missing-place-cat">Category</Label>
                      <Select value={missingCategory} onValueChange={(v) => setMissingCategory(v as Category)}>
                        <SelectTrigger id="missing-place-cat" className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
                            <SelectItem key={c} value={c}>
                              {CATEGORY_LABELS[c]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="missing-place-addr">Address or landmark (optional)</Label>
                    <Input
                      id="missing-place-addr"
                      value={missingAddress}
                      onChange={(e) => setMissingAddress(e.target.value)}
                      maxLength={160}
                      placeholder={`Area in ${city.name}`}
                      className="h-9 text-sm"
                    />
                  </div>
                  {missingError ? <p className="text-xs text-destructive">{missingError}</p> : null}
                  <div className="flex items-center gap-2">
                    <Button type="submit" size="sm">
                      <Plus className="size-3.5" aria-hidden /> {actionLabel}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowMissingForm(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
