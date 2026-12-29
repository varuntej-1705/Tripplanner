"use client";

import * as React from "react";
import { motion, useScroll, useSpring, useTransform } from "motion/react";

export interface JourneyStopMeta {
  id: string;
  code: string;
  label: string;
}

export const JOURNEY_STOPS: readonly JourneyStopMeta[] = [
  { id: "stop-00", code: "00", label: "Before Quorum" },
  { id: "stop-01", code: "01", label: "Trip rooms" },
  { id: "stop-02", code: "02", label: "India discovery" },
  { id: "stop-03", code: "03", label: "City Book" },
  { id: "stop-04", code: "04", label: "Shared schedule" },
  { id: "stop-05", code: "05", label: "Replanning" },
  { id: "stop-06", code: "06", label: "Split & Regroup" },
  { id: "stop-07", code: "07", label: "Money & UPI" },
  { id: "stop-08", code: "08", label: "Private chat" },
  { id: "stop-09", code: "09", label: "Play & keepsakes" },
  { id: "stop-how", code: "✓", label: "How it works" },
  { id: "stop-privacy", code: "§", label: "Privacy by default" },
] as const;

interface TrackBounds {
  top: number;
  bottom: number;
}

function measureVisibleAnchorCenter(
  container: HTMLElement,
  anchorName: "start" | "end",
): number | null {
  const cRect = container.getBoundingClientRect();
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(`[data-rail-anchor="${anchorName}"]`),
  );
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const centerY = r.top - cRect.top + r.height / 2;
    if (Number.isFinite(centerY)) return centerY;
  }
  return null;
}

function ExpressTrainMarker({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 52"
      aria-hidden
      className={className}
    >
      {/* Subtle dual headlamp beam shining ahead onto the unvisited sleepers */}
      <polygon
        points="8,41 2,52 14,52 11,41"
        fill="var(--primary)"
        opacity="0.16"
      />
      <polygon
        points="17,41 14,52 26,52 20,41"
        fill="var(--primary)"
        opacity="0.16"
      />

      {/* Sleek chassis */}
      <rect
        x="4"
        y="4"
        width="20"
        height="40"
        rx="10"
        fill="var(--card)"
        stroke="var(--primary)"
        strokeWidth="2"
      />

      {/* Rear tail glass */}
      <rect
        x="8"
        y="9"
        width="12"
        height="4.5"
        rx="2.2"
        fill="var(--muted-foreground)"
        opacity="0.45"
      />

      {/* Roof center emerald stripe */}
      <rect
        x="11.5"
        y="16"
        width="5"
        height="13"
        rx="2.5"
        fill="var(--primary)"
        opacity="0.9"
      />

      {/* Panoramic forward cockpit visor */}
      <path
        d="M7.5 31.5 C7.5 36.2 10.4 38.5 14 38.5 C17.6 38.5 20.5 36.2 20.5 31.5 L18.5 31.5 C18.5 34.4 16.6 35.8 14 35.8 C11.4 35.8 9.5 34.4 9.5 31.5 Z"
        fill="var(--foreground)"
        opacity="0.88"
      />

      {/* Twin live headlamps */}
      <circle cx="9.2" cy="41.4" r="1.5" fill="var(--primary)" />
      <circle cx="18.8" cy="41.4" r="1.5" fill="var(--primary)" />
    </svg>
  );
}

/**
 * Architectural vertical twin-rail track running strictly inside the dedicated
 * gutter column (`left-[18px]` on mobile, `left-1/2` on desktop).
 * - Pure CSS twin rails and cross-tie sleepers stay crisp at every viewport width.
 * - Background twin steel rails + cross-tie sleepers stay 100% crisp at all sizes.
 * - Active emerald rail uses an overflow-clipped height overlay so sleepers never stretch.
 * - Streamlined top-down express coach rides at the exact leading edge of scroll progress.
 */
export function ScenicRailTrack({
  containerRef,
  reduce,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  reduce: boolean;
}) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [bounds, setBounds] = React.useState<TrackBounds>({ top: 56, bottom: 72 });

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let raf = 0;
    const recalc = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const containerHeight = el.scrollHeight;
        if (containerHeight <= 0) return;
        const startCenter = measureVisibleAnchorCenter(el, "start");
        const endCenter = measureVisibleAnchorCenter(el, "end");
        const top = startCenter !== null ? Math.max(0, Math.round(startCenter)) : 56;
        const bottom =
          endCenter !== null
            ? Math.max(0, Math.round(containerHeight - endCenter))
            : 72;
        setBounds((prev) =>
          prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
        );
      });
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    window.addEventListener("resize", recalc, { passive: true });
    window.addEventListener("load", recalc, { once: true });
    if (document.fonts?.ready) {
      void document.fonts.ready.then(recalc);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", recalc);
      window.removeEventListener("load", recalc);
    };
  }, [containerRef]);

  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ["start 58%", "end 58%"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 150,
    damping: 26,
    restDelta: 0.001,
  });

  const fillPct = useTransform(smoothProgress, (v) => {
    if (reduce) return "100%";
    const clamped = Math.max(0, Math.min(1, v));
    return `${clamped * 100}%`;
  });

  return (
    <div
      ref={trackRef}
      aria-hidden
      style={{ top: bounds.top, bottom: bounds.bottom }}
      className="pointer-events-none absolute left-[18px] z-0 w-3.5 -translate-x-1/2 lg:left-1/2 lg:w-4"
    >
      {/* Subtle unvisited steel rail bed + horizontal sleeper ties */}
      <div className="rail-track-idle absolute inset-0" />

      {/* Active emerald-lit twin rails clipped cleanly by height (sleepers never distort) */}
      <motion.div
        style={{ height: reduce ? "100%" : fillPct }}
        className="absolute inset-x-0 top-0 overflow-hidden"
      >
        <div className="rail-track-active absolute inset-0 min-h-full" />
      </motion.div>

      {/* Top & bottom subtle rail terminus bars */}
      <span className="absolute -top-[2px] left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-primary/70 lg:w-5" />
      <span className="absolute -bottom-[2px] left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-line lg:w-5" />

      {/* Streamlined express coach gliding smoothly along the active rail tip */}
      {!reduce ? (
        <motion.div
          style={{ top: fillPct }}
          className="pointer-events-none absolute left-1/2 z-[5] -translate-x-1/2 -translate-y-[78%] drop-shadow-[0_4px_10px_rgba(0,0,0,0.22)]"
        >
          <ExpressTrainMarker className="h-10 w-[22px] lg:h-[46px] lg:w-[25px]" />
        </motion.div>
      ) : null}
    </div>
  );
}
