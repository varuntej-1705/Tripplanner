"use client";

import * as React from "react";

/**
 * Original editorial risograph-style SVG travel illustrations tailored to
 * Quorum's palette. Crisp at every DPI, zero network cost, adapts cleanly
 * across both light and dark modes.
 */

export function HeroIndiaPostcardArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 420"
      fill="none"
      role="img"
      aria-label="Illustration of an Indian road journey from misty hills past a pink sandstone arch to coastal palms"
      className={className}
    >
      <defs>
        <linearGradient id="qi-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f9f3e3" />
          <stop offset="58%" stopColor="#fde9c9" />
          <stop offset="100%" stopColor="#f7d1d9" />
        </linearGradient>
        <linearGradient id="qi-sea" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#0f766e" />
          <stop offset="100%" stopColor="#15803d" />
        </linearGradient>
        <linearGradient id="qi-hills-back" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#a79be4" />
          <stop offset="100%" stopColor="#8bcf8b" />
        </linearGradient>
        <pattern id="qi-grain" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="0.8" fill="#17171d" fillOpacity="0.06" />
          <circle cx="8" cy="7" r="0.65" fill="#17171d" fillOpacity="0.045" />
        </pattern>
      </defs>

      {/* Sky wash */}
      <rect width="640" height="420" fill="url(#qi-sky)" />
      <rect width="640" height="420" fill="url(#qi-grain)" />

      {/* Sun + warm halo */}
      <circle cx="486" cy="112" r="68" fill="#fdd775" fillOpacity="0.34" />
      <circle cx="486" cy="112" r="46" fill="#fdd775" />
      <circle cx="486" cy="112" r="35" fill="#fde68a" fillOpacity="0.7" />

      {/* Soft distant clouds */}
      <path d="M90 88h92a14 14 0 0 0 0-28h-12a22 22 0 0 0-42-6 16 16 0 0 0-26 12H90a11 11 0 0 0 0 22Z" fill="#ffffff" fillOpacity="0.72" />
      <path d="M352 68h58a10 10 0 0 0 0-20h-10a15 15 0 0 0-29-3 11 11 0 0 0-19 8v15Z" fill="#ffffff" fillOpacity="0.58" />

      {/* Tiny gliding birds */}
      <path d="M294 114q6-6 12 0 6-6 12 0" stroke="#17171d" strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M326 130q5-5 10 0 5-5 10 0" stroke="#17171d" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" />

      {/* Distant misty tea hills */}
      <path d="M-10 250C80 175 185 170 280 224C365 272 440 165 555 185C605 194 630 210 650 225V330H-10V250Z" fill="url(#qi-hills-back)" fillOpacity="0.65" />

      {/* Midground green terraced ridge */}
      <path d="M-10 285C95 225 205 248 310 278C410 306 500 222 650 258V420H-10V285Z" fill="#15803d" />
      <path d="M22 288C110 248 188 262 260 282" stroke="#8bcf8b" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M62 308C145 276 218 286 286 306" stroke="#8bcf8b" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />

      {/* Jaipur sandstone hawa-mahal inspired arch pavilion */}
      <g transform="translate(88, 126)">
        {/* Main facade */}
        <path d="M18 154V64l18-16h118l18 16v90H18Z" fill="#f3a1b9" stroke="#17171d" strokeWidth="2" />
        {/* Roofline chhatris */}
        <path d="M40 48c0-18 16-24 22-24s22 6 22 24H40Z" fill="#e67e9d" stroke="#17171d" strokeWidth="1.8" />
        <path d="M106 48c0-18 16-24 22-24s22 6 22 24h-44Z" fill="#e67e9d" stroke="#17171d" strokeWidth="1.8" />
        <path d="M71 42c0-22 18-30 24-30s24 8 24 30H71Z" fill="#f7a6c0" stroke="#17171d" strokeWidth="2" />
        <circle cx="95" cy="8" r="3" fill="#fdd775" stroke="#17171d" strokeWidth="1.2" />
        {/* Cream horizontal frieze */}
        <rect x="18" y="64" width="154" height="7" fill="#fdf6e7" stroke="#17171d" strokeWidth="1.4" />
        <rect x="18" y="104" width="154" height="6" fill="#fdf6e7" stroke="#17171d" strokeWidth="1.4" />
        {/* Jharokha arched windows */}
        <path d="M36 96V82a9 9 0 0 1 18 0v14H36Z" fill="#17171d" fillOpacity="0.82" />
        <path d="M68 96V82a9 9 0 0 1 18 0v14H68Z" fill="#17171d" fillOpacity="0.82" />
        <path d="M100 96V82a9 9 0 0 1 18 0v14h-18Z" fill="#17171d" fillOpacity="0.82" />
        <path d="M132 96V82a9 9 0 0 1 18 0v14h-18Z" fill="#17171d" fillOpacity="0.82" />
        {/* Central scalloped gateway */}
        <path d="M66 154v-28c0-14 14-20 29-20s29 6 29 20v28H66Z" fill="#fef08a" stroke="#17171d" strokeWidth="2" />
        <path d="M77 154v-22c0-9 8-13 18-13s18 4 18 13v22H77Z" fill="#17171d" fillOpacity="0.88" />
        {/* Side arches */}
        <path d="M34 154v-22c0-7 6-11 11-11s11 4 11 11v22H34Z" fill="#fde68a" stroke="#17171d" strokeWidth="1.5" />
        <path d="M134 154v-22c0-7 6-11 11-11s11 4 11 11v22h-22Z" fill="#fde68a" stroke="#17171d" strokeWidth="1.5" />
      </g>

      {/* Coastal sea sweep */}
      <path d="M350 326C435 288 535 282 650 302V420H320L350 326Z" fill="url(#qi-sea)" />
      <path d="M398 320c32-8 70-8 104 0" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
      <path d="M446 346c44-10 92-10 138 2" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />

      {/* Warm sandy foreground & winding cream road */}
      <path d="M-10 315C130 282 248 296 368 340C470 378 552 380 650 368V420H-10V315Z" fill="#8bcf8b" />
      <path
        d="M-10 398C90 388 158 325 268 320C360 316 402 365 505 385C560 396 608 394 650 388V420H-10V398Z"
        fill="#f8f2e4"
        stroke="#17171d"
        strokeWidth="2"
      />
      <path
        d="M14 405C108 392 174 338 268 334C352 330 398 378 502 396C558 405 604 404 636 400"
        stroke="#15803d"
        strokeOpacity="0.55"
        strokeWidth="2.5"
        strokeDasharray="10 10"
        strokeLinecap="round"
      />

      {/* Tiny vintage camper van cruising the road */}
      <g transform="translate(262, 294) rotate(-2)">
        <rect x="0" y="10" width="60" height="28" rx="8" fill="#17171d" />
        <path d="M3 20h54v12a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6V20Z" fill="#fef08a" stroke="#17171d" strokeWidth="1.6" />
        <rect x="10" y="14" width="12" height="10" rx="2" fill="#e0f2fe" />
        <rect x="25" y="14" width="14" height="10" rx="2" fill="#e0f2fe" />
        <rect x="42" y="14" width="12" height="10" rx="2" fill="#e0f2fe" />
        {/* Roof luggage rack */}
        <path d="M12 10V5h24v5" stroke="#17171d" strokeWidth="1.8" />
        <rect x="15" y="1" width="10" height="6" rx="1.5" fill="#f7a6c0" stroke="#17171d" strokeWidth="1.2" />
        <rect x="27" y="2" width="8" height="5" rx="1.2" fill="#9280e3" stroke="#17171d" strokeWidth="1.2" />
        {/* Wheels */}
        <circle cx="15" cy="39" r="6.5" fill="#17171d" />
        <circle cx="15" cy="39" r="2.6" fill="#f8f2e4" />
        <circle cx="46" cy="39" r="6.5" fill="#17171d" />
        <circle cx="46" cy="39" r="2.6" fill="#f8f2e4" />
      </g>

      {/* Coastal coconut palm silhouettes on the right */}
      <g transform="translate(510, 174)">
        <path d="M36 164C32 118 42 72 58 26" stroke="#17171d" strokeWidth="7" strokeLinecap="round" />
        <path d="M58 26C34 10 8 18 -6 38" stroke="#15803d" strokeWidth="8" strokeLinecap="round" />
        <path d="M58 26C38 2 14-8 -10 2" stroke="#14532d" strokeWidth="7" strokeLinecap="round" />
        <path d="M58 26C78 6 106 12 122 30" stroke="#15803d" strokeWidth="8" strokeLinecap="round" />
        <path d="M58 26C86 24 108 42 116 64" stroke="#8bcf8b" strokeWidth="7" strokeLinecap="round" />
        <path d="M58 26C48 44 40 62 38 78" stroke="#14532d" strokeWidth="6" strokeLinecap="round" />
        <circle cx="54" cy="30" r="4" fill="#92400e" />
        <circle cx="62" cy="32" r="3.6" fill="#78350f" />
      </g>

      {/* Subtle risograph border inset */}
      <rect x="10" y="10" width="620" height="400" rx="14" stroke="#17171d" strokeOpacity="0.18" strokeWidth="1.5" />
    </svg>
  );
}

