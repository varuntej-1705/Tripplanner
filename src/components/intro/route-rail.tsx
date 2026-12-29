"use client";

import * as React from "react";
import { motion, useScroll, useSpring } from "motion/react";

interface RouteGeometry {
  width: number;
  height: number;
  d: string;
  pins: Array<{ x: number; y: number }>;
}

/**
 * Computes a smooth winding cubic-Bezier route path through the actual DOM
 * coordinates of every `[data-route-stop]` anchor inside `containerRef`.
 * On desktop it weaves subtly down the center spine; on mobile (< 1024px) it
 * hugs the left margin cleanly with gentle undulations.
 */
function buildRouteGeometry(container: HTMLElement): RouteGeometry | null {
  const cRect = container.getBoundingClientRect();
  const width = Math.max(1, Math.round(container.clientWidth));
  const height = Math.max(1, Math.round(container.scrollHeight));
  const nodes = Array.from(container.querySelectorAll<HTMLElement>("[data-route-stop]"));
  if (nodes.length < 2) return null;

  const isDesktop = width >= 1024;
  const pins = nodes.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left - cRect.left + r.width / 2),
      y: Math.round(r.top - cRect.top + r.height / 2),
    };
  });

  // Sort top-to-bottom so the drawn line always progresses naturally.
  pins.sort((a, b) => a.y - b.y);

  let d = `M ${pins[0]!.x} ${Math.max(0, pins[0]!.y - 24)} L ${pins[0]!.x} ${pins[0]!.y}`;
  for (let i = 1; i < pins.length; i += 1) {
    const prev = pins[i - 1]!;
    const curr = pins[i]!;
    const dy = curr.y - prev.y;
    const sway = isDesktop ? (i % 2 === 0 ? -44 : 44) : i % 2 === 0 ? 7 : -4;
    const c1x = prev.x + sway;
    const c1y = prev.y + dy * 0.38;
    const c2x = curr.x - sway * 0.6;
    const c2y = curr.y - dy * 0.34;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${curr.x} ${curr.y}`;
  }
  const last = pins[pins.length - 1]!;
  d += ` L ${last.x} ${Math.min(height, last.y + 36)}`;

  return { width, height, d, pins };
}

export function RouteRail({
  containerRef,
  reduce,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  reduce: boolean;
}) {
  const [geom, setGeom] = React.useState<RouteGeometry | null>(null);
  const pathRef = React.useRef<SVGPathElement | null>(null);
  const tipRef = React.useRef<SVGCircleElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start 55%", "end 75%"],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 26,
    restDelta: 0.001,
  });

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let raf = 0;
    const recalc = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setGeom(buildRouteGeometry(el));
      });
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    window.addEventListener("resize", recalc, { passive: true });
    if (document.fonts?.ready) {
      void document.fonts.ready.then(recalc);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", recalc);
    };
  }, [containerRef]);

  // Move a subtle glowing compass dot along the leading tip of the drawn line.
  React.useEffect(() => {
    if (reduce || !geom) return;
    const pathEl = pathRef.current;
    const tipEl = tipRef.current;
    if (!pathEl || !tipEl) return;

    const totalLen = pathEl.getTotalLength();
    const updateTip = (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      const p = pathEl.getPointAtLength(totalLen * clamped);
      tipEl.setAttribute("cx", p.x.toFixed(1));
      tipEl.setAttribute("cy", p.y.toFixed(1));
    };

    updateTip(smoothProgress.get());
    return smoothProgress.on("change", updateTip);
  }, [geom, reduce, smoothProgress]);

  if (!geom) return null;

  return (
    <svg
      aria-hidden
      width={geom.width}
      height={geom.height}
      viewBox={`0 0 ${geom.width} ${geom.height}`}
      className="pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible"
    >
      {/* Subtle dashed base trail showing the full journey ahead */}
      <path
        d={geom.d}
        fill="none"
        stroke="var(--line)"
        strokeWidth="2.2"
        strokeDasharray="6 9"
        strokeLinecap="round"
        opacity="0.85"
      />

      {/* Scroll-drawn primary ink route line */}
      <motion.path
        ref={pathRef}
        d={geom.d}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3.2"
        strokeLinecap="round"
        style={reduce ? { pathLength: 1 } : { pathLength: smoothProgress }}
      />

      {/* Stop dots seated right beneath each pin marker */}
      {geom.pins.map((pt, i) => (
        <circle
          key={`${pt.x}-${pt.y}-${i}`}
          cx={pt.x}
          cy={pt.y}
          r="5"
          fill="var(--background)"
          stroke="var(--primary)"
          strokeWidth="2.2"
        />
      ))}

      {/* Traveller dot gliding along the tip of the ink trail */}
      {!reduce ? (
        <circle
          ref={tipRef}
          cx={geom.pins[0]!.x}
          cy={geom.pins[0]!.y}
          r="6.5"
          fill="var(--primary)"
          stroke="var(--background)"
          strokeWidth="2.5"
        />
      ) : null}
    </svg>
  );
}
