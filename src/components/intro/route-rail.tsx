"use client";

import * as React from "react";
import { useScroll, useSpring } from "motion/react";

interface RouteGeometry {
  width: number;
  height: number;
  d: string;
  pins: Array<{ x: number; y: number }>;
}

/**
 * Computes a smooth winding cubic-Bezier route path through ONLY the visible
 * `[data-route-stop]` pin anchors inside `containerRef`.
 * Filtering out `display: none` responsive duplicates (`width === 0 || height === 0`)
 * is essential — otherwise hidden pins report `(0, 0)` viewport rects which turn
 * into negative scroll-offset jumps at the top of the screen.
 */
function buildRouteGeometry(container: HTMLElement): RouteGeometry | null {
  const cRect = container.getBoundingClientRect();
  const width = Math.max(1, Math.round(container.clientWidth));
  const height = Math.max(1, Math.round(container.scrollHeight));
  const nodes = Array.from(container.querySelectorAll<HTMLElement>("[data-route-stop]"));

  const isDesktop = width >= 1024;
  const pins: Array<{ x: number; y: number }> = [];

  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const x = Math.round(r.left - cRect.left + r.width / 2);
    const y = Math.round(r.top - cRect.top + r.height / 2);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    pins.push({ x, y });
  }

  if (pins.length < 2) return null;

  // Sort strictly top-to-bottom so the drawn line always progresses smoothly downwards.
  pins.sort((a, b) => a.y - b.y);

  let d = `M ${pins[0]!.x} ${Math.max(0, pins[0]!.y - 20)} L ${pins[0]!.x} ${pins[0]!.y}`;
  for (let i = 1; i < pins.length; i += 1) {
    const prev = pins[i - 1]!;
    const curr = pins[i]!;
    const dy = Math.max(0, curr.y - prev.y);
    const sway = isDesktop ? (i % 2 === 0 ? -42 : 42) : i % 2 === 0 ? 6 : -4;
    const c1x = prev.x + sway;
    const c1y = prev.y + dy * 0.36;
    const c2x = curr.x - sway * 0.6;
    const c2y = curr.y - dy * 0.34;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${curr.x} ${curr.y}`;
  }
  const last = pins[pins.length - 1]!;
  d += ` L ${last.x} ${Math.min(height, last.y + 32)}`;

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
    offset: ["start 65%", "end 60%"],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 28,
    restDelta: 0.0005,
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

  // Keep green drawn line (`strokeDashoffset`) and travelling dot (`cx`/`cy`)
  // mathematically locked together from the exact same pixel length.
  React.useEffect(() => {
    if (!geom) return;
    const pathEl = pathRef.current;
    if (!pathEl) return;

    const totalLen = pathEl.getTotalLength();
    if (!Number.isFinite(totalLen) || totalLen <= 0) return;

    pathEl.style.strokeDasharray = `${totalLen}`;

    const applyProgress = (raw: number) => {
      const clamped = reduce ? 1 : Math.max(0, Math.min(1, raw));
      pathEl.style.strokeDashoffset = `${totalLen * (1 - clamped)}`;
      const tipEl = tipRef.current;
      if (tipEl && !reduce) {
        const p = pathEl.getPointAtLength(totalLen * clamped);
        tipEl.setAttribute("cx", p.x.toFixed(1));
        tipEl.setAttribute("cy", p.y.toFixed(1));
      }
    };

    applyProgress(reduce ? 1 : smoothProgress.get());
    if (reduce) return;
    return smoothProgress.on("change", applyProgress);
  }, [geom, reduce, smoothProgress]);

  if (!geom) return null;

  return (
    <svg
      aria-hidden
      width={geom.width}
      height={geom.height}
      viewBox={`0 0 ${geom.width} ${geom.height}`}
      style={{ width: geom.width, height: geom.height }}
      className="pointer-events-none absolute left-0 top-0 z-0"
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

      {/* Scroll-drawn primary ink route line locked via pixel strokeDashoffset */}
      <path
        ref={pathRef}
        d={geom.d}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeDasharray={reduce ? undefined : "0 999999"}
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

      {/* Traveller dot gliding along the exact leading tip of the ink trail */}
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
