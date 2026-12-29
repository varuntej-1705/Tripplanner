"use client";

import * as React from "react";
import { Check, ExternalLink, MapPin, Navigation, Plus, RefreshCw, Sparkles } from "lucide-react";
import { useReducedMotion } from "motion/react";
import type { PlacePhotoResult } from "@/app/api/place-photo/route";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { cityThemeFor } from "@/lib/city-theme";
import type { CityBookIndexResponse } from "@/lib/city-book-types";
import { CATEGORY_LABELS, type Category } from "@/lib/data/types";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import type { PlacesPageResponse } from "@/lib/places-types";

interface RevealPlace {
  id: string;
  name: string;
  category: Category;
  address: string | null;
  lat: number | null;
  lng: number | null;
  wikiUrl: string | null;
  wikidataId?: string | null;
  wikiTitle?: string | null;
  zone?: "in_city" | "nearby";
  distanceKm?: number;
  photo: PlacePhotoResult | null;
}

function parseCityState(destinationName: string): { city: string; state: string } {
  const parts = destinationName.split(",").map((p) => p.trim()).filter(Boolean);
  return { city: parts[0] ?? destinationName, state: parts[1] ?? "" };
}

/**
 * Scratch-to-Reveal card: lets users scratch a metallic foil canvas (by finger/mouse,
 * or via an accessible "Reveal now" button) to unveil a real nearby place with photo,
 * attribution, "Add to trip", and "Navigate". Never invents places.
 */