export function SplitRegroupArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 560 390"
      fill="none"
      role="img"
      aria-label="Illustration of two travel paths splitting past a temple and a seaside cafe before meeting at sunset lanterns"
      className={className}
    >
      <defs>
        <linearGradient id="qi-split-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f5f1e6" />
          <stop offset="100%" stopColor="#ede9fe" />
        </linearGradient>
      </defs>

      <rect width="560" height="390" rx="22" fill="url(#qi-split-bg)" />

      {/* Organic land contour shapes */}
      <ellipse cx="280" cy="195" rx="236" ry="145" fill="#8bcf8b" fillOpacity="0.24" />
      <ellipse cx="145" cy="112" rx="92" ry="56" fill="#f7a6c0" fillOpacity="0.25" />
      <ellipse cx="412" cy="272" rx="108" ry="62" fill="#fdd775" fillOpacity="0.26" />

      {/* Upper Branch: Temple path */}
      <path
        d="M90 198C136 198 158 102 276 102C382 102 404 198 468 198"
        stroke="#15803d"
        strokeWidth="3.5"
        strokeDasharray="7 8"
        strokeLinecap="round"
      />

      {/* Lower Branch: Coastal cafe path */}
      <path
        d="M90 198C136 198 158 292 276 292C382 292 404 198 468 198"
        stroke="#9280e3"
        strokeWidth="3.5"
        strokeDasharray="7 8"
        strokeLinecap="round"
      />

      {/* Temple gopuram vignette on upper path */}
      <g transform="translate(232, 34)">
        <rect x="0" y="72" width="88" height="28" rx="3" fill="#f7a6c0" stroke="#17171d" strokeWidth="2" />
        <rect x="10" y="50" width="68" height="22" rx="2" fill="#fdd775" stroke="#17171d" strokeWidth="2" />
        <rect x="20" y="30" width="48" height="20" rx="2" fill="#f3a1b9" stroke="#17171d" strokeWidth="2" />
        <path d="M28 30c0-14 10-20 16-20s16 6 16 20H28Z" fill="#9280e3" stroke="#17171d" strokeWidth="2" />
        <path d="M35 100V84a9 9 0 0 1 18 0v16H35Z" fill="#17171d" />
        <circle cx="34" cy="8" r="2.5" fill="#fdd775" />
        <circle cx="44" cy="6" r="2.5" fill="#fdd775" />
        <circle cx="54" cy="8" r="2.5" fill="#fdd775" />
      </g>

      {/* Cafe umbrella + chai cup vignette on lower path */}
      <g transform="translate(230, 250)">
        <path d="M44 26v46" stroke="#17171d" strokeWidth="3" strokeLinecap="round" />
        <path d="M6 34C10 10 30 0 44 0s34 10 38 34H6Z" fill="#15803d" stroke="#17171d" strokeWidth="2" />
        <path d="M26 34C28 14 38 2 44 0c6 2 16 14 18 34H26Z" fill="#fef08a" stroke="#17171d" strokeWidth="1.5" />
        {/* Table + tiny chai glass */}
        <rect x="18" y="64" width="52" height="7" rx="3" fill="#ffffff" stroke="#17171d" strokeWidth="1.8" />
        <rect x="38" y="50" width="12" height="14" rx="2" fill="#f7a6c0" stroke="#17171d" strokeWidth="1.6" />
        <path d="M50 53h4a3 3 0 0 1 0 6h-4" stroke="#17171d" strokeWidth="1.5" />
      </g>

      {/* Start courtyard pin */}
      <g transform="translate(90, 198)">
        <circle r="24" fill="#17171d" />
        <circle r="18" fill="#8bcf8b" />
        <circle cx="-5" cy="-2" r="4.5" fill="#17171d" />
        <circle cx="6" cy="-2" r="4.5" fill="#17171d" />
        <path d="M-9 8c1-4 4-6 9-6s8 2 9 6" fill="#17171d" />
      </g>

      {/* Regroup sunset lantern arch */}
      <g transform="translate(468, 198)">
        <circle r="30" fill="#fdd775" fillOpacity="0.45" />
        <circle r="22" fill="#15803d" stroke="#17171d" strokeWidth="2.4" />
        <path d="M-7 10V-4a7 7 0 0 1 14 0v14" fill="#fef08a" stroke="#17171d" strokeWidth="1.8" />
        <line x1="-11" y1="10" x2="11" y2="10" stroke="#fef08a" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="0" cy="-1" r="2.6" fill="#17171d" />
      </g>

      {/* Decorative travel dots */}
      <circle cx="176" cy="128" r="5" fill="#15803d" />
      <circle cx="378" cy="128" r="5" fill="#15803d" />
      <circle cx="176" cy="268" r="5" fill="#9280e3" />
      <circle cx="378" cy="268" r="5" fill="#9280e3" />

      <rect x="12" y="12" width="536" height="366" rx="16" stroke="#17171d" strokeOpacity="0.14" strokeWidth="1.4" />
    </svg>
  );
}

