"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, MapPin, MapPinOff, Play, RefreshCw, TriangleAlert } from "lucide-react";
import { PlacesExplorer } from "@/components/places-explorer";
import { FlyoverDialog } from "@/components/trip/fun/flyover-dialog";
import { SurpriseMeCard } from "@/components/trip/fun/surprise-me-card";
import { PlacesMap, type MapRouteLine, type MapStop } from "@/components/places-map";
import { useTrip } from "@/components/trip/trip-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, InlineAlert, Spinner } from "@/components/ui/feedback";
import type { LegInput } from "@/lib/data/backend";
import { estimateLeg, placePoint, sortItemsByPosition } from "@/lib/domain/schedule";
import { formatDayDate, formatDuration } from "@/lib/domain/time";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import type { CityBoundary, CityResolveResponse, DiscoveredPlace, FlaggedSavedPlace } from "@/lib/places-types";
import { cn } from "@/lib/utils";

function parseCityState(destinationName: string): { city: string; state: string } {
  const parts = destinationName.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { city: parts[0], state: parts[1] };
  }
  return { city: destinationName.trim(), state: "" };
}

export function MapView({ embedded = false }: { embedded?: boolean }) {
  const { bundle, tripId, placeById } = useTrip();
  const backend = useBackend();
  const online = useOnline();
  const { trip, days, items, legs, places: savedPlaces } = bundle;

  const sortedDays = React.useMemo(
    () => [...days].sort((a, b) => a.date.localeCompare(b.date)),
    [days],
  );
  const [selectedDayId, setSelectedDayId] = React.useState(sortedDays[0]?.id ?? "");
  const day = sortedDays.find((d) => d.id === selectedDayId) ?? sortedDays[0];
  const dayNo = day ? sortedDays.findIndex((d) => d.id === day.id) + 1 : 0;

  const [routing, setRouting] = React.useState(false);
  const [flyoverOpen, setFlyoverOpen] = React.useState(false);
  const [routeNotice, setRouteNotice] = React.useState<string | null>(null);
  const [resolvedCity, setResolvedCity] = React.useState<CityBoundary | null>(null);
  const [flaggedSaved, setFlaggedSaved] = React.useState<FlaggedSavedPlace[]>([]);
  const [addedPlaceIds, setAddedPlaceIds] = React.useState<Set<string>>(() => new Set());

  const saveLegs = useAction(
    (dayId: string, newLegs: LegInput[]) => backend.saveLegs(tripId, dayId, newLegs),
    { invalidate: true, success: "Routes refreshed" },
  );
  const pitchPlace = useAction(
    (place: DiscoveredPlace) =>
      backend.addSuggestion({
        tripId,
        name: place.name.slice(0, 80),
        category: place.category,
        address: place.address ? place.address.slice(0, 160) : null,
        lat: place.lat,
        lng: place.lng,
        externalUrl: place.website ? place.website.slice(0, 500) : null,
        indoor: place.indoor,
        preferredDayId: day?.id ?? null,
        pitch: place.subtitle ? `Found on map · ${place.subtitle}` : "Found on map",
      }),
    {
      invalidate: true,
      success: (_r, place) => `Pitched ${place.name} to Ideas`,
      onSuccess: (_r, place) => {
        setAddedPlaceIds((prev) => new Set(prev).add(place.id));
      },
    },
  );

  // Resolve the trip's destination city boundary for discovering places page by page.
  React.useEffect(() => {
    let cancelled = false;
    const { city, state } = parseCityState(trip.destinationName);
    const fallback: CityBoundary = {
      name: city || trip.destinationName,
      state,
      lat: trip.destinationLat,
      lng: trip.destinationLng,
      placeId: null,
      bbox: null,
      boundaryMode: "circle",
    };

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if (!online || !state) {
        setResolvedCity(fallback);
        return;
      }

      const params = new URLSearchParams({ mode: "resolve", city, state });
      void fetch(`/api/places?${params.toString()}`, { cache: "no-store" })
        .then(async (res) => {
          const data = (await res.json()) as CityResolveResponse;
          if (cancelled) return;
          if (res.ok && data.city) setResolvedCity(data.city);
          else setResolvedCity(fallback);
        })
        .catch(() => {
          if (!cancelled) setResolvedCity(fallback);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trip.destinationName, trip.destinationLat, trip.destinationLng, online]);

  // Check already-saved trip places against the selected city boundary & flag wrong ones (never delete!).
  React.useEffect(() => {
    if (!online || !resolvedCity || savedPlaces.length === 0) return;
    let cancelled = false;
    const { city, state } = parseCityState(trip.destinationName);
    const timer = window.setTimeout(() => {
      void fetch("/api/places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          mode: "check-saved",
          city: resolvedCity.name || city,
          state: resolvedCity.state || state,
          placeId: resolvedCity.placeId,
          lat: resolvedCity.lat,
          lng: resolvedCity.lng,
          places: savedPlaces.map((p) => ({
            id: p.id,
            name: p.name,
            lat: p.lat,
            lng: p.lng,
          })),
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { flagged?: FlaggedSavedPlace[] };
          if (!cancelled && Array.isArray(data.flagged)) setFlaggedSaved(data.flagged);
        })
        .catch(() => undefined);
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [online, resolvedCity, savedPlaces, trip.destinationName]);

  const orderedItems = React.useMemo(
    () => (day ? sortItemsByPosition(items.filter((i) => i.dayId === day.id && i.status === "confirmed")) : []),
    [day, items],
  );

  const stops: MapStop[] = React.useMemo(() => {
    const out: MapStop[] = [];
    for (const item of orderedItems) {
      const point = item.placeId ? placePoint(placeById.get(item.placeId)) : null;
      if (!point) continue;
      out.push({
        id: item.id,
        order: out.length + 1,
        title: item.title,
        lat: point.lat,
        lng: point.lng,
        subtitle: item.durationMinutes ? formatDuration(item.durationMinutes) : null,
      });
    }
    return out;
  }, [orderedItems, placeById]);

  const routes: MapRouteLine[] = React.useMemo(() => {
    const lines: MapRouteLine[] = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      const saved = legs.find((l) => l.fromItemId === from.id && l.toItemId === to.id);
      if (saved?.geometry?.coordinates?.length && saved.geometry.coordinates.length >= 2) {
        lines.push({
          id: `${from.id}->${to.id}`,
          coordinates: saved.geometry.coordinates,
          estimated: saved.source === "estimate",
        });
      } else {
        lines.push({
          id: `${from.id}->${to.id}`,
          coordinates: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ],
          estimated: true,
        });
      }
    }
    return lines;
  }, [stops, legs]);

  const handleRefreshRoutes = async () => {
    if (!day || stops.length < 2 || !online) return;
    setRouting(true);
    setRouteNotice(null);
    const nextLegs: LegInput[] = [];
    let estimatedCount = 0;

    try {
      for (let i = 0; i < stops.length - 1; i++) {
        const from = stops[i];
        const to = stops[i + 1];
        const est = estimateLeg({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng });
        try {
          const res = await fetch("/api/routes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: est.mode,
              coordinates: [
                [from.lng, from.lat],
                [to.lng, to.lat],
              ],
            }),
          });
          if (!res.ok) throw new Error("fallback");
          const routed = (await res.json()) as {
            mode: "foot" | "car" | "bike";
            distanceM: number;
            durationS: number;
            geometry: { type: "LineString"; coordinates: [number, number][] };
            source: "ors";
          };
          nextLegs.push({
            fromItemId: from.id,
            toItemId: to.id,
            mode: routed.mode,
            distanceM: routed.distanceM,
            durationS: routed.durationS,
            geometry: routed.geometry,
            source: "ors",
          });
        } catch {
          estimatedCount++;
          nextLegs.push({
            fromItemId: from.id,
            toItemId: to.id,
            mode: est.mode,
            distanceM: est.distanceM,
            durationS: est.minutes * 60,
            geometry: {
              type: "LineString",
              coordinates: [
                [from.lng, from.lat],
                [to.lng, to.lat],
              ],
            },
            source: "estimate",
          });
        }
      }

      await saveLegs.run(day.id, nextLegs);
      if (estimatedCount > 0) {
        setRouteNotice(
          `${estimatedCount} ${estimatedCount === 1 ? "leg uses" : "legs use"} straight-line estimates (configure ORS_API_KEY in .env.local for road routes).`,
        );
      }
    } finally {
      setRouting(false);
    }
  };

  const handlePitchPlace = async (place: DiscoveredPlace) => {
    if (addedPlaceIds.has(place.id)) return;
    await pitchPlace.run(place);
  };

  const alreadySavedNames = React.useMemo(
    () =>
      new Set([
        ...savedPlaces.map((p) => p.name.toLowerCase()),
      ]),
    [savedPlaces],
  );

  const selectedForExplorer: DiscoveredPlace[] = React.useMemo(
    () =>
      Array.from(addedPlaceIds).map((id) => ({
        id,
        name: "",
        category: "other",
        rawCategories: [],
        address: null,
        subtitle: null,
        lat: 0,
        lng: 0,
        indoor: false,
        website: null,
      })),
    [addedPlaceIds],
  );

  const { state: parsedState } = parseCityState(trip.destinationName);

  if (!day) {
    return (
      <EmptyState
        tone="dashed"
        icon={<MapPinOff aria-hidden />}
        title="No days to map yet"
        description="Add trip dates in settings and stops in Plan."
      />
    );
  }

  return (
    <div className="space-y-5">
      {!embedded ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs text-primary">Map</p>
            <h1 className="mt-1 font-sans text-2xl font-semibold tracking-tight">Day routes</h1>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            <MapPin className="size-3.5" aria-hidden /> {trip.destinationName.split(",")[0]}
          </Badge>
        </div>
      ) : null}

      {/* Day selector */}
      <div className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Trip days">
        {sortedDays.map((d, idx) => {
          const active = d.id === day.id;
          return (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedDayId(d.id)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 font-mono text-xs font-medium transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-line/60 bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              Day {idx + 1} · {formatDayDate(d.date)}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        <div className="space-y-2">
          <PlacesMap
            center={{ lat: trip.destinationLat, lng: trip.destinationLng }}
            bbox={resolvedCity?.bbox ?? null}
            stops={stops}
            routes={routes}
            showGeoapifyAttribution={false}
            heightClass="h-[420px]"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Tiles by{" "}
            <a
              href="https://openfreemap.org/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
            >
              OpenFreeMap
            </a>{" "}
            · Map data{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-2"
            >
              © OpenStreetMap contributors
            </a>
            .
          </p>
        </div>

        <div className="space-y-5">
          <Card padding="none">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-dashed border-line/30 px-5 pb-4 pt-5">
              <div>
                <p className="eyebrow text-muted-foreground">
                  Day {dayNo} · {formatDayDate(day.date)}
                </p>
                <h2 className="font-sans text-base font-semibold text-foreground">The route</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={stops.length === 0}
                  onClick={() => setFlyoverOpen(true)}
                >
                  <Play className="size-3.5" aria-hidden /> 3D flyover
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!online || routing || stops.length < 2}
                  onClick={() => void handleRefreshRoutes()}
                >
                  {routing ? <Spinner className="size-3.5" /> : <RefreshCw aria-hidden />}
                  {routing ? "Routing…" : "Refresh routes"}
                </Button>
              </div>
            </div>

            <div className="space-y-4 px-5 py-4">
              {flaggedSaved.length > 0 ? (
                <InlineAlert tone="warning" title={`${flaggedSaved.length} saved ${flaggedSaved.length === 1 ? "place is" : "places are"} outside ${trip.destinationName.split(",")[0]} (+50 km)`}>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                    {flaggedSaved.slice(0, 5).map((f) => (
                      <li key={f.id}>
                        <strong>{f.name}</strong> — {f.reason}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[11px] opacity-80">Kept in your trip automatically so nothing is lost.</p>
                </InlineAlert>
              ) : null}
              {routeNotice ? <InlineAlert tone="info">{routeNotice}</InlineAlert> : null}

              {stops.length === 0 ? (
                <EmptyState
                  tone="dashed"
                  icon={<MapPinOff aria-hidden />}
                  title="No mapped stops on this day"
                  description="Add stops with pinned places in Plan, or pitch a place from the city explorer below."
                  action={
                    <Button asChild variant="outline">
                      <Link href={`/trips/${tripId}`}>
                        Open Plan <ArrowRight aria-hidden />
                      </Link>
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  <dl className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3 py-2.5">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        On the map
                      </dt>
                      <dd className="mt-0.5 font-mono text-xl font-semibold leading-none">{stops.length}</dd>
                    </div>
                    <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3 py-2.5">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Legs
                      </dt>
                      <dd className="mt-0.5 font-mono text-xl font-semibold leading-none">
                        {Math.max(0, stops.length - 1)}
                      </dd>
                    </div>
                  </dl>

                  <div>
                    <p className="eyebrow text-muted-foreground">Stops in order</p>
                    <ol className="mt-2 space-y-1.5">
                      {stops.map((stop) => (
                        <li
                          key={stop.id}
                          className="flex items-center gap-2.5 rounded-xl border-2 border-line/15 bg-muted/20 px-3 py-2 text-sm"
                        >
                          <span className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-line bg-secondary font-mono text-[11px] font-bold text-secondary-foreground">
                            {stop.order}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-semibold">{stop.title}</span>
                          {stop.subtitle ? (
                            <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                              {stop.subtitle}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}

              <p className="flex items-start gap-2 rounded-xl border-2 border-dashed border-line/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  Travel times use saved OpenRouteService routes when available, and straight-line estimates otherwise.
                  {alreadySavedNames.size > 0 ? ` ${alreadySavedNames.size} saved places on this trip.` : ""}
                </span>
              </p>
            </div>
          </Card>
        </div>
      </div>

      <SurpriseMeCard preferredDayId={day.id} />

      <details className="rounded-2xl border border-line/70 bg-card/50 p-4" aria-label="Discover places within trip city boundary">
        <summary className="cursor-pointer font-sans text-sm font-semibold text-foreground hover:text-primary">
          Find places in {trip.destinationName.split(",")[0]}
        </summary>
        <div className="pt-4">
          <PlacesExplorer
            city={resolvedCity}
            stateName={parsedState}
            selectedPlaces={selectedForExplorer}
            onTogglePlace={handlePitchPlace}
            actionLabel="Pitch idea"
            selectedLabel="Pitched"
            stops={stops}
            routes={routes}
            online={online}
          />
        </div>
      </details>

      <FlyoverDialog
        open={flyoverOpen}
        onOpenChange={setFlyoverOpen}
        city={trip.destinationName.split(",")[0]?.trim() || trip.destinationName}
        dayLabel={`Day ${dayNo} · ${formatDayDate(day.date)}`}
        stops={stops.map((s) => ({
          id: s.id,
          order: s.order,
          title: s.title,
          lat: s.lat,
          lng: s.lng,
          durationMin: orderedItems.find((i) => i.id === s.id)?.durationMinutes ?? null,
        }))}
      />
    </div>
  );
}
