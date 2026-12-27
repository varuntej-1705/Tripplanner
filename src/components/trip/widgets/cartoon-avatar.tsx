"use client";

import * as React from "react";
import type { CartoonLook } from "@/lib/data/types";
import { paletteFor } from "@/lib/domain/widgets";
import { cn } from "@/lib/utils";

const INK = "#1f1b16";
const SKIN = "#f2c6a0";
const SKIN_SHADE = "#e2ab80";
const HAIR = "#2a1c14";

function HairCap() {
  return (
    <path
      d="M14.2 20.8 C14.2 13.4 18.6 11.2 24 11.2 C29.4 11.2 33.8 13.4 33.8 20.8 C31.4 16.8 27.6 15.6 24 15.6 C20.4 15.6 16.6 16.8 14.2 20.8 Z"
      fill={HAIR}
      stroke={INK}
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  );
}

function LookAccessory({ look, bg, soft }: { look: CartoonLook; bg: string; soft: string }) {
  switch (look) {
    case "explorer":
      return (
        <g>
          <HairCap />
          {/* Safari hat dome + brim */}
          <path
            d="M15.2 14.2 C16 8.4 19.8 6.2 24 6.2 C28.2 6.2 32 8.4 32.8 14.2 C29.9 13 27 12.5 24 12.5 C21 12.5 18.1 13 15.2 14.2 Z"
            fill="#d3a566"
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M15.2 13.8 C18.2 14.8 21.1 15.2 24 15.2 C26.9 15.2 29.8 14.8 32.8 13.8"
            fill="none"
            stroke="#15803d"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M9.4 15.4 C11.4 12.8 17.3 11.6 24 11.6 C30.7 11.6 36.6 12.8 38.6 15.4 C36.2 17.6 30.3 18.2 24 18.2 C17.7 18.2 11.8 17.6 9.4 15.4 Z"
            fill="#b98b4e"
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Round glasses */}
          <circle cx="20.4" cy="22.2" r="2.9" fill="#ffffff" fillOpacity="0.32" stroke={INK} strokeWidth="1.5" />
          <circle cx="27.6" cy="22.2" r="2.9" fill="#ffffff" fillOpacity="0.32" stroke={INK} strokeWidth="1.5" />
          <path d="M23.3 22.2 H24.7" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
        </g>
      );
    case "foodie":
      return (
        <g>
          <HairCap />
          <circle cx="24" cy="8.2" r="3.9" fill={HAIR} stroke={INK} strokeWidth="1.6" />
          {/* Headband with knot */}
          <path
            d="M14.5 16.8 C17.4 15 20.6 14.2 24 14.2 C27.4 14.2 30.6 15 33.5 16.8"
            fill="none"
            stroke="#ef6f4b"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path d="M33.4 16.8 l2.6 2.4 M33.6 16.8 l3.1 -0.4" stroke="#ef6f4b" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );
    case "shutter":
      return (
        <g>
          {/* Beanie */}
          <path
            d="M14.4 19 C14.4 11.6 18.6 8.2 24 8.2 C29.4 8.2 33.6 11.6 33.6 19 Z"
            fill={bg}
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <rect x="14" y="15.6" width="20" height="4.4" rx="2.2" fill={soft} stroke={INK} strokeWidth="1.6" />
          <circle cx="24" cy="5.8" r="2.4" fill={soft} stroke={INK} strokeWidth="1.5" />
          {/* Camera on a strap */}
          <path d="M20.4 33.6 L19.6 36.8 M27.6 33.6 L28.4 36.8" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <rect x="17.6" y="36.4" width="12.8" height="8" rx="2.2" fill="#34343f" stroke={INK} strokeWidth="1.6" />
          <circle cx="24" cy="40.4" r="2.4" fill={soft} stroke={INK} strokeWidth="1.3" />
          <circle cx="20.6" cy="38.2" r="0.8" fill="#fdd775" />
        </g>
      );
    case "chill":
      return (
        <g>
          {/* Bucket hat */}
          <path
            d="M14 15 C15.8 10.4 19.4 8.4 24 8.4 C28.6 8.4 32.2 10.4 34 15 Z"
            fill={bg}
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M10.4 15.2 C15 17.1 19.4 17.6 24 17.6 C28.6 17.6 33 17.1 37.6 15.2 C35.8 18.6 30.8 20.2 24 20.2 C17.2 20.2 12.2 18.6 10.4 15.2 Z"
            fill={bg}
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M14.4 14.4 C17.5 15.5 20.7 15.9 24 15.9 C27.3 15.9 30.5 15.5 33.6 14.4"
            fill="none"
            stroke={soft}
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Shades */}
          <rect x="16.4" y="21.2" width="6.4" height="4.6" rx="2" fill={INK} />
          <rect x="25.2" y="21.2" width="6.4" height="4.6" rx="2" fill={INK} />
          <path d="M22.8 22.6 H25.2" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M18 22.6 L19.4 22.6 M26.8 22.6 L28.2 22.6" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.65" />
        </g>
      );
    case "trekker":
      return (
        <g>
          <HairCap />
          {/* Ponytail */}
          <path
            d="M33 17.2 C37.6 18.2 38.8 23.4 36.6 27.6 C35.6 24.4 34 22.6 32 21.6 Z"
            fill={HAIR}
            stroke={INK}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="33.4" cy="18.4" r="1.7" fill="#fdd775" stroke={INK} strokeWidth="1.2" />
          {/* Bandana */}
          <path
            d="M14.2 16.6 C17.5 14.8 20.7 14 24 14 C27.3 14 30.5 14.8 33.8 16.6 L34.4 17 C31.1 16 27.6 15.6 24 15.6 C20.4 15.6 16.9 16 13.6 17 Z"
            fill="#fdd775"
            stroke={INK}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Backpack straps */}
          <path
            d="M17.2 34.2 C15.8 36.6 15.4 39.6 15.8 43 M30.8 34.2 C32.2 36.6 32.6 39.6 32.2 43"
            fill="none"
            stroke={INK}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </g>
      );
    case "dreamer":
    default:
      return (
        <g>
          {/* Curly cloud hair */}
          <circle cx="15" cy="18.2" r="4.2" fill={HAIR} stroke={INK} strokeWidth="1.5" />
          <circle cx="18" cy="12.8" r="4.4" fill={HAIR} stroke={INK} strokeWidth="1.5" />
          <circle cx="24" cy="10.2" r="4.8" fill={HAIR} stroke={INK} strokeWidth="1.5" />
          <circle cx="30" cy="12.8" r="4.4" fill={HAIR} stroke={INK} strokeWidth="1.5" />
          <circle cx="33" cy="18.2" r="4.2" fill={HAIR} stroke={INK} strokeWidth="1.5" />
          <circle cx="18.6" cy="15.9" r="2.6" fill={HAIR} />
          <circle cx="29.4" cy="15.9" r="2.6" fill={HAIR} />
          {/* Star clip */}
          <path
            d="M32.2 10.4 l1.1 2.3 2.5 .3 -1.9 1.8 .5 2.5 -2.2 -1.2 -2.2 1.2 .5 -2.5 -1.9 -1.8 2.5 -.3 z"
            fill="#fdd775"
            stroke={INK}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </g>
      );
  }
}

