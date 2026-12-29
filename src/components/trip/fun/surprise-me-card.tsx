"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Check,
  MapPin,
  Navigation,
  RefreshCw,
  Sparkles,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import type { PlacePhotoResult } from "@/app/api/place-photo/route";
import { useTrip } from "@/components/trip/trip-context";
import { CategoryIcon } from "@/components/trip/ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { cityThemeFor } from "@/lib/city-theme";
import { distanceKm, requestCurrentLocation } from "@/lib/passport";
import { moodByKey, useTripMood } from "@/lib/trip-mood";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OSM,
  type DiscoveredPlace,
  type PlacesPageResponse,
} from "@/lib/places-types";
import { CATEGORY_LABELS } from "@/lib/data/types";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

function parseCityState(destinationName: string): { city: string; state: string } {
  const parts = destinationName.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return { city: parts[0], state: parts[1] };
  return { city: destinationName.trim(), state: "" };
}

/**
 * "Surprise me" nearby discovery card.
 * Uses destination city center by default; requests geolocation only if the user clicks "Near me".
 * Honors the current Group mood check category filter.
 */
export function SurpriseMeCard({ preferredDayId }: { preferredDayId?: string | null }) {
  const backend = useBackend();
  const online = useOnline();
  const reduce = useReducedMotion();
  const { bundle, tripId } = useTrip();
  const { trip } = bundle;
  const { city, state } = React.useMemo(() => parseCityState(trip.destinationName), [trip.destinationName]);
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);
  const [moodKey] = useTripMood(tripId);
  const mood = moodByKey(moodKey);

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pool, setPool] = React.useState<DiscoveredPlace[]>([]);
  const [current, setCurrent] = React.useState<DiscoveredPlace | null>(null);
  const [photo, setPhoto] = React.useState<PlacePhotoResult | null>(null);
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null);
  const [usingGps, setUsingGps] = React.useState(false);
  const [pitchedIds, setPitchedIds] = React.useState<Set<string>>(() => new Set());
  const poolKeyRef = React.useRef("");

  const pitch = useAction(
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
        preferredDayId: preferredDayId ?? null,
        pitch: mood ? `Surprise pick for ${mood.label} mood` : "Surprise nearby discovery",
      }),
    {
      invalidate: true,
      success: (_r, place) => `Pitched ${place.name} to Ideas`,
      onSuccess: (_r, place) => setPitchedIds((prev) => new Set(prev).add(place.id)),
    },
  );

  const fetchPhoto = React.useCallback(async (place: DiscoveredPlace) => {
    setPhoto(null);
    try {
      const params = new URLSearchParams({ q: place.name, city });
      if (state) params.set("state", state);
      params.set("lat", String(place.lat));
      params.set("lng", String(place.lng));
      if (place.wikidataId) params.set("wikidata", place.wikidataId);
      if (place.wikiTitle) params.set("wikiTitle", place.wikiTitle);
      const res = await fetch(`/api/place-photo?${params.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as { photo: PlacePhotoResult | null };
      setPhoto(data.photo ?? null);
    } catch {
      setPhoto(null);
    }
  }, [city, state]);

  const rollSurprise = React.useCallback(
    async (opts?: { useGps?: boolean }) => {
      if (!online) {
        setError("You’re offline — reconnect to discover nearby surprises.");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        let activeCoords = coords;
        let gpsActive = usingGps;
        if (opts?.useGps) {
          const pos = await requestCurrentLocation();
          activeCoords = pos;
          gpsActive = true;
          setCoords(pos);
          setUsingGps(true);
        }

        const category = mood?.apiCategory ?? "sights";
        const lat = activeCoords?.lat ?? trip.destinationLat;
        const lng = activeCoords?.lng ?? trip.destinationLng;
        const cacheKey = `${category}:${lat.toFixed(2)}:${lng.toFixed(2)}`;

        let candidates = pool;
        if (candidates.length === 0 || poolKeyRef.current !== cacheKey) {
          const params = new URLSearchParams({
            mode: "places",
            city,
            state,
            category,
            limit: "20",
            offset: "0",
            lat: String(lat),
            lng: String(lng),
          });
          const res = await fetch(`/api/places?${params.toString()}`, { cache: "no-store" });
          const body = (await res.json()) as PlacesPageResponse & { message?: string };
          if (!res.ok) throw new Error(body.message || "Couldn’t load nearby places.");
          candidates = body.places;
          poolKeyRef.current = cacheKey;
          setPool(candidates);
        }

        if (candidates.length === 0) {
          setCurrent(null);
          setError("No nearby places found for this mood. Try switching moods.");
          return;
        }

        const filtered = candidates.filter((p) => p.id !== current?.id);
        const pickFrom = filtered.length > 0 ? filtered : candidates;
        const pick = pickFrom[Math.floor(Math.random() * pickFrom.length)]!;
        setCurrent(pick);
        if (gpsActive && activeCoords) {
          const km = distanceKm(activeCoords.lat, activeCoords.lng, pick.lat, pick.lng).toFixed(1);
          toast.success(`Found ${pick.name} · ${km} km away`);
        }
        void fetchPhoto(pick);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn’t find a surprise right now.");
      } finally {
        setLoading(false);
      }
    },
    [online, coords, usingGps, mood, trip.destinationLat, trip.destinationLng, pool, city, state, current?.id, fetchPhoto],
  );

  const kmAway =
    current && coords && usingGps
      ? Number(distanceKm(coords.lat, coords.lng, current.lat, current.lng).toFixed(1))
      : null;
  const alreadyPitched = !!current && pitchedIds.has(current.id);

  return (
    <Card padding="none" className="overflow-hidden border border-line/70">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-sans text-sm font-semibold text-foreground">
            <Sparkles className="size-4 text-primary" aria-hidden />
            Surprise me
            {mood ? (
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                {mood.emoji} {mood.label}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {usingGps ? "Using your live location" : `Random hidden gem in ${city}`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={loading || !online}
            onClick={() => void rollSurprise({ useGps: true })}
            className="h-8 px-2.5 text-xs text-muted-foreground"
          >
            <Navigation className="size-3.5" aria-hidden /> Near me
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={loading || !online}
            onClick={() => void rollSurprise()}
            className="h-8 px-3 text-xs"
          >
            {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden />}
            {current ? "Another" : "Surprise me"}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="border-t border-line/40 px-4 py-3 text-xs text-destructive">{error}</p>
      ) : null}

      {current ? (
        <motion.div
          key={current.id}
          initial={reduce ? { opacity: 1 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="border-t border-line/50"
        >
          <div className={cn("relative h-40 w-full overflow-hidden bg-gradient-to-br", theme.gradient)}>
            {photo ? (
              <img src={photo.url} alt={current.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/90">
                <CategoryIcon category={current.category} className="size-10" />
              </div>
            )}
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/75 to-transparent" />
            <span className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-sm">
              {CATEGORY_LABELS[current.category]}
              {kmAway !== null
                ? ` · ${kmAway} km away`
                : current.zone === "nearby" && typeof current.distanceKm === "number"
                  ? ` · Nearby (${current.distanceKm} km)`
                  : " · In the city"}
            </span>
            {photo ? (
              <a
                href={photo.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="absolute bottom-2.5 right-3 max-w-[55%] truncate rounded-full bg-black/55 px-2 py-0.5 font-mono text-[9px] text-white/85 backdrop-blur-sm hover:underline"
              >
                {photo.author} · {photo.license}
              </a>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-sans text-base font-semibold text-foreground">{current.name}</p>
              {current.address ? (
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                  <MapPin className="size-3 shrink-0" aria-hidden /> {current.address}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              variant={alreadyPitched ? "outline" : "default"}
              disabled={alreadyPitched || pitch.pending}
              onClick={() => void pitch.run(current)}
            >
              {alreadyPitched ? <Check className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
              {alreadyPitched ? "Pitched" : "Pitch idea"}
            </Button>
          </div>

          <p className="border-t border-line/40 px-4 py-2 font-mono text-[10px] text-muted-foreground">
            Places via{" "}
            <a href={ATTRIBUTION_GEOAPIFY.href} target="_blank" rel="noreferrer" className="underline">
              Geoapify
            </a>{" "}
            ·{" "}
            <a href={ATTRIBUTION_OSM.href} target="_blank" rel="noreferrer" className="underline">
              OpenStreetMap
            </a>
          </p>
        </motion.div>
      ) : null}
    </Card>
  );
}