export function PrivacyCompassArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 520 380"
      fill="none"
      role="img"
      aria-label="Illustration of a folded paper map tied with a green ribbon, a compass, and a closed padlock shield"
      className={className}
    >
      <rect width="520" height="380" rx="22" fill="#f4efe3" />

      {/* Soft ambient shape */}
      <circle cx="268" cy="196" r="142" fill="#8bcf8b" fillOpacity="0.22" />
      <circle cx="348" cy="122" r="58" fill="#ede9fe" fillOpacity="0.8" />

      {/* Botanical palm leaf behind */}
      <g transform="translate(330, 56) rotate(18)">
        <path d="M52 178C34 114 48 44 82 4" stroke="#15803d" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M58 148c-28-10-48-2-64 12" stroke="#15803d" strokeWidth="6" strokeLinecap="round" strokeOpacity="0.65" />
        <path d="M56 120c-30-10-54 0-70 16" stroke="#15803d" strokeWidth="6" strokeLinecap="round" strokeOpacity="0.7" />
        <path d="M56 90c-28-12-52-4-68 12" stroke="#15803d" strokeWidth="5.5" strokeLinecap="round" strokeOpacity="0.6" />
        <path d="M62 142c24-12 48-8 66 8" stroke="#8bcf8b" strokeWidth="6" strokeLinecap="round" />
        <path d="M60 112c24-14 48-10 68 4" stroke="#8bcf8b" strokeWidth="6" strokeLinecap="round" />
        <path d="M62 82c20-16 42-14 58-2" stroke="#8bcf8b" strokeWidth="5.5" strokeLinecap="round" />
      </g>

      {/* Folded paper map */}
      <g transform="translate(76, 128) rotate(-8)">
        <path d="M0 16L68 0L138 18L204 2V156L138 172L68 154L0 170V16Z" fill="#ffffff" stroke="#17171d" strokeWidth="2.4" />
        <line x1="68" y1="0" x2="68" y2="154" stroke="#17171d" strokeOpacity="0.22" strokeWidth="1.5" />
        <line x1="138" y1="18" x2="138" y2="172" stroke="#17171d" strokeOpacity="0.22" strokeWidth="1.5" />
        {/* Faint map route */}
        <path d="M24 128C48 92 88 126 112 72C132 30 164 60 184 42" stroke="#9280e3" strokeWidth="3" strokeDasharray="6 6" strokeLinecap="round" />
        <circle cx="24" cy="128" r="5" fill="#15803d" />
        <circle cx="184" cy="42" r="5" fill="#f7a6c0" stroke="#17171d" strokeWidth="1.5" />
        {/* Forest green ribbon tying the map */}
        <rect x="-2" y="76" width="208" height="22" fill="#15803d" fillOpacity="0.92" stroke="#17171d" strokeWidth="1.8" />
        <path d="M104 87L82 64c12-4 22 4 22 23Zm0 0 22-23c-12-4-22 4-22 23Z" fill="#8bcf8b" stroke="#17171d" strokeWidth="1.6" />
      </g>

      {/* Vintage brass-and-charcoal pocket compass */}
      <g transform="translate(332, 232)">
        <circle r="58" fill="#17171d" />
        <circle r="50" fill="#fdd775" stroke="#17171d" strokeWidth="2" />
        <circle r="41" fill="#f9f6ee" stroke="#17171d" strokeWidth="1.8" />
        {/* Cardinal ticks */}
        <path d="M0-36v8M0 28v8M-36 0h8M28 0h8" stroke="#17171d" strokeWidth="2.2" strokeLinecap="round" />
        {/* Needle */}
        <path d="M0-28 8 0H-8L0-28Z" fill="#dc2626" stroke="#17171d" strokeWidth="1.4" />
        <path d="M0 28-8 0H8L0 28Z" fill="#17171d" />
        <circle r="4.5" fill="#fdd775" stroke="#17171d" strokeWidth="1.5" />
      </g>

      {/* Small closed shield padlock */}
      <g transform="translate(226, 266)">
        <path d="M0-30L30-18V8C30 30 14 44 0 50C-14 44-30 30-30 8V-18L0-30Z" fill="#15803d" stroke="#17171d" strokeWidth="2.4" />
        <path d="M-8 6V0a8 8 0 0 1 16 0v6" stroke="#f9f6ee" strokeWidth="3.2" strokeLinecap="round" />
        <rect x="-12" y="6" width="24" height="19" rx="4" fill="#fef08a" stroke="#17171d" strokeWidth="1.8" />
        <circle cx="0" cy="14" r="2.6" fill="#17171d" />
        <rect x="-1.2" y="15.5" width="2.4" height="5" rx="1" fill="#17171d" />
      </g>

      <rect x="12" y="12" width="496" height="356" rx="16" stroke="#17171d" strokeOpacity="0.14" strokeWidth="1.4" />
    </svg>
  );
}

