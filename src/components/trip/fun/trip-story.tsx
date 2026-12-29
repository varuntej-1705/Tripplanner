"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Lock,
  Play,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { PlacePhotoResult } from "@/app/api/place-photo/route";
import { computeChallengeScores } from "@/components/trip/fun/trip-challenges";
import { useTrip } from "@/components/trip/trip-context";
import { Avatar } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { cityThemeFor } from "@/lib/city-theme";
import { formatMoney, totalSpentMinor } from "@/lib/domain/money";
import { formatDateRange } from "@/lib/domain/time";
import { useBackend } from "@/lib/hooks/provider";
import { readPassportStamps } from "@/lib/passport";
import { EXPENSE_CATEGORY_LABELS, type ExpenseCategory } from "@/lib/data/types";
import { cn } from "@/lib/utils";

interface StorySlide {
  id: string;
  kicker: string;
  title: string;
  body: string;
  stat?: string;
  statLabel?: string;
  chips?: string[];
  photoUrl?: string | null;
  photoCredit?: string | null;
  isFinale?: boolean;
  isCover?: boolean;
}

export function TripStoryLauncher() {
  const { bundle } = useTrip();
  const theme = React.useMemo(() => cityThemeFor(bundle.trip.destinationName), [bundle.trip.destinationName]);
  const [open, setOpen] = React.useState(false);
  const city = bundle.trip.destinationName.split(",")[0]?.trim() || bundle.trip.destinationName;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "no-print group relative flex w-full items-center justify-between gap-4 overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-left text-white shadow-lg transition-transform hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          theme.gradient,
        )}
      >
        <div aria-hidden className="halftone-soft absolute inset-0 opacity-20" />
        <div className="relative min-w-0">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] opacity-90">
            Swipeable trip story · 7 cards
          </p>
          <p className="mt-1 font-sans text-xl font-bold leading-tight tracking-tight">
            Relive {city}
          </p>
          <p className="mt-0.5 text-xs opacity-90">
            Private recap — share only if you choose.
          </p>
        </div>
        <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-black/25 backdrop-blur-sm transition-transform group-hover:scale-105">
          <Play className="size-5 fill-current pl-0.5" aria-hidden />
        </span>
      </button>

      {open ? <TripStoryViewer onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function TripStoryViewer({ onClose }: { onClose: () => void }) {
  const backend = useBackend();
  const reduce = useReducedMotion();
  const { bundle, tripId, me, roster, schedules } = useTrip();
  const { trip, days, items, expenses, suggestions, proposals, recapPhotos } = bundle;
  const city = trip.destinationName.split(",")[0]?.trim() || trip.destinationName;
  const theme = React.useMemo(() => cityThemeFor(trip.destinationName), [trip.destinationName]);

  const [idx, setIdx] = React.useState(0);
  const [cityPhoto, setCityPhoto] = React.useState<PlacePhotoResult | null>(null);
  const [momentPhotoUrl, setMomentPhotoUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void fetch(
      `/api/place-photo?${new URLSearchParams({
        q: city,
        city,
        lat: String(trip.destinationLat),
        lng: String(trip.destinationLng),
      }).toString()}`,
      { cache: "no-store" },
    )
      .then((r) => r.json() as Promise<{ photo: PlacePhotoResult | null }>)
      .then((data) => {
        if (!cancelled) setCityPhoto(data.photo ?? null);
      })
      .catch(() => undefined);

    if (recapPhotos[0]) {
      void backend
        .getRecapPhotoUrl(recapPhotos[0].id)
        .then((url) => {
          if (!cancelled && url) setMomentPhotoUrl(url);
        })
        .catch(() => undefined);
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setIdx((i) => Math.min(6, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [city, trip.destinationLat, trip.destinationLng, recapPhotos, backend, onClose]);

  const slides: StorySlide[] = React.useMemo(() => {
    const confirmed = items.filter((i) => i.status === "confirmed");
    const totalSpent = totalSpentMinor(expenses);
    const catMap = new Map<ExpenseCategory, number>();
    for (const e of expenses) catMap.set(e.category, (catMap.get(e.category) ?? 0) + e.amountMinor);
    const topCat = Array.from(catMap.entries()).sort((a, b) => b[1] - a[1])[0];

    let walkM = 0;
    for (const d of days) {
      const s = schedules[d.id];
      if (!s) continue;
      for (const stop of s.stops) {
        if (stop.travelFromPrev?.mode === "foot") walkM += stop.travelFromPrev.distanceM;
      }
    }
    const walkKm = (walkM / 1000).toFixed(1);

    const scheduledIdeas = suggestions.filter((s) => s.status === "scheduled").length;
    const planBSaves = proposals.filter((p) => p.appliedAt).length;
    const stamps = readPassportStamps(tripId, me.id).length;

    const scoreMap = computeChallengeScores(
      bundle,
      roster.map((r) => r.profile.id),
      tripId,
      me.id,
    );
    const leader = [...roster]
      .map(({ profile }) => ({ name: profile.displayName.split(" ")[0] ?? "Member", pts: scoreMap.get(profile.id)?.points ?? 0 }))
      .sort((a, b) => b.pts - a.pts)[0];

    return [
      {
        id: "cover",
        kicker: `${formatDateRange(trip.startDate, trip.endDate)} · ${theme.code}`,
        title: trip.name,
        body: `${city}, with ${roster.length} ${roster.length === 1 ? "traveller" : "travellers"}.`,
        photoUrl: cityPhoto?.url ?? null,
        photoCredit: cityPhoto ? `${cityPhoto.author} · ${cityPhoto.license}` : null,
        isCover: true,
      },
      {
        id: "numbers",
        kicker: "By the numbers",
        title: `${confirmed.length} ${confirmed.length === 1 ? "stop" : "stops"} explored`,
        stat: `${days.length}`,
        statLabel: days.length === 1 ? "day together" : "days together",
        body: "Every moment counted toward the memories.",
        chips: [
          `${walkKm} km walked`,
          `${recapPhotos.length} ${recapPhotos.length === 1 ? "photo" : "photos"}`,
        ],
      },
      {
        id: "picks",
        kicker: "Group spirit",
        title: scheduledIdeas > 0 ? `${scheduledIdeas} voted ${scheduledIdeas === 1 ? "idea" : "ideas"} made the cut` : `${suggestions.length} spots pitched together`,
        stat: `${planBSaves}`,
        statLabel: planBSaves === 1 ? "Plan B save" : "Plan B saves",
        body: "Decisions stayed fair, even when plans bent.",
      },
      {
        id: "money",
        kicker: "Fair splits",
        title: expenses.length > 0 ? `${formatMoney(totalSpent, trip.currency)} spent together` : "No expenses logged",
        stat: topCat ? EXPENSE_CATEGORY_LABELS[topCat[0]] : "—",
        statLabel: "biggest category",
        body: "Private budgets stay completely private — never shown here.",
      },
      {
        id: "passport",
        kicker: "Passport & points",
        title: leader ? `${leader.name} led the board` : "Everyone showed up",
        stat: `${stamps}`,
        statLabel: stamps === 1 ? "stamp earned" : "stamps earned",
        body: leader ? `Top score: ${leader.pts} challenge points.` : "Keep stamping stops on your next trip.",
      },
      {
        id: "moment",
        kicker: "Snapshot",
        title: recapPhotos[0]?.caption || `${city}, remembered`,
        body: recapPhotos[0] ? "From your shared trip wall." : "A favourite corner of the journey.",
        photoUrl: momentPhotoUrl ?? cityPhoto?.url ?? null,
        photoCredit: !momentPhotoUrl && cityPhoto ? `${cityPhoto.author} · ${cityPhoto.license}` : null,
      },
      {
        id: "finale",
        kicker: "That’s a wrap",
        title: `See you on the next trip, ${me.displayName.split(" ")[0]}`,
        body: "This story stays private unless you decide to share a summary.",
        isFinale: true,
      },
    ];
  }, [bundle, trip, days, items, expenses, suggestions, proposals, recapPhotos, roster, schedules, tripId, me, city, theme, cityPhoto, momentPhotoUrl]);

  const current = slides[idx]!;
  const shareSummaryText = `${trip.name} (${city}, ${formatDateRange(trip.startDate, trip.endDate)})\n• ${items.filter((i) => i.status === "confirmed").length} stops across ${days.length} days\n• ${formatMoney(totalSpentMinor(expenses), trip.currency)} shared across ${roster.length} travellers\nPlanned with Quorum.`;

  const handleShare = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: trip.name, text: shareSummaryText });
        return;
      }
      await navigator.clipboard.writeText(shareSummaryText);
      toast.success("Trip summary copied");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      toast.error("Couldn’t share right now. Try Copy summary instead.");
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareSummaryText);
      toast.success("Trip summary copied");
    } catch {
      toast.error("Couldn’t copy automatically.");
    }
  };

  const onDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x < -60) setIdx((i) => Math.min(slides.length - 1, i + 1));
    else if (info.offset.x > 60) setIdx((i) => Math.max(0, i - 1));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${trip.name} trip story`}
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="relative flex h-[min(92dvh,680px)] w-full max-w-sm flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl">
        {/* Background gradient & optional photo */}
        <div className={cn("absolute inset-0 bg-gradient-to-br", theme.gradient)} aria-hidden />
        {current.photoUrl ? (
          <img src={current.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" aria-hidden />
        ) : null}
        <div
          aria-hidden
          className={cn(
            "absolute inset-0",
            current.photoUrl
              ? "bg-gradient-to-t from-black/90 via-black/45 to-black/55"
              : "bg-black/25",
          )}
        />

        {/* Top segmented progress + close */}
        <div className="relative z-20 space-y-3 px-4 pt-4">
          <div className="flex gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={slides.length} aria-valuenow={idx + 1}>
            {slides.map((s, i) => (
              <span key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                <span
                  className={cn(
                    "block h-full rounded-full bg-white transition-all duration-300",
                    i <= idx ? "w-full" : "w-0",
                  )}
                />
              </span>
            ))}
          </div>
          <div className="flex items-center justify-between text-white">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest opacity-85">
              {idx + 1} / {slides.length} · {city}
            </span>
            <button
              type="button"
              aria-label="Close trip story"
              onClick={onClose}
              className="flex size-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm hover:bg-black/55"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        {/* Left/Right tap navigation zones (under buttons) */}
        <button
          type="button"
          aria-label="Previous slide"
          onClick={() => setIdx((i) => Math.max(0, i - 1))}
          className="absolute inset-y-20 left-0 z-10 w-1/3 cursor-pointer"
        />
        <button
          type="button"
          aria-label="Next slide"
          onClick={() => setIdx((i) => Math.min(slides.length - 1, i + 1))}
          className="absolute inset-y-20 right-0 z-10 w-1/3 cursor-pointer"
        />

        {/* Active slide content */}
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            drag={reduce ? false : "x"}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.4}
            onDragEnd={onDragEnd}
            initial={reduce ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
            transition={{ duration: 0.22 }}
            className="relative z-20 flex flex-1 flex-col justify-end px-6 pb-6 text-white"
          >
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-white/80">
              {current.kicker}
            </p>

            {current.stat ? (
              <div className="mt-2">
                <p className="font-sans text-6xl font-extrabold leading-none tracking-tight">
                  {current.stat}
                </p>
                <p className="mt-1 font-mono text-xs uppercase tracking-wider text-white/80">
                  {current.statLabel}
                </p>
              </div>
            ) : null}

            <h2 className="mt-3 font-sans text-3xl font-bold leading-[1.08] tracking-tight text-balance">
              {current.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-white/85">{current.body}</p>

            {current.isCover ? (
              <div className="mt-4 flex -space-x-2">
                {roster.slice(0, 6).map(({ profile }) => (
                  <Avatar key={profile.id} name={profile.displayName} tone={profile.accent} src={profile.avatarUrl} size="sm" className="ring-2 ring-white/40" />
                ))}
              </div>
            ) : null}

            {current.chips ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {current.chips.map((c) => (
                  <span key={c} className="rounded-full bg-white/15 px-3 py-1 font-mono text-xs backdrop-blur-sm">
                    {c}
                  </span>
                ))}
              </div>
            ) : null}

            {current.photoCredit ? (
              <p className="mt-3 font-mono text-[10px] text-white/70">Photo: {current.photoCredit}</p>
            ) : null}

            {current.isFinale ? (
              <div className="mt-5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs text-white/80">
                  <Lock className="size-3.5" aria-hidden /> Only shared if you tap share below.
                </div>
                <Button
                  type="button"
                  onClick={() => void handleShare()}
                  className="w-full bg-white text-[#17171d] hover:bg-white/90"
                >
                  <Share2 className="size-4" aria-hidden /> Share trip summary
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleCopy()}
                  className="w-full text-white hover:bg-white/15 hover:text-white"
                >
                  <Copy className="size-4" aria-hidden /> Copy summary text
                </Button>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>

        {/* Bottom prev/next controls */}
        <div className="relative z-20 flex items-center justify-between border-t border-white/15 px-4 py-3 text-white">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-white/15 disabled:opacity-35"
          >
            <ChevronLeft className="size-4" aria-hidden /> Back
          </button>
          <Sparkles className="size-3.5 opacity-60" aria-hidden />
          <button
            type="button"
            disabled={idx === slides.length - 1}
            onClick={() => setIdx((i) => Math.min(slides.length - 1, i + 1))}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium hover:bg-white/15 disabled:opacity-35"
          >
            Next <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