/**
 * Original SVG cartoon traveller used across the fun widgets.
 * Works standalone (circular badge) or nested inside another SVG (`plain` + x/y).
 */
export function CartoonTraveller({
  look,
  color,
  size = 40,
  x,
  y,
  plain = false,
  className,
  title,
}: {
  look: CartoonLook;
  color: string;
  size?: number;
  x?: number;
  y?: number;
  plain?: boolean;
  className?: string;
  title?: string;
}) {
  const palette = paletteFor(color);
  const shaded = look === "chill";
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      x={x}
      y={y}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      className={cn("shrink-0 overflow-visible", className)}
    >
      {!plain ? (
        <>
          <circle cx="24" cy="24" r="23" fill={palette.soft} />
          <circle cx="24" cy="24" r="22" fill="none" stroke={palette.bg} strokeOpacity="0.35" strokeWidth="2" />
        </>
      ) : null}

      {/* Shoulders & collar */}
      <path
        d="M9.5 45 C9.5 36.5 15.8 33 24 33 C32.2 33 38.5 36.5 38.5 45 Z"
        fill={palette.bg}
        stroke={INK}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M20 33.4 L24 37 L28 33.4"
        fill="none"
        stroke={palette.soft}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Neck, ears, face */}
      <rect x="21" y="28.2" width="6" height="6" rx="2.2" fill={SKIN_SHADE} stroke={INK} strokeWidth="1.6" />
      <circle cx="14.3" cy="22.6" r="2.4" fill={SKIN} stroke={INK} strokeWidth="1.6" />
      <circle cx="33.7" cy="22.6" r="2.4" fill={SKIN} stroke={INK} strokeWidth="1.6" />
      <ellipse cx="24" cy="21.5" rx="9.6" ry="10.2" fill={SKIN} stroke={INK} strokeWidth="1.8" />

      {/* Cheeks */}
      <circle cx="17.6" cy="24.8" r="1.5" fill="#ef8f86" opacity="0.6" />
      <circle cx="30.4" cy="24.8" r="1.5" fill="#ef8f86" opacity="0.6" />

      {/* Eyes (hidden behind shades for the chiller) */}
      {!shaded ? (
        <>
          <circle cx="20.4" cy="21.9" r="1.35" fill={INK} />
          <circle cx="27.6" cy="21.9" r="1.35" fill={INK} />
          <circle cx="19.95" cy="21.45" r="0.45" fill="#ffffff" />
          <circle cx="27.15" cy="21.45" r="0.45" fill="#ffffff" />
        </>
      ) : null}

      {/* Smile */}
      <path
        d="M21.2 25.8 C22.5 27.5 25.5 27.5 26.8 25.8"
        fill="none"
        stroke={INK}
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      <LookAccessory look={look} bg={palette.bg} soft={palette.soft} />
    </svg>
  );
}

