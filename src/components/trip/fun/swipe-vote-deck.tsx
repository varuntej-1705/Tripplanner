"use client";

import * as React from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type PanInfo,
} from "motion/react";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  Clock,
  Heart,
  RotateCcw,
  Sparkles,
  ThumbsUp,
  X,
} from "lucide-react";
import type { PlacePhotoResult } from "@/app/api/place-photo/route";
import { useTrip } from "@/components/trip/trip-context";
import { CategoryIcon } from "@/components/trip/ui";
import { Button } from "@/components/ui/button";
import { cityThemeFor } from "@/lib/city-theme";
import { formatMoney } from "@/lib/domain/money";
import { formatDuration } from "@/lib/domain/time";
import { useAction, useBackend, useOnline } from "@/lib/hooks/provider";
import { CATEGORY_LABELS, type Place, type Suggestion, type SuggestionVote } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const SWIPE_THRESHOLD = 95;

/** Session-wide in-memory photo cache (v2: keyed with coordinates so wrong-city photos never stick). */
const photoCache = new Map<string, PlacePhotoResult | null>();

function usePlacePhoto(
  query: string,
  city: string,
  lat: number | null,
  lng: number | null,
  enabled: boolean,
): PlacePhotoResult | null {
  const online = useOnline();
  const key = `v2::${city}::${query}::${lat?.toFixed(3) ?? ""}::${lng?.toFixed(3) ?? ""}`.toLowerCase();
  const [photo, setPhoto] = React.useState<PlacePhotoResult | null>(() => photoCache.get(key) ?? null);

  React.useEffect(() => {
    if (!enabled || !online || !query || lat === null || lng === null) return;
    if (photoCache.has(key)) {
      const id = window.setTimeout(() => setPhoto(photoCache.get(key) ?? null), 0);
      return () => window.clearTimeout(id);
    }
    let cancelled = false;
    const params = new URLSearchParams({ q: query, city, lat: String(lat), lng: String(lng) });
    void fetch(`/api/place-photo?${params.toString()}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ photo: PlacePhotoResult | null }>)
      .then((data) => {
        photoCache.set(key, data.photo ?? null);
        if (!cancelled) setPhoto(data.photo ?? null);
      })
      .catch(() => {
        photoCache.set(key, null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, online, query, city, lat, lng, key]);

  return photo;
}

export function SwipeVoteDeck({
  suggestions,
  onExit,
  onSchedule,
}: {
  suggestions: Suggestion[];
  onExit: () => void;
  onSchedule?: (suggestion: Suggestion) => void;
}) {
  const backend = useBackend();
  const reduce = useReducedMotion();
  const { bundle, me, roster, placeById, profileOf, canManage } = useTrip();
  const { trip, suggestionVotes } = bundle;
  const city = trip.destinationName.split(",")[0]?.trim() || trip.destinationName;
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);

  const [index, setIndex] = React.useState(0);
  const [history, setHistory] = React.useState<Array<{ id: string; prevIndex: number }>>([]);
  const [matchCard, setMatchCard] = React.useState<{ suggestion: Suggestion; place: Place | undefined; upCount: number } | null>(null);

  const vote = useAction(
    (suggestionId: string, value: 1 | -1) => backend.voteSuggestion(suggestionId, value),
    { invalidate: true },
  );

  const active = suggestions[index] ?? null;
  const nextOne = suggestions[index + 1] ?? null;
  const nextTwo = suggestions[index + 2] ?? null;

  const commitVote = (direction: "yes" | "skip") => {
    if (!active) return;
    const target = active;
    const place = placeById.get(target.placeId);
    const votes = suggestionVotes.filter((v) => v.suggestionId === target.id);
    const myPrev = votes.find((v) => v.userId === me.id)?.value ?? 0;
    const upWithoutMe = votes.filter((v) => v.userId !== me.id && v.value === 1).length;
    const downWithoutMe = votes.filter((v) => v.userId !== me.id && v.value === -1).length;

    void vote.run(target.id, direction === "yes" ? 1 : -1);

    setHistory((h) => [...h, { id: target.id, prevIndex: index }]);
    setIndex((i) => i + 1);

    if (direction === "yes" && myPrev !== 1) {
      const nextUp = upWithoutMe + 1;
      const isMatch = nextUp > roster.length / 2 || (nextUp >= 2 && nextUp > downWithoutMe);
      if (isMatch) {
        setMatchCard({ suggestion: target, place, upCount: nextUp });
      }
    }
  };

  const handleUndo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setIndex(last.prevIndex);
  };

  const handleReset = () => {
    setHistory([]);
    setIndex(0);
    setMatchCard(null);
  };

  return (
    <div className="mx-auto max-w-sm space-y-4">
      {/* Compact top bar */}
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onExit} className="-ml-2 text-muted-foreground">
          <ArrowLeft className="size-4" aria-hidden /> List
        </Button>
        <span className="font-mono text-xs text-muted-foreground">
          {active ? `${Math.min(index + 1, suggestions.length)} / ${suggestions.length}` : "Done"}
        </span>
      </div>

      {/* Stacked card area */}
      <div className="relative h-[430px] w-full select-none">
        {!active ? (
          <div className="flex h-full flex-col items-center justify-center rounded-3xl border border-dashed border-line/70 bg-card/60 px-6 text-center">
            <span
              className="flex size-14 items-center justify-center rounded-2xl text-[#17171d]"
              style={{ backgroundColor: theme.accentHex }}
            >
              <Sparkles className="size-6" aria-hidden />
            </span>
            <h2 className="mt-4 font-sans text-xl font-bold tracking-tight text-foreground">
              All caught up
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              You voted on every open idea for {city}.
            </p>
            <div className="mt-5 flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                <RotateCcw className="size-3.5" aria-hidden /> Swipe again
              </Button>
              <Button type="button" size="sm" onClick={onExit}>
                Back to ideas
              </Button>
            </div>
          </div>
        ) : (
          <>
            {nextTwo ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-6 bottom-0 top-5 rounded-3xl border border-line/50 bg-card/50 opacity-55"
              />
            ) : null}
            {nextOne ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-3 bottom-0 top-2.5 rounded-3xl border border-line/60 bg-card/80 shadow-md"
              />
            ) : null}

            <AnimatePresence mode="popLayout">
              <DraggableIdeaCard
                key={active.id}
                suggestion={active}
                place={placeById.get(active.placeId)}
                proposerName={profileOf(active.proposedBy).displayName.split(" ")[0] ?? "Member"}
                votes={suggestionVotes.filter((v) => v.suggestionId === active.id)}
                city={city}
                currency={trip.currency}
                gradient={theme.gradient}
                accentHex={theme.accentHex}
                reduceMotion={!!reduce}
                onSwipe={commitVote}
              />
            </AnimatePresence>
          </>
        )}

        {/* Match celebration overlay */}
        <AnimatePresence>
          {matchCard ? (
            <motion.div
              role="dialog"
              aria-label="Group match celebration"
              initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 320, damping: 24 }}
              className="absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden rounded-3xl border border-line/80 bg-card/96 px-6 text-center shadow-2xl backdrop-blur-md"
            >
              {/* Subtle confetti burst (skipped when reduced motion is enabled) */}
              {!reduce ? (
                <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
                  {Array.from({ length: 14 }).map((_, i) => {
                    const angle = (i / 14) * Math.PI * 2;
                    const tx = Math.cos(angle) * (95 + (i % 3) * 28);
                    const ty = Math.sin(angle) * (95 + (i % 2) * 32) - 20;
                    return (
                      <motion.span
                        key={i}
                        initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                        animate={{ x: tx, y: ty, scale: 1, opacity: 0, rotate: i * 45 }}
                        transition={{ duration: 0.9, ease: "easeOut" }}
                        className="absolute left-1/2 top-1/2 size-2.5 rounded-sm"
                        style={{
                          backgroundColor:
                            i % 3 === 0 ? theme.accentHex : i % 3 === 1 ? theme.secondaryHex : "#8bcf8b",
                        }}
                      />
                    );
                  })}
                </div>
              ) : null}

              <span
                className="flex size-16 items-center justify-center rounded-full text-[#17171d] shadow-lg"
                style={{ backgroundColor: theme.accentHex }}
              >
                <Heart className="size-8 fill-current" aria-hidden />
              </span>
              <p className="mt-4 font-mono text-xs font-semibold uppercase tracking-widest text-primary">
                Group match · {matchCard.upCount} votes
              </p>
              <h2 className="mt-1 font-sans text-2xl font-bold leading-tight tracking-tight text-foreground">
                {matchCard.place?.name ?? "Top pick"}
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                The group loves this spot.
              </p>
              <div className="mt-6 flex w-full flex-col gap-2">
                {canManage && onSchedule ? (
                  <Button
                    type="button"
                    onClick={() => {
                      const s = matchCard.suggestion;
                      setMatchCard(null);
                      onSchedule(s);
                    }}
                  >
                    <CalendarPlus className="size-4" aria-hidden /> Add to schedule
                  </Button>
                ) : null}
                <Button type="button" variant={canManage && onSchedule ? "outline" : "default"} onClick={() => setMatchCard(null)}>
                  Keep swiping
                </Button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Tactile action buttons (keyboard & desktop friendly) */}
      {active ? (
        <div className="flex items-center justify-center gap-4 pt-1">
          <button
            type="button"
            aria-label="Skip this idea"
            onClick={() => commitVote("skip")}
            className="inline-flex size-14 items-center justify-center rounded-full border border-line/70 bg-card text-foreground shadow-md transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <X className="size-6" aria-hidden />
          </button>

          <button
            type="button"
            aria-label="Undo last swipe"
            disabled={history.length === 0}
            onClick={handleUndo}
            className="inline-flex size-10 items-center justify-center rounded-full border border-line/60 bg-muted/60 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-35"
          >
            <RotateCcw className="size-4" aria-hidden />
          </button>

          <button
            type="button"
            aria-label="Vote yes on this idea"
            onClick={() => commitVote("yes")}
            className="inline-flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Check className="size-6" strokeWidth={2.5} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function DraggableIdeaCard({
  suggestion,
  place,
  proposerName,
  votes,
  city,
  currency,
  gradient,
  accentHex,
  reduceMotion,
  onSwipe,
}: {
  suggestion: Suggestion;
  place: Place | undefined;
  proposerName: string;
  votes: SuggestionVote[];
  city: string;
  currency: string;
  gradient: string;
  accentHex: string;
  reduceMotion: boolean;
  onSwipe: (direction: "yes" | "skip") => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-12, 12]);
  const yesOpacity = useTransform(x, [20, 100], [0, 1]);
  const skipOpacity = useTransform(x, [-100, -20], [1, 0]);
  const photo = usePlacePhoto(
    place?.name ?? "",
    city,
    place?.lat ?? null,
    place?.lng ?? null,
    !!place,
  );

  const upCount = votes.filter((v) => v.value === 1).length;

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x > SWIPE_THRESHOLD) onSwipe("yes");
    else if (info.offset.x < -SWIPE_THRESHOLD) onSwipe("skip");
  };

  return (
    <motion.article
      drag={reduceMotion ? false : "x"}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.85}
      onDragEnd={handleDragEnd}
      style={{ x, rotate: reduceMotion ? 0 : rotate }}
      initial={reduceMotion ? { opacity: 1 } : { scale: 0.96, opacity: 0 }}
      animate={{ scale: 1, opacity: 1, x: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, transition: { duration: 0.18 } }}
      className="absolute inset-0 z-10 flex cursor-grab flex-col overflow-hidden rounded-3xl border border-line/80 bg-card shadow-xl active:cursor-grabbing"
    >
      {/* Large photo or bold city-themed fallback */}
      <div className={cn("relative flex-1 overflow-hidden bg-gradient-to-br", gradient)}>
        {photo ? (
          <img
            src={photo.url}
            alt={place?.name ?? "Destination"}
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-white/95">
            <div aria-hidden className="halftone-soft absolute inset-0 opacity-25" />
            <span className="relative flex size-16 items-center justify-center rounded-2xl bg-black/20 backdrop-blur-sm">
              <CategoryIcon category={place?.category ?? "other"} className="size-8" />
            </span>
            <p className="relative mt-3 font-mono text-xs font-semibold uppercase tracking-widest opacity-85">
              {city}
            </p>
          </div>
        )}

        {/* Dark bottom scrim for crisp text legibility */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 via-black/35 to-transparent"
        />

        {/* Swipe stamps */}
        {!reduceMotion ? (
          <>
            <motion.span
              style={{ opacity: yesOpacity }}
              className="pointer-events-none absolute left-4 top-4 -rotate-12 rounded-xl border-2 border-[#8bcf8b] bg-black/50 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-[#8bcf8b] backdrop-blur-xs"
            >
              Yes
            </motion.span>
            <motion.span
              style={{ opacity: skipOpacity }}
              className="pointer-events-none absolute right-4 top-4 rotate-12 rounded-xl border-2 border-white bg-black/50 px-3 py-1 font-mono text-sm font-bold uppercase tracking-widest text-white backdrop-blur-xs"
            >
              Skip
            </motion.span>
          </>
        ) : null}

        {/* Category pill */}
        <span className="absolute left-3.5 bottom-3.5 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
          <CategoryIcon category={place?.category ?? "other"} className="size-3.5" />
          {CATEGORY_LABELS[place?.category ?? "other"]}
        </span>

        {/* Photo attribution */}
        {photo ? (
          <a
            href={photo.sourceUrl}
            target="_blank"
            rel="noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-3.5 right-3.5 max-w-[55%] truncate rounded-full bg-black/55 px-2 py-0.5 font-mono text-[10px] text-white/85 backdrop-blur-sm hover:underline"
          >
            {photo.author} · {photo.license}
          </a>
        ) : null}
      </div>

      {/* Compact card details */}
      <div className="space-y-2 p-5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-sans text-xl font-bold leading-tight tracking-tight text-foreground">
            {place?.name ?? "Idea"}
          </h3>
          {upCount > 0 ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-semibold text-[#17171d]"
              style={{ backgroundColor: accentHex }}
            >
              <ThumbsUp className="size-3" aria-hidden /> {upCount}
            </span>
          ) : null}
        </div>
        {suggestion.pitch ? (
          <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">{suggestion.pitch}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-xs text-muted-foreground">
          <span>By {proposerName}</span>
          {place?.estimatedDurationMinutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden /> {formatDuration(place.estimatedDurationMinutes)}
            </span>
          ) : null}
          {place?.estimatedCostMinor !== null && place?.estimatedCostMinor !== undefined ? (
            <span>{formatMoney(place.estimatedCostMinor, currency)}</span>
          ) : null}
        </div>
      </div>
    </motion.article>
  );
}
