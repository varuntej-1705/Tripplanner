"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useScroll, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";

export interface JourneyStopMeta {
  id: string;
  code: string;
  shortLabel: string;
  title: string;
}

export const JOURNEY_STOPS: readonly JourneyStopMeta[] = [
  { id: "stop-00", code: "00", shortLabel: "Start", title: "Before Quorum" },
  { id: "stop-01", code: "01", shortLabel: "Rooms", title: "Trip rooms" },
  { id: "stop-02", code: "02", shortLabel: "Places", title: "India discovery" },
  { id: "stop-03", code: "03", shortLabel: "Book", title: "City Book" },
  { id: "stop-04", code: "04", shortLabel: "Plan", title: "Shared schedule" },
  { id: "stop-05", code: "05", shortLabel: "Plan B", title: "Replanning" },
  { id: "stop-06", code: "06", shortLabel: "Split", title: "Split & Regroup" },
  { id: "stop-07", code: "07", shortLabel: "Money", title: "Money & UPI" },
  { id: "stop-08", code: "08", shortLabel: "Chat", title: "Private chat" },
  { id: "stop-09", code: "09", shortLabel: "Fun", title: "Play & keepsakes" },
  { id: "stop-how", code: "✓", shortLabel: "Steps", title: "How it works" },
  { id: "stop-privacy", code: "§", shortLabel: "Privacy", title: "Privacy by default" },
] as const;

/**
 * Sticky Passport Compass bar replacing the old coordinate-measured SVG dashed track.
 * - Progress hairline runs purely on GPU `scaleX` from `useScroll` + `useSpring`.
 * - Compass needle rotates smoothly with scroll progress (disabled under reduced motion).
 * - Active stop tracks real visible sections via `IntersectionObserver` + scroll fallback.
 * - Every stop pill and Prev/Next button jumps smoothly straight to that section.
 */
