"use client";

import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, MapPin, Navigation, Stamp, X } from "lucide-react";
import { toast } from "sonner";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cityThemeFor } from "@/lib/city-theme";
import {
  distanceKm,
  readPassportStamps,
  removePassportStamp,
  requestCurrentLocation,
  stampPassportStop,
  type PassportStamp,
} from "@/lib/passport";
import { placePoint } from "@/lib/domain/schedule";
import type { ItineraryItem, Place } from "@/lib/data/types";
import { cn } from "@/lib/utils";

function usePassportStamps(tripId: string, userId: string): PassportStamp[] {
  const [stamps, setStamps] = React.useState<PassportStamp[]>([]);

  React.useEffect(() => {
    const sync = () => setStamps(readPassportStamps(tripId, userId));
    const timer = window.setTimeout(sync, 0);
    window.addEventListener("quorum-passport-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("quorum-passport-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, [tripId, userId]);

  return stamps;
}

/** Optional one-tap check-in control (used in Today's expanded stop card). */
export function CheckInControl({
  item,
  place,
}: {
  item: ItineraryItem;
  place: Place | undefined;
}) {
  const { bundle, tripId, me } = useTrip();
  const city = bundle.trip.destinationName.split(",")[0]?.trim() || bundle.trip.destinationName;
  const stamps = usePassportStamps(tripId, me.id);
  const existing = stamps.find((s) => s.itemId === item.id);
  const [busy, setBusy] = React.useState(false);

  const checkIn = async (withLocation: boolean) => {
    setBusy(true);
    try {
      let km: number | null = null;
      let verified = false;
      if (withLocation) {
        const pos = await requestCurrentLocation();
        const pt = placePoint(place);
        if (pt) {
          km = Number(distanceKm(pos.lat, pos.lng, pt.lat, pt.lng).toFixed(1));
          verified = km <= 2;
        } else {
          verified = true;
        }
      }
      stampPassportStop(tripId, me.id, {
        itemId: item.id,
        stopTitle: item.title,
        city,
        verifiedByLocation: verified,
        distanceKm: km,
      });
      toast.success(
        verified && km !== null
          ? `Stamped! ${km} km from ${item.title}`
          : "Passport stamped!",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t check in.");
    } finally {
      setBusy(false);
    }
  };

  if (existing) {
    return (
      <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/15 px-3 font-mono text-xs font-medium text-primary">
        <Stamp className="size-3.5" aria-hidden /> Stamped
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void checkIn(false)}>
        <Stamp className="size-3.5" aria-hidden /> Check in
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void checkIn(true)} className="text-xs text-muted-foreground">
        <Navigation className="size-3.5" aria-hidden /> Verify location
      </Button>
    </div>
  );
}

/** Travel Passport card showing animated stamps earned across the trip. */
export function TravelPassportCard() {
  const reduce = useReducedMotion();
  const { bundle, tripId, me, placeById } = useTrip();
  const { trip, items } = bundle;
  const city = trip.destinationName.split(",")[0]?.trim() || trip.destinationName;
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);
  const stamps = usePassportStamps(tripId, me.id);
  const confirmedStops = React.useMemo(
    () => items.filter((i) => i.status === "confirmed"),
    [items],
  );
  const [freshId, setFreshId] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [showUnstamped, setShowUnstamped] = React.useState(false);

  const stampIds = new Set(stamps.map((s) => s.itemId));
  const unstampedStops = confirmedStops.filter((s) => !stampIds.has(s.id));

  const handleStamp = async (stop: ItineraryItem, withLocation: boolean) => {
    setBusyId(stop.id);
    try {
      let km: number | null = null;
      let verified = false;
      if (withLocation) {
        const pos = await requestCurrentLocation();
        const pt = stop.placeId ? placePoint(placeById.get(stop.placeId)) : null;
        if (pt) {
          km = Number(distanceKm(pos.lat, pos.lng, pt.lat, pt.lng).toFixed(1));
          verified = km <= 2;
        } else {
          verified = true;
        }
      }
      stampPassportStop(tripId, me.id, {
        itemId: stop.id,
        stopTitle: stop.title,
        city,
        verifiedByLocation: verified,
        distanceKm: km,
      });
      setFreshId(stop.id);
      toast.success(
        verified && km !== null
          ? `Passport stamped · ${km} km away`
          : `Stamped ${stop.title}!`,
      );
      window.setTimeout(() => setFreshId((cur) => (cur === stop.id ? null : cur)), 900);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn’t stamp this stop.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = (itemId: string) => {
    removePassportStamp(tripId, me.id, itemId);
  };

  return (
    <Card padding="none" className="overflow-hidden border border-line/80">
      {/* Bold city-themed passport cover header */}
      <div className={cn("relative overflow-hidden bg-gradient-to-br px-5 py-4 text-white", theme.gradient)}>
        <div aria-hidden className="halftone-soft absolute inset-0 opacity-20" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] opacity-85">
              Travel passport · {theme.code}
            </p>
            <h2 className="mt-0.5 truncate font-sans text-lg font-bold leading-tight tracking-tight">
              {city}
            </h2>
            <p className="mt-0.5 text-xs opacity-90">
              {me.displayName.split(" ")[0]} · {stamps.length} / {Math.max(confirmedStops.length, stamps.length)} stamped
            </p>
          </div>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-black/20 backdrop-blur-sm">
            <Stamp className="size-5" aria-hidden />
          </span>
        </div>
      </div>

      {/* Stamps wall */}
      <div className="space-y-4 p-5">
        {stamps.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line/60 bg-muted/20 px-4 py-5 text-center">
            <p className="text-sm font-medium text-foreground">No stamps yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Check in at stops as you explore. Location is optional.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {stamps.map((stamp) => {
              const isFresh = freshId === stamp.itemId;
              const dateLabel = new Date(stamp.checkedInAt).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
              });
              return (
                <motion.div
                  key={stamp.itemId}
                  initial={
                    isFresh && !reduce
                      ? { scale: 1.9, rotate: stamp.rotationDeg - 14, opacity: 0 }
                      : false
                  }
                  animate={{ scale: 1, rotate: stamp.rotationDeg, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 360, damping: 20 }}
                  className="group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-muted/25 px-2.5 py-3.5 text-center"
                  style={{ borderColor: theme.accentHex, color: theme.accentHex }}
                >
                  <button
                    type="button"
                    aria-label={`Remove stamp for ${stamp.stopTitle}`}
                    onClick={() => handleRemove(stamp.itemId)}
                    className="absolute right-1.5 top-1.5 rounded-full p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                  <span className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] opacity-85">
                    {stamp.city.slice(0, 10)}
                  </span>
                  <span className="mt-1 line-clamp-2 font-sans text-xs font-bold leading-tight text-foreground">
                    {stamp.stopTitle}
                  </span>
                  <span className="mt-1.5 inline-flex items-center gap-1 font-mono text-[10px] font-semibold opacity-90">
                    {stamp.verifiedByLocation ? (
                      <>
                        <MapPin className="size-2.5" aria-hidden />
                        {stamp.distanceKm !== null ? `${stamp.distanceKm}km` : "Here"}
                      </>
                    ) : (
                      <>
                        <Check className="size-2.5" aria-hidden /> {dateLabel}
                      </>
                    )}
                  </span>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* Optional check-in drawer for remaining stops */}
        {unstampedStops.length > 0 ? (
          <div className="space-y-2.5 border-t border-line/40 pt-3">
            <button
              type="button"
              onClick={() => setShowUnstamped((v) => !v)}
              className="text-xs font-medium text-primary hover:underline"
            >
              {showUnstamped
                ? "Hide stops"
                : `Check in to a stop (${unstampedStops.length} left)`}
            </button>
            {showUnstamped ? (
              <ul className="space-y-2">
                {unstampedStops.slice(0, 6).map((stop) => (
                  <li
                    key={stop.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/50 bg-muted/20 px-3 py-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                      {stop.title}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        disabled={busyId === stop.id}
                        onClick={() => void handleStamp(stop, false)}
                      >
                        <Stamp className="size-3" aria-hidden /> Stamp
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Verify location for ${stop.title}`}
                        className="h-7 px-2 text-xs text-muted-foreground"
                        disabled={busyId === stop.id}
                        onClick={() => void handleStamp(stop, true)}
                      >
                        <Navigation className="size-3" aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
