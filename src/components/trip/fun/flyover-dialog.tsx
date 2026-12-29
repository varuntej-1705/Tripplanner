"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Pause,
  Play,
  Route as RouteIcon,
  X,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import type { PlacePhotoResult } from "@/app/api/place-photo/route";
import { useTheme } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/domain/time";
import { cn } from "@/lib/utils";

const OPENFREEMAP_LIGHT = "https://tiles.openfreemap.org/styles/liberty";
const OPENFREEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";

export interface FlyoverStop {
  id: string;
  order: number;
  title: string;
  lat: number;
  lng: number;
  durationMin?: number | null;
}

/**
 * Full-screen 3D MapLibre Flyover that sweeps cinematically along the day's route,
 * pausing at each stop with a real attributed photo. Respects prefers-reduced-motion.
 */
export function FlyoverDialog({
  open,
  onOpenChange,
  city,
  dayLabel,
  stops,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  city: string;
  dayLabel: string;
  stops: FlyoverStop[];
}) {
  const reduce = useReducedMotion();
  const { resolved } = useTheme();
  const mapNodeRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<MapLibreMap | null>(null);
  const markersRef = React.useRef<Marker[]>([]);

  const [index, setIndex] = React.useState(0);
  const [playing, setPlaying] = React.useState(true);
  const [photos, setPhotos] = React.useState<Record<string, PlacePhotoResult | null>>({});

  // Reset cleanly on open
  React.useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      setIndex(0);
      setPlaying(!reduce);
    }, 0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
      if (e.key === "ArrowRight") setIndex((i) => Math.min(stops.length - 1, i + 1));
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, reduce, stops.length, onOpenChange]);

  // Initialize MapLibre 3D camera + route line
  React.useEffect(() => {
    if (!open || !mapNodeRef.current || stops.length === 0) return;

    setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.js`);
    const first = stops[0]!;
    const map = new MapLibreMap({
      container: mapNodeRef.current,
      style: resolved === "dark" ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT,
      center: [first.lng, first.lat],
      zoom: 14.5,
      pitch: reduce ? 0 : 58,
      bearing: reduce ? 0 : -18,
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.on("load", () => {
      const coords = stops.map((s) => [s.lng, s.lat] as [number, number]);
      if (coords.length >= 2) {
        map.addSource("flyover-route", {
          type: "geojson",
          data: {
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: coords },
          },
        });
        map.addLayer({
          id: "flyover-route-glow",
          type: "line",
          source: "flyover-route",
          paint: {
            "line-color": resolved === "dark" ? "#8bcf8b" : "#15803d",
            "line-width": 10,
            "line-opacity": 0.25,
          },
        });
        map.addLayer({
          id: "flyover-route-line",
          type: "line",
          source: "flyover-route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": resolved === "dark" ? "#8bcf8b" : "#15803d",
            "line-width": 4,
          },
        });
      }

      for (const stop of stops) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = String(stop.order);
        el.className =
          "flex size-8 items-center justify-center rounded-full border-2 border-white bg-[#15803d] font-mono text-xs font-bold text-white shadow-lg";
        el.onclick = () => {
          setIndex(Math.max(0, stops.findIndex((s) => s.id === stop.id)));
          setPlaying(false);
        };
        const marker = new Marker({ element: el })
          .setLngLat([stop.lng, stop.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    });

    return () => {
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [open, stops, resolved, reduce]);

  // Sweep camera smoothly to active stop
  const active = stops[index] ?? null;
  React.useEffect(() => {
    const map = mapRef.current;
    if (!open || !map || !active) return;

    const bearing = ((index * 38) % 120) - 40;
    if (reduce) {
      map.jumpTo({ center: [active.lng, active.lat], zoom: 14.5, pitch: 0, bearing: 0 });
    } else {
      map.flyTo({
        center: [active.lng, active.lat],
        zoom: 15.2,
        pitch: 58,
        bearing,
        duration: 2100,
        essential: true,
      });
    }
  }, [open, active, index, reduce]);

  // Lazy-fetch photo for the paused stop
  React.useEffect(() => {
    if (!open || !active || active.id in photos) return;
    let cancelled = false;
    const params = new URLSearchParams({
      q: active.title,
      city,
      lat: String(active.lat),
      lng: String(active.lng),
    });
    void fetch(`/api/place-photo?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json() as Promise<{ photo: PlacePhotoResult | null }>)
      .then((data) => {
        if (!cancelled) {
          setPhotos((prev) => ({ ...prev, [active.id]: data.photo ?? null }));
        }
      })
      .catch(() => {
        if (!cancelled) setPhotos((prev) => ({ ...prev, [active.id]: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [open, active, city, photos]);

  // Auto-advance timer when playing
  React.useEffect(() => {
    if (!open || !playing || stops.length <= 1) return;
    const t = window.setTimeout(() => {
      setIndex((i) => {
        if (i >= stops.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 4600);
    return () => window.clearTimeout(t);
  }, [open, playing, index, stops.length]);

  if (!open || typeof document === "undefined") return null;

  const activePhoto = active ? photos[active.id] ?? null : null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-state="open"
      aria-label={`3D flyover of ${dayLabel}`}
      className="fixed inset-0 z-[80] flex flex-col bg-background"
    >
      <div ref={mapNodeRef} className="absolute inset-0 h-full w-full" />

      {/* Top overlay chrome */}
      <div className="relative z-10 flex items-center justify-between gap-3 px-4 pb-3 pt-3 safe-top">
        <div className="inline-flex items-center gap-2 rounded-full border border-line/70 bg-card/90 px-3.5 py-1.5 backdrop-blur-md">
          <RouteIcon className="size-4 text-primary" aria-hidden />
          <span className="text-xs font-semibold text-foreground">
            3D Flyover · {dayLabel}
          </span>
        </div>
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label="Close 3D flyover"
          onClick={() => onOpenChange(false)}
          className="rounded-full bg-card/90 backdrop-blur-md"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>

      {/* Bottom floating stop card + playback controls */}
      {active ? (
        <div className="relative z-10 mt-auto mx-auto w-full max-w-md px-4 pb-4 safe-bottom">
          <div className="overflow-hidden rounded-3xl border border-line/70 bg-card/95 shadow-hard-xl backdrop-blur-md">
            <div className="flex gap-3 p-3">
              {activePhoto ? (
                <div className="relative size-20 shrink-0 overflow-hidden rounded-2xl bg-muted">
                  <img
                    src={activePhoto.url}
                    alt={active.title}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col justify-center">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                  Stop {active.order} of {stops.length}
                </span>
                <p className="truncate font-brand text-xl font-bold leading-tight text-foreground">
                  {active.title}
                </p>
                {active.durationMin ? (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="size-3" aria-hidden /> {formatDuration(active.durationMin)}
                  </p>
                ) : null}
                {activePhoto ? (
                  <a
                    href={activePhoto.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 truncate font-mono text-[9px] text-muted-foreground underline"
                  >
                    {activePhoto.author} · {activePhoto.license}
                  </a>
                ) : null}
              </div>
            </div>

            {/* Progress dots */}
            <div className="flex items-center justify-center gap-1 px-4 pb-2">
              {stops.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Jump to stop ${s.order}: ${s.title}`}
                  onClick={() => {
                    setIndex(idx);
                    setPlaying(false);
                  }}
                  className={cn(
                    "h-1.5 rounded-full transition-all",
                    idx === index ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30",
                  )}
                />
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line/60 px-3 py-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={index <= 0}
                onClick={() => {
                  setIndex((i) => Math.max(0, i - 1));
                  setPlaying(false);
                }}
              >
                <ChevronLeft className="size-4" aria-hidden /> Prev
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (!playing && index >= stops.length - 1) setIndex(0);
                  setPlaying((p) => !p);
                }}
              >
                {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                {playing ? "Pause" : index >= stops.length - 1 ? "Replay" : "Play"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={index >= stops.length - 1}
                onClick={() => {
                  setIndex((i) => Math.min(stops.length - 1, i + 1));
                  setPlaying(false);
                }}
              >
                Next <ChevronRight className="size-4" aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