export function ScratchToRevealCard({ preferredDayId }: { preferredDayId?: string | null }) {
  const backend = useBackend();
  const online = useOnline();
  const reduce = useReducedMotion();
  const { bundle, tripId } = useTrip();
  const { trip } = bundle;
  const { city, state } = React.useMemo(() => parseCityState(trip.destinationName), [trip.destinationName]);
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const scratchingRef = React.useRef(false);
  const lastPtRef = React.useRef<{ x: number; y: number } | null>(null);
  const checkCounterRef = React.useRef(0);

  const [pool, setPool] = React.useState<RevealPlace[]>([]);
  const [poolIdx, setPoolIdx] = React.useState(0);
  const [current, setCurrent] = React.useState<RevealPlace | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [revealed, setRevealed] = React.useState(false);
  const [scratchPct, setScratchPct] = React.useState(0);
  const [addedIds, setAddedIds] = React.useState<Set<string>>(() => new Set());

  const addIdea = useAction(
    (place: RevealPlace) =>
      backend.addSuggestion({
        tripId,
        name: place.name.slice(0, 80),
        category: place.category,
        address: place.address ? place.address.slice(0, 160) : null,
        lat: place.lat,
        lng: place.lng,
        externalUrl: place.wikiUrl ? place.wikiUrl.slice(0, 500) : null,
        indoor: false,
        preferredDayId: preferredDayId ?? null,
        pitch: `Revealed via Scratch card in ${city}`,
      }),
    {
      invalidate: true,
      success: (_r, place) => `Added ${place.name} to Ideas`,
      onSuccess: (_r, place) => setAddedIds((prev) => new Set(prev).add(place.id)),
    },
  );

  const paintFoil = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, Math.round(rect.width || 320));
    const h = Math.max(180, Math.round(rect.height || 210));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Metallic brushed foil gradient
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#d4d4dc");
    grad.addColorStop(0.28, "#f1f1f5");
    grad.addColorStop(0.55, "#c1c4cf");
    grad.addColorStop(0.82, "#eaedf2");
    grad.addColorStop(1, "#aeb2c0");
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle sparkle grain
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    for (let i = 0; i < 160; i += 1) {
      ctx.fillRect((i * 73) % w, (i * 41) % h, 2, 2);
    }

    // Crisp embossed prompt text
    ctx.fillStyle = "rgba(23,23,29,0.72)";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Scratch to reveal a place", w / 2, h / 2 - 10);
    ctx.fillStyle = "rgba(23,23,29,0.48)";
    ctx.font = "500 12px ui-monospace, monospace";
    ctx.fillText(`Hidden gem near ${city}`, w / 2, h / 2 + 16);
  }, [city]);

  const enrichWithPhoto = React.useCallback(
    async (base: RevealPlace): Promise<RevealPlace> => {
      try {
        const params = new URLSearchParams({ q: base.name, city });
        if (state) params.set("state", state);
        if (base.lat !== null && base.lng !== null) {
          params.set("lat", String(base.lat));
          params.set("lng", String(base.lng));
        }
        if (base.wikidataId) params.set("wikidata", base.wikidataId);
        if (base.wikiTitle) params.set("wikiTitle", base.wikiTitle);
        const res = await fetch(`/api/place-photo?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return base;
        const data = (await res.json()) as { photo: PlacePhotoResult | null };
        return { ...base, photo: data.photo ?? null };
      } catch {
        return base;
      }
    },
    [city, state],
  );

  const loadPoolAndPick = React.useCallback(
    async (existingPool?: RevealPlace[], nextIdx?: number) => {
      if (!online) {
        setError("Reconnect to discover a real nearby place.");
        return;
      }
      setLoading(true);
      setError(null);
      setRevealed(false);
      setScratchPct(0);
      lastPtRef.current = null;

      try {
        let items = existingPool ?? [];
        if (items.length === 0) {
          // Try Geoapify nearby places first, fall back to City Book verified index.
          try {
            const pRes = await fetch(
              `/api/places?${new URLSearchParams({
                mode: "places",
                city,
                state,
                lat: String(trip.destinationLat),
                lng: String(trip.destinationLng),
                category: "sights",
                limit: "20",
              }).toString()}`,
              { cache: "no-store" },
            );
            if (pRes.ok) {
              const pData = (await pRes.json()) as PlacesPageResponse;
              items = pData.places
                .filter((p) => p.name && p.name.length >= 3)
                .map((p) => ({
                  id: p.id,
                  name: p.name,
                  category: p.category,
                  address: p.address,
                  lat: p.lat,
                  lng: p.lng,
                  wikiUrl: p.website,
                  wikidataId: p.wikidataId ?? null,
                  wikiTitle: p.wikiTitle ?? null,
                  zone: p.zone,
                  distanceKm: p.distanceKm,
                  photo: null,
                }));
            }
          } catch {
            /* fall back to city-book */
          }

          if (items.length === 0) {
            const cRes = await fetch(
              `/api/city-book?${new URLSearchParams({ mode: "index", city, state }).toString()}`,
              { cache: "no-store" },
            );
            if (cRes.ok) {
              const cData = (await cRes.json()) as CityBookIndexResponse;
              items = cData.entries.map((e) => ({
                id: e.id,
                name: e.name,
                category: e.category ?? "sight",
                address: e.address,
                lat: e.lat,
                lng: e.lng,
                wikiUrl: e.wikiTitle
                  ? `https://en.wikipedia.org/wiki/${encodeURIComponent(e.wikiTitle)}`
                  : null,
                wikidataId: e.wikidataId ?? null,
                wikiTitle: e.wikiTitle ?? null,
                zone: e.zone,
                distanceKm: e.distanceKm,
                photo: null,
              }));
            }
          }

          if (items.length === 0) {
            setError(`Couldn’t load places in ${city} right now.`);
            return;
          }
          setPool(items);
        }

        const idx = (nextIdx ?? Math.floor(Math.random() * items.length)) % items.length;
        setPoolIdx(idx);
        const picked = await enrichWithPhoto(items[idx]!);
        setCurrent(picked);
        window.requestAnimationFrame(() => paintFoil());
      } catch {
        setError("Couldn’t load a scratch card right now.");
      } finally {
        setLoading(false);
      }
    },
    [online, city, state, trip.destinationLat, trip.destinationLng, enrichWithPhoto, paintFoil],
  );

  React.useEffect(() => {
    if (current && !revealed) {
      const id = window.requestAnimationFrame(() => paintFoil());
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [current, revealed, paintFoil]);

  const computeClearedPct = () => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return 0;
    const { width, height } = canvas;
    if (!width || !height) return 0;
    const data = ctx.getImageData(0, 0, width, height).data;
    let cleared = 0;
    let total = 0;
    const stride = 32; // sample sparsely for instant 60fps mobile feel
    for (let i = 3; i < data.length; i += 4 * stride) {
      total += 1;
      if (data[i]! < 120) cleared += 1;
    }
    return total ? Math.round((cleared / total) * 100) : 0;
  };

  const scratchAt = (clientX: number, clientY: number) => {
    if (revealed || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 44;
    ctx.beginPath();
    if (lastPtRef.current) {
      ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    } else {
      ctx.moveTo(x - 0.5, y);
    }
    ctx.lineTo(x, y);
    ctx.stroke();
    lastPtRef.current = { x, y };

    checkCounterRef.current += 1;
    if (checkCounterRef.current % 6 === 0) {
      const pct = computeClearedPct();
      setScratchPct(pct);
      if (pct >= 42) {
        setRevealed(true);
      }
    }
  };

  const added = current ? addedIds.has(current.id) : false;

  return (
    <Card className="space-y-3.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-xl bg-sun text-sun-foreground">
            <Sparkles className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Scratch to reveal</h3>
            <p className="text-xs text-muted-foreground">Uncover a real spot in {city}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => void loadPoolAndPick(pool, pool.length ? poolIdx + 1 : undefined)}
        >
          {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" aria-hidden />}
          {current ? "New card" : "Deal card"}
        </Button>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {!current && !loading ? (
        <div className="rounded-2xl border border-dashed border-line bg-muted/30 px-4 py-6 text-center">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Tap <strong>Deal card</strong> to load a real hidden gem in {city} under a scratch-off foil.
          </p>
        </div>
      ) : null}

      {loading ? (
        <div className="flex h-52 items-center justify-center gap-2 rounded-2xl bg-muted/40 text-xs text-muted-foreground">
          <Spinner className="size-4 text-primary" /> Preparing scratch card…
        </div>
      ) : current ? (
        <div className="space-y-3">
          <div className="relative h-52 w-full overflow-hidden rounded-2xl border border-line/70 bg-card select-none">
            {/* Revealed real place card underneath */}
            <div className="flex h-full w-full flex-col">
              <div className={`relative h-32 w-full shrink-0 overflow-hidden bg-gradient-to-br ${theme.gradient}`}>
                {current.photo ? (
                  <>
                    <img
                      src={current.photo.url}
                      alt={current.name}
                      className="h-full w-full object-cover"
                    />
                    <a
                      href={current.photo.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute bottom-1.5 left-1.5 max-w-[92%] truncate rounded bg-black/55 px-1.5 py-0.5 font-mono text-[9px] text-white/90"
                    >
                      {current.photo.author} · {current.photo.license}
                    </a>
                  </>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/85">
                    <MapPin className="size-7" aria-hidden />
                  </div>
                )}
              </div>
              <div className="flex flex-1 flex-col justify-center gap-0.5 px-3.5 py-2">
                <span className="font-mono text-[10px] font-semibold text-primary">
                  {CATEGORY_LABELS[current.category]}
                  {current.zone === "nearby" && typeof current.distanceKm === "number"
                    ? ` · Nearby (${current.distanceKm} km)`
                    : " · In the city"}
                </span>
                <p className="truncate font-brand text-lg font-bold leading-tight text-foreground">
                  {current.name}
                </p>
                {current.address ? (
                  <p className="truncate text-[11px] text-muted-foreground">{current.address}</p>
                ) : null}
              </div>
            </div>

            {/* Interactive foil canvas overlay */}
            {!revealed && !reduce ? (
              <canvas
                ref={canvasRef}
                onPointerDown={(e) => {
                  scratchingRef.current = true;
                  lastPtRef.current = null;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scratchAt(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!scratchingRef.current) return;
                  scratchAt(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  scratchingRef.current = false;
                  lastPtRef.current = null;
                }}
                onPointerCancel={() => {
                  scratchingRef.current = false;
                  lastPtRef.current = null;
                }}
                aria-label="Scratch off foil to reveal a real nearby place"
                className="absolute inset-0 h-full w-full touch-none cursor-crosshair transition-opacity duration-300"
              />
            ) : !revealed && reduce ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted/95 text-center backdrop-blur-sm">
                <p className="text-sm font-semibold text-foreground">Hidden gem ready</p>
                <Button type="button" size="sm" onClick={() => setRevealed(true)}>
                  Reveal place
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!revealed ? (
              <>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {scratchPct > 0 ? `${scratchPct}% scratched` : "Swipe across the card to scratch"}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRevealed(true)}>
                  Reveal now
                </Button>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={added || addIdea.pending}
                  onClick={() => void addIdea.run(current)}
                  className="flex-1"
                >
                  {added ? <Check className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
                  {added ? "Added to trip" : "Add to trip"}
                </Button>
                {current.lat !== null && current.lng !== null ? (
                  <Button asChild size="sm" variant="outline">
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${current.lat},${current.lng}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Navigation className="size-3.5" aria-hidden /> Navigate
                    </a>
                  </Button>
                ) : current.wikiUrl ? (
                  <Button asChild size="sm" variant="outline">
                    <a href={current.wikiUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="size-3.5" aria-hidden /> Info
                    </a>
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
