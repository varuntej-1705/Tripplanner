import { hashString } from "@/lib/utils";

/**
 * Generated SAMPLE photos for the seeded demo recap. They are obviously
 * illustrated placeholders (risograph-style posters), not photographs.
 */
export function samplePhotoDataUrl(key: string): string {
  const presets = [
    { bg: "#ff5a2e", ink: "#16130f", spot: "#c9e93f", label: "Alfama", sub: "tram 28 · day 01" },
    { bg: "#fbf7ee", ink: "#16130f", spot: "#ffc93c", label: "Belém", sub: "pastéis · day 02" },
    { bg: "#2547f4", ink: "#f5eedc", spot: "#8fd3ff", label: "LX Factory", sub: "grey sky · day 03" },
    { bg: "#c9e93f", ink: "#16130f", spot: "#ff5a2e", label: "Sintra", sub: "pena palace · day 04" },
  ];
  const h = hashString(key);
  const suffix = /(\d+)$/.exec(key);
  const p = presets[suffix ? (Number(suffix[1]) - 1 + presets.length) % presets.length : h % presets.length];
  const sunX = 560 + (h % 60);
  const tilt = (h % 9) - 4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img" aria-label="Sample illustration: ${p.label}">
  <defs>
    <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="2.2" fill="${p.ink}" opacity="0.28"/>
    </pattern>
  </defs>
  <rect width="800" height="600" fill="${p.bg}"/>
  <rect width="800" height="600" fill="url(#dots)"/>
  <circle cx="${sunX}" cy="170" r="112" fill="${p.spot}" stroke="${p.ink}" stroke-width="8"/>
  <path d="M0 430 L170 300 L300 390 L470 250 L640 400 L800 320 L800 600 L0 600 Z" fill="${p.ink}" opacity="0.9"/>
  <path d="M0 480 L210 380 L380 470 L560 360 L800 470 L800 600 L0 600 Z" fill="${p.spot}" stroke="${p.ink}" stroke-width="8"/>
  <rect x="70" y="420" width="120" height="110" fill="${p.bg}" stroke="${p.ink}" stroke-width="8" transform="rotate(${tilt} 130 475)"/>
  <rect x="106" y="446" width="48" height="34" fill="${p.spot}" stroke="${p.ink}" stroke-width="6" transform="rotate(${tilt} 130 475)"/>
  <text x="48" y="86" font-family="Impact, 'Arial Narrow', sans-serif" font-size="64" letter-spacing="3" fill="${p.ink}" transform="rotate(${tilt} 48 86)">${p.label.toUpperCase()}</text>
  <text x="52" y="122" font-family="'Courier New', monospace" font-size="20" font-weight="700" letter-spacing="3" fill="${p.ink}">${p.sub.toUpperCase()}</text>
  <g transform="rotate(-6 660 540)">
    <rect x="560" y="508" width="200" height="52" rx="10" fill="none" stroke="${p.ink}" stroke-width="5"/>
    <text x="660" y="542" text-anchor="middle" font-family="'Courier New', monospace" font-size="20" font-weight="700" letter-spacing="3" fill="${p.ink}">SAMPLE PHOTO</text>
  </g>
  <rect x="14" y="14" width="772" height="572" fill="none" stroke="${p.ink}" stroke-width="6"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
