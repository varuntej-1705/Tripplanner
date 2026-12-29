/**
 * App versioning helpers and built-in release fallback.
 * Single source of truth: `package.json` ("version"), injected via
 * `NEXT_PUBLIC_APP_VERSION` in `next.config.ts` and served live from `/api/version`.
 */

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "1.5.0";

export interface AppRelease {
  version: string;
  /** ISO date string (YYYY-MM-DD). */
  date: string;
  title: string;
  changes: string[];
  isMajor: boolean;
  isRequired: boolean;
}

export interface VersionCheckResponse {
  version: string;
  releases: AppRelease[];
  latest: AppRelease;
  source: "supabase" | "builtin";
}

export const BUILTIN_RELEASES: AppRelease[] = [
  {
    version: "1.5.0",
    date: "2026-12-29",
    title: "Rail-track intro guide & South India refresh",
    changes: [
      "Rebuilt the pre-login intro page with a vertical twin-rail track, cross-tie sleepers, moving express coach, and clickable station stops.",
      "Signed-out visitors now always start on the intro guide; signed-in users open the Landing page and can revisit Settings → About Quorum anytime.",
      "Refreshed intro and landing showcase destinations with popular South Indian cities: Chennai, Mysuru, Munnar, Puducherry, and Madurai.",
    ],
    isMajor: true,
    isRequired: false,
  },
  {
    version: "1.4.0",
    date: "2026-12-29",
    title: "Verified place accuracy for every Indian city",
    changes: [
      "Added one shared server-side boundary and 50 km distance guard across Places, City Book, map pins, Scratch to Reveal, and suggestions.",
      "Matched photos and descriptions strictly by Wikidata/Wikipedia ID and coordinates, removing duplicates and non-tourist businesses.",
      "Flagged already-saved trip stops outside the selected city without deleting them automatically.",
    ],
    isMajor: false,
    isRequired: false,
  },
  {
    version: "1.3.0",
    date: "2026-12-28",
    title: "Clothbound City Book & refined notifications",
    changes: [
      "Rebuilt City Book with realistic page curl, hardcover spine, contents, search, trip wishlist, and direct Google Maps navigation.",
      "Added a windowed and fullscreen toggle on mobile, subtle page-turn sound controls, and reduced-motion support.",
      "Refreshed app notifications with cleaner centered light and dark styling.",
    ],
    isMajor: false,
    isRequired: false,
  },
  {
    version: "1.2.0",
    date: "2026-12-28",
    title: "Versioning, safe updates & Android install readiness",
    changes: [
      "Added semantic release tracking with a read-only release log and What's new page inside Settings.",
      "Added safe update prompts with unsaved-input protection and optional required-update handling.",
      "Prepared installable PWA assets, offline fallback page, assetlinks.json, and Bubblewrap TWA configuration.",
    ],
    isMajor: false,
    isRequired: false,
  },
  {
    version: "1.1.0",
    date: "2026-12-27",
    title: "Live trip chat, Plan B & group extras",
    changes: [
      "Launched private real-time chat with replies, reactions, photos, pinned messages on Today, admin controls, and offline retry queue.",
      "Added Plan B weather/delay replanning and Split & Regroup branches with separate cost estimates and meeting pins.",
      "Added ticket vault, offline Today guide, packing list, nearby essentials, 112 safety card, swipe-to-vote, passport stamps, and group games.",
    ],
    isMajor: false,
    isRequired: false,
  },
  {
    version: "1.0.0",
    date: "2026-12-26",
    title: "First full release for India group trips",
    changes: [
      "Private trip rooms with 8-character invite codes, WhatsApp links, QR codes, and QR scanning.",
      "Saved friends directory with consent-based friend requests, private phone sharing, and quick re-invite.",
      "India State/UT & city search, Geoapify places explorer, MapLibre maps, and shared itinerary voting.",
      "Expense splitting in ₹ (en-IN), UPI QR settle-up, cash tracking, road trip calculator, and private budgets.",
    ],
    isMajor: true,
    isRequired: false,
  },
];

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(version: string): [number, number, number] | null {
  const clean = version.trim().replace(/^v/i, "");
  const match = SEMVER_RE.exec(clean);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Returns >0 if `a > b`, 0 if equal, <0 if `a < b`. Invalid strings sort lowest. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!parseSemver(candidate) || !parseSemver(current)) return false;
  return compareSemver(candidate, current) > 0;
}

/** Merges remote Supabase `app_releases` rows with built-in fallback, newest first. */
export function mergeReleases(remote: AppRelease[], fallback: AppRelease[] = BUILTIN_RELEASES): AppRelease[] {
  const map = new Map<string, AppRelease>();
  for (const item of fallback) {
    map.set(item.version, item);
  }
  for (const item of remote) {
    if (parseSemver(item.version)) {
      map.set(item.version, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => compareSemver(b.version, a.version));
}

export function pickLatestRelease(releases: AppRelease[]): AppRelease {
  const sorted = [...releases].sort((a, b) => compareSemver(b.version, a.version));
  return sorted[0] ?? BUILTIN_RELEASES[0]!;
}

/**
 * Returns the newest major release up to `currentVersion` that hasn't been seen yet.
 * Returns null if `lastSeenMajor` is already up to date.
 */
export function majorReleaseToShow(
  releases: AppRelease[],
  currentVersion: string,
  lastSeenMajor: string | null,
): AppRelease | null {
  if (!lastSeenMajor) return null;
  const majors = releases
    .filter((r) => r.isMajor && compareSemver(r.version, currentVersion) <= 0)
    .sort((a, b) => compareSemver(b.version, a.version));
  const newest = majors[0];
  if (!newest) return null;
  return compareSemver(newest.version, lastSeenMajor) > 0 ? newest : null;
}

/**
 * Checks whether the current screen appears to have unsaved user input
 * so "Update now" never reloads away typed text without confirmation.
 */
export function hasUnsavedInput(): boolean {
  if (typeof document === "undefined") return false;

  if (document.querySelector('[data-unsaved="true"]')) {
    return true;
  }

  const active = document.activeElement;
  if (active) {
    const tag = active.tagName;
    if (tag === "TEXTAREA") {
      if ((active as HTMLTextAreaElement).value.trim().length > 0) return true;
    } else if (tag === "INPUT") {
      const input = active as HTMLInputElement;
      if (
        !["hidden", "button", "submit", "reset", "checkbox", "radio"].includes(input.type) &&
        input.value !== input.defaultValue
      ) {
        return true;
      }
    } else if ((active as HTMLElement).isContentEditable) {
      return true;
    }
  }

  const controls = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    "form input, form textarea, form select, [role='dialog'] input, [role='dialog'] textarea, [role='dialog'] select",
  );
  for (const el of controls) {
    if (el.dataset.ignoreUnsaved === "true" || el.disabled) continue;
    if (el instanceof HTMLTextAreaElement) {
      if (el.value !== el.defaultValue) return true;
    } else if (el instanceof HTMLInputElement) {
      if (["hidden", "button", "submit", "reset", "file"].includes(el.type)) continue;
      if (el.type === "checkbox" || el.type === "radio") {
        if (el.checked !== el.defaultChecked) return true;
      } else if (el.value !== el.defaultValue) {
        return true;
      }
    } else if (el instanceof HTMLSelectElement) {
      for (const opt of Array.from(el.options)) {
        if (opt.selected !== opt.defaultSelected) return true;
      }
    }
  }

  return false;
}
