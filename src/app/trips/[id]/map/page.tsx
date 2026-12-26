"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, MapPin, MapPinOff, RefreshCw, TriangleAlert } from "lucide-react";
import { PlacesExplorer } from "@/components/places-explorer";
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
import type { CityBoundary, CityResolveResponse, DiscoveredPlace } from "@/lib/places-types";
import { cn } from "@/lib/utils";

function parseCityState(destinationName: string): { city: string; state: string } {
  const parts = destinationName.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { city: parts[0], state: parts[1] };
  }
  return { city: destinationName.trim(), state: "" };
}

export default function MapPage() {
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
  const [routeNotice, setRouteNotice] = React.useState<string | null>(null);
  const [resolvedCity, setResolvedCity] = React.useState<CityBoundary | null>(null);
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
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-primary">Map & routes</p>
          <h1 className="mt-1 font-display text-4xl uppercase leading-[0.9] tracking-wide">
            See the day take shape
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Each day’s confirmed stops in order, joined by travel paths, plus live Geoapify place discovery.
          </p>
        </div>
        <Badge variant="outline" className="h-8 px-3 font-mono">
          <MapPin className="size-3.5" aria-hidden /> {trip.destinationName}
        </Badge>
      </div>

      {/* Day selector */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Trip days">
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
                "rounded-lg border-2 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-[transform,box-shadow,background-color]",
                active
                  ? "border-line bg-foreground text-background shadow-hard-xs"
                  : "border-line/20 bg-card hover:border-line/50 hover:bg-muted/50",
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
                <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-wide">The route</h2>
              </div>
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

            <div className="space-y-4 px-5 py-4">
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
                      <dd className="mt-0.5 font-display text-2xl uppercase leading-none">{stops.length}</dd>
                    </div>
                    <div className="rounded-xl border-2 border-line/15 bg-muted/30 px-3 py-2.5">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Legs
                      </dt>
                      <dd className="mt-0.5 font-display text-2xl uppercase leading-none">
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

      <section className="border-t-2 border-dashed border-line/25 pt-8" aria-label="Discover places within trip city boundary">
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
      </section>
    </div>
  );
}
