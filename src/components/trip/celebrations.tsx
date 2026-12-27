"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, PartyPopper, Sparkles } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { celebrationKey, nextCelebration, type CelebrationCandidate } from "@/lib/domain/completion";
import { formatDayDate } from "@/lib/domain/time";
import type { TripCelebration } from "@/lib/data/types";
import { useBackend } from "@/lib/hooks/provider";
import { cn } from "@/lib/utils";

const CONFETTI_COLORS = ["#15803d", "#9280e3", "#f7a6c0", "#fdd775", "#a3e635", "#2b2b36"];

// Deterministic confetti layout so the celebration looks the same every time.
const CONFETTI = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  delay: ((i * 13) % 20) / 10,
  duration: 1.9 + ((i * 7) % 11) / 10,
  drift: ((i * 17) % 60) - 30,
  spin: 320 + ((i * 53) % 420),
  color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
  shape: i % 3 === 0 ? "round" : i % 3 === 1 ? "bar" : "dot",
}));

function Confetti() {
  const reduce = useReducedMotion();
  if (reduce) {
    return (
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {CONFETTI.slice(0, 10).map((piece, i) => (
          <span
            key={i}
            className="absolute size-1.5 rounded-full opacity-60"
            style={{ left: `${piece.left}%`, top: `${(i * 23) % 80 + 8}%`, backgroundColor: piece.color }}
          />
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {CONFETTI.map((piece, i) => (
        <motion.span
          key={i}
          className={cn(
            "absolute top-0 block",
            piece.shape === "round" && "size-2 rounded-full",
            piece.shape === "bar" && "h-3 w-1.5 rounded-[2px]",
            piece.shape === "dot" && "size-1.5 rounded-full",
          )}
          style={
            {
              left: `${piece.left}%`,
              backgroundColor: piece.color,
              "--confetti-drift": `${piece.drift}px`,
              "--confetti-spin": `${piece.spin}deg`,
              animation: `quorum-confetti-fall ${piece.duration}s ease-in ${piece.delay}s 2 both`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Watches real trip completion data and shows a joyful popup once per traveller
 * when a day's plans are all done, and again when the whole trip is complete.
 */
export function CelebrationWatcher() {
  const backend = useBackend();
  const { bundle, tripId, me } = useTrip();
  const [active, setActive] = React.useState<CelebrationCandidate | null>(null);
  const seenLocalRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    if (active) return;
    const localSeen: TripCelebration[] = Array.from(seenLocalRef.current).map((key) => {
      const idx = key.indexOf(":");
      return {
        tripId,
        userId: me.id,
        kind: key.slice(0, idx) as "day" | "trip",
        refId: key.slice(idx + 1),
        celebratedAt: "",
      };
    });

    const candidate = nextCelebration({
      days: bundle.days,
      items: bundle.items,
      completions: bundle.completions ?? [],
      celebrations: [...(bundle.celebrations ?? []), ...localSeen],
      tripStatus: bundle.trip.status,
    });
    if (!candidate) return;

    seenLocalRef.current.add(celebrationKey(candidate));
    setActive(candidate);
    // Persist quietly — a missed write must never block the moment or loop the popup.
    void backend.recordCelebration(tripId, candidate.kind, candidate.refId).catch(() => undefined);
  }, [active, backend, bundle, me.id, tripId]);

  return (
    <Dialog
      open={!!active}
      onOpenChange={(open) => {
        if (!open) setActive(null);
      }}
    >
      {active ? <CelebrationContent candidate={active} onClose={() => setActive(null)} /> : null}
    </Dialog>
  );
}

function CelebrationContent({
  candidate,
  onClose,
}: {
  candidate: CelebrationCandidate;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const { bundle, tripId } = useTrip();
  const isDay = candidate.kind === "day";
  const totalDays = Math.max(
    1,
    new Set(bundle.days.map((d) => d.id)).size,
  );
  const dayNumber = isDay ? candidate.dayNumber : totalDays;
  const completedIds = new Set((bundle.completions ?? []).map((c) => c.itemId));
  const tripStops = bundle.items.filter((i) => i.status === "confirmed");
  const totalStops = isDay ? candidate.total : tripStops.length;
  const doneStops = tripStops.filter((i) => completedIds.has(i.id)).length;
  // Day celebrations show the real slice of the whole trip that's done; the trip itself is 100%.
  const pct = !isDay
    ? 100
    : tripStops.length > 0
      ? Math.min(100, Math.round((doneStops / tripStops.length) * 100))
      : 100;

  const kicker = isDay ? `Day ${dayNumber} complete` : "Trip complete";
  const title = isDay ? (dayNumber === 1 ? "Day 1 done!" : `Day ${dayNumber}, done!`) : "That’s a wrap!";
  const copy = isDay
    ? dayNumber === 1
      ? "Day 1 completed successfully — the trip is officially rolling! Every plan for today is checked off."
      : `Day ${dayNumber} completed successfully! ${candidate.total} ${candidate.total === 1 ? "plan" : "plans"} checked off — ${formatDayDate(candidate.day.date)} is in the books.`
    : `Trip complete! ${totalDays} ${totalDays === 1 ? "day" : "days"} and ${totalStops} ${totalStops === 1 ? "stop" : "stops"} of memories, all wrapped up.`;

  return (
    <DialogContent
      hideClose
      className="overflow-hidden border-0 bg-transparent p-0 shadow-none sm:max-w-md"
    >
      <div className="relative overflow-hidden rounded-3xl border-2 border-line bg-card shadow-hard-lg">
        {/* Celebratory header */}
        <div className="relative overflow-hidden bg-[linear-gradient(160deg,var(--lime)_0%,var(--sky)_55%,var(--sun)_100%)] px-5 pb-5 pt-7 text-center dark:bg-[linear-gradient(160deg,#203a2b_0%,#3a2a45_55%,#463b22_100%)]">
          <Confetti />
          <div className="relative z-10">
            <motion.div
              initial={reduce ? false : { scale: 0.7, rotate: -10, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 16 }}
              className="mx-auto flex size-14 items-center justify-center rounded-2xl border-2 border-line bg-card text-primary shadow-hard-sm"
            >
              <PartyPopper className="size-7" aria-hidden />
            </motion.div>
            <p className="mt-3 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-foreground/80">
              {kicker}
            </p>
            <DialogTitle asChild>
              <h2 className="mt-1 font-display text-4xl uppercase leading-[0.95] tracking-wide text-foreground sm:text-[2.75rem]">
                {title}
              </h2>
            </DialogTitle>
          </div>
        </div>

        <div className="space-y-4 px-5 pb-5 pt-4 sm:px-6 sm:pb-6">
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            {copy}
          </DialogDescription>

          <div className="grid grid-cols-3 gap-2">
            <Stat label={isDay ? "Stops done" : "Days"} value={isDay ? String(totalStops) : String(totalDays)} />
            <Stat label={isDay ? "Day" : "Stops"} value={isDay ? `${dayNumber}/${totalDays}` : String(totalStops)} />
            <Stat label="Trip" value={`${pct}%`} />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isDay ? (
              <>
                <Button type="button" className="flex-1" onClick={onClose}>
                  <Sparkles aria-hidden /> Keep going
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/trips/${tripId}`} onClick={onClose}>
                    View plan
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild className="flex-1">
                  <Link href={`/trips/${tripId}/trip?tab=recap`} onClick={onClose}>
                    Open the recap <ArrowRight aria-hidden />
                  </Link>
                </Button>
                <Button type="button" variant="outline" onClick={onClose}>
                  Stay here
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </DialogContent>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line/70 bg-muted/40 px-2 py-2 text-center">
      <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 inline-flex items-center gap-1 font-sans text-lg font-extrabold leading-none text-foreground">
        {value}
      </p>
    </div>
  );
}