export function PlanBWeatherArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 460 210"
      fill="none"
      role="img"
      aria-label="Illustration of a rain cloud shifting via a curved arrow to a warm sunlit indoor arch"
      className={className}
    >
      <rect width="460" height="210" rx="16" fill="#f5f1e6" />
      {/* Rainy side */}
      <g transform="translate(52, 48)">
        <path d="M22 62h78a18 18 0 0 0 2-36 28 28 0 0 0-53-8 20 20 0 0 0-27 18v26Z" fill="#94a3b8" stroke="#17171d" strokeWidth="2" />
        <path d="M36 78l-6 18M58 78l-6 18M80 78l-6 18M98 78l-6 18" stroke="#2563eb" strokeWidth="2.8" strokeLinecap="round" />
      </g>

      {/* Curved swap arrow */}
      <path d="M188 94C214 66 248 66 274 94" stroke="#15803d" strokeWidth="3.2" strokeDasharray="6 6" strokeLinecap="round" />
      <path d="M266 84l10 11-14 2" stroke="#15803d" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />

      {/* Sunlit indoor arch + warm chai cup */}
      <g transform="translate(300, 34)">
        <circle cx="90" cy="24" r="22" fill="#fdd775" />
        <path d="M8 136V56C8 24 44 10 64 10s56 14 56 46v80H8Z" fill="#f7a6c0" stroke="#17171d" strokeWidth="2" />
        <path d="M26 136V66c0-20 18-30 38-30s38 10 38 30v70H26Z" fill="#fef08a" stroke="#17171d" strokeWidth="1.8" />
        <rect x="48" y="92" width="32" height="30" rx="5" fill="#ffffff" stroke="#17171d" strokeWidth="1.8" />
        <path d="M80 100h8a6 6 0 0 1 0 12h-8" stroke="#17171d" strokeWidth="1.8" />
        <path d="M56 82q3-6 0-12M68 82q3-6 0-12" stroke="#15803d" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