export function JourneyProgressBar({
  containerRef,
  reduce,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  reduce: boolean;
}) {
  const [activeIndex, setActiveIndex] = React.useState(0);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start 70%", "end 80%"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  const needleDeg = useTransform(smoothProgress, [0, 1], [0, 360]);

  React.useEffect(() => {
    const elements = JOURNEY_STOPS.map((stop) => document.getElementById(stop.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (elements.length === 0) return;

    const indexById = new Map<string, number>();
    JOURNEY_STOPS.forEach((s, idx) => indexById.set(s.id, idx));

    const visibleIds = new Set<string>();

    const pickByScrollPosition = () => {
      const triggerY = window.innerHeight * 0.36;
      let current = 0;
      for (let i = 0; i < elements.length; i += 1) {
        const rect = elements[i]!.getBoundingClientRect();
        if (rect.top <= triggerY) {
          current = indexById.get(elements[i]!.id) ?? i;
        }
      }
      return current;
    };

    const syncActive = () => {
      if (visibleIds.size > 0) {
        let best = Number.POSITIVE_INFINITY;
        for (const id of visibleIds) {
          const idx = indexById.get(id);
          if (idx !== undefined && idx < best) best = idx;
        }
        if (Number.isFinite(best)) {
          setActiveIndex(best);
          return;
        }
      }
      setActiveIndex(pickByScrollPosition());
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleIds.add(entry.target.id);
          } else {
            visibleIds.delete(entry.target.id);
          }
        }
        syncActive();
      },
      {
        rootMargin: "-22% 0px -56% 0px",
        threshold: [0, 0.15, 0.4],
      },
    );

    elements.forEach((el) => io.observe(el));

    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (visibleIds.size === 0) setActiveIndex(pickByScrollPosition());
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    syncActive();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const jumpTo = (index: number) => {
    const clamped = Math.max(0, Math.min(JOURNEY_STOPS.length - 1, index));
    const stop = JOURNEY_STOPS[clamped];
    if (!stop) return;
    const el = document.getElementById(stop.id);
    if (!el) return;
    setActiveIndex(clamped);
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  const active = JOURNEY_STOPS[activeIndex] ?? JOURNEY_STOPS[0]!;
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === JOURNEY_STOPS.length - 1;

  return (
    <div className="pointer-events-none sticky top-[calc(env(safe-area-inset-top)+4.5rem)] z-30 pb-3 pt-1">
      <nav
        aria-label="Journey stops"
        className="pointer-events-auto relative overflow-hidden rounded-2xl border border-line/85 bg-card/90 shadow-hard-sm backdrop-blur-md"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
          {/* Rotating mini field-compass + current stop readout */}
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              aria-hidden
              className="relative flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-muted/60"
            >
              <span className="absolute top-[2px] left-1/2 size-1 -translate-x-1/2 rounded-full bg-primary" />
              <motion.svg
                viewBox="0 0 24 24"
                className="size-5"
                style={reduce ? undefined : { rotate: needleDeg }}
              >
                <polygon points="12,3 14.4,12 12,10.6 9.6,12" fill="var(--primary)" />
                <polygon points="12,21 14.4,12 12,13.4 9.6,12" fill="var(--muted-foreground)" opacity="0.55" />
                <circle cx="12" cy="12" r="1.6" fill="var(--foreground)" />
              </motion.svg>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
                  {active.code === "✓" || active.code === "§" ? active.shortLabel : `Stop ${active.code}`}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {activeIndex + 1}/{JOURNEY_STOPS.length}
                </span>
              </div>
              <p className="truncate text-xs font-bold leading-tight text-foreground sm:text-[13px]">
                {active.title}
              </p>
            </div>
          </div>

          {/* Desktop clickable passport stop stamps */}
          <div className="hidden items-center gap-1 lg:flex">
            {JOURNEY_STOPS.map((stop, idx) => {
              const isActive = idx === activeIndex;
              const isPassed = idx < activeIndex;
              return (
                <button
                  key={stop.id}
                  type="button"
                  onClick={() => jumpTo(idx)}
                  aria-label={`Jump to ${stop.title}`}
                  aria-current={isActive ? "step" : undefined}
                  title={stop.title}
                  className={cn(
                    "inline-flex h-7 items-center justify-center rounded-full border font-mono text-[10px] font-bold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    isActive
                      ? "border-primary bg-primary px-2.5 text-primary-foreground shadow-hard-xs"
                      : isPassed
                        ? "w-7 border-primary/35 bg-primary/14 text-primary hover:bg-primary/25"
                        : "w-7 border-line/80 bg-muted/40 text-muted-foreground hover:border-primary/45 hover:text-foreground",
                  )}
                >
                  {isActive ? `${stop.code} · ${stop.shortLabel}` : stop.code}
                </button>
              );
            })}
          </div>

          {/* Compact mobile waypoint dots + Prev/Next controls */}
          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
            <div className="hidden items-center gap-1 sm:flex">
              {JOURNEY_STOPS.map((stop, idx) => (
                <button
                  key={stop.id}
                  type="button"
                  onClick={() => jumpTo(idx)}
                  aria-label={`Jump to ${stop.title}`}
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-200",
                    idx === activeIndex
                      ? "w-4 bg-primary"
                      : idx < activeIndex
                        ? "w-1.5 bg-primary/45"
                        : "w-1.5 bg-line",
                  )}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => jumpTo(activeIndex - 1)}
              disabled={isFirst}
              aria-label="Previous stop"
              className="flex size-8 items-center justify-center rounded-full border border-line bg-background text-foreground transition-colors hover:bg-muted disabled:opacity-35"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => jumpTo(activeIndex + 1)}
              disabled={isLast}
              aria-label="Next stop"
              className="flex size-8 items-center justify-center rounded-full border border-line bg-background text-foreground transition-colors hover:bg-muted disabled:opacity-35"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        {/* Smooth GPU-scaled progress hairline — zero SVG geometry calculation */}
        <div className="relative h-[3px] w-full bg-line/40">
          <motion.div
            aria-hidden
            className="h-full w-full origin-left bg-primary"
            style={reduce ? { scaleX: 1 } : { scaleX: smoothProgress }}
          />
        </div>
      </nav>
    </div>
  );
}