export interface AutoRider {
  userId: string;
  look: CartoonLook;
  color: string;
}

function Wheel({ cx }: { cx: number }) {
  return (
    <g>
      <circle cx={cx} cy="72" r="11" fill="#1f1b16" />
      <circle cx={cx} cy="72" r="5.2" fill="#f8f8f5" />
      <circle cx={cx} cy="72" r="2" fill="#15803d" />
      <path d={`M${cx} 67.5 V72 M${cx} 72 H${cx + 4}`} stroke="#1f1b16" strokeWidth="1.4" strokeLinecap="round" />
    </g>
  );
}

/**
 * Cheerful original auto-rickshaw carrying up to three riders.
 * Any extra travellers appear as a small "+N" bubble.
 */
export function MiniAutoRickshaw({
  riders,
  extra = 0,
  className,
}: {
  riders: AutoRider[];
  extra?: number;
  className?: string;
}) {
  const shown = riders.slice(0, 3);
  const startX = 42 + (3 - Math.max(1, shown.length)) * 13;
  return (
    <svg
      viewBox="0 0 180 92"
      className={cn("h-auto w-full overflow-visible", className)}
      aria-hidden
      focusable="false"
    >
      {/* Ground shadow */}
      <ellipse cx="90" cy="84" rx="74" ry="6" fill="#17171d" opacity="0.14" />

      {/* Pennant flag */}
      <path d="M23 47 V19" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M23 19 L38 23.5 L23 28.5 Z" fill="#f7a6c0" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />

      {/* Canopy */}
      <path
        d="M25 47 V34 C25 20 35 12 53 12 H102 C118 12 129 19 133 32 L136 47 Z"
        fill="#fdd775"
        stroke={INK}
        strokeWidth="2.7"
        strokeLinejoin="round"
      />
      <path
        d="M31 30 C42 24 55 22 70 22 H104 C114 22 122 26 127 33"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Cabin opening */}
      <path
        d="M39 46 V35 C39 26.5 45 21.5 55 21.5 H99 C108 21.5 115 26 118.5 34.5 L121 46 Z"
        fill="#f6f1e4"
        stroke={INK}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />

      {/* Riders (heads visible above the body panel) */}
      {shown.map((rider, i) => (
        <CartoonTraveller
          key={rider.userId}
          look={rider.look}
          color={rider.color}
          size={34}
          x={startX + i * 26}
          y={19}
          plain
        />
      ))}

      {/* Extra riders bubble */}
      {extra > 0 ? (
        <g>
          <circle cx="131" cy="14" r="10.5" fill="#ffffff" stroke={INK} strokeWidth="2" />
          <text
            x="131"
            y="18"
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fill={INK}
          >
            +{extra}
          </text>
        </g>
      ) : null}

      {/* Lower body */}
      <path
        d="M18 62 C18 51 25 45.5 39 45.5 H126 C141 45.5 154 50.5 160 60 C162.5 64.5 161 70.5 155 72.5 H28 C22 72.5 18 68.5 18 62 Z"
        fill="#15803d"
        stroke={INK}
        strokeWidth="2.7"
        strokeLinejoin="round"
      />
      {/* Accent stripe */}
      <path d="M29 55.5 H128" stroke="#dcfce7" strokeWidth="3.6" strokeLinecap="round" opacity="0.85" />

      {/* Front windshield divider + headlight */}
      <path d="M123 46 C135 46.5 146 50.5 154 57.5" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="152.5" cy="63" r="4.4" fill="#fff7cc" stroke={INK} strokeWidth="2" />

      {/* Wheels */}
      <Wheel cx={55} />
      <Wheel cx={141} />
    </svg>
  );
}
