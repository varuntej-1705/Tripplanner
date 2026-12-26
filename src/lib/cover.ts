import { diffDays, todayInTimezone } from "@/lib/domain/time";
import type { Trip } from "@/lib/data/types";

/** Visual identity for trip covers — calm travel spot colours plus slate. Keys remain stable for existing trips. */
export const COVER_OPTIONS: Array<{ key: string; label: string; bg: string; fg: string; ring: string }> = [
  { key: "persimmon", label: "Ocean teal", bg: "bg-primary", fg: "text-primary-foreground", ring: "bg-primary" },
  { key: "cobalt", label: "Horizon blue", bg: "bg-secondary", fg: "text-secondary-foreground", ring: "bg-secondary" },
  { key: "lime", label: "Sage", bg: "bg-lime", fg: "text-lime-foreground", ring: "bg-lime" },
  { key: "sky", label: "Sky", bg: "bg-sky", fg: "text-sky-foreground", ring: "bg-sky" },
  { key: "sun", label: "Sand", bg: "bg-sun", fg: "text-sun-foreground", ring: "bg-sun" },
  { key: "ink", label: "Slate", bg: "bg-foreground", fg: "text-background", ring: "bg-foreground" },
];

export function coverOf(key: string | null | undefined) {
  return COVER_OPTIONS.find((c) => c.key === key) ?? COVER_OPTIONS[0];
}

export interface TripPhase {
  key: "upcoming" | "active" | "ended" | "archived";
  label: string;
  short: string;
  today: string;
  dayNumber: number | null;
  totalDays: number;
}

export function tripPhase(trip: Pick<Trip, "startDate" | "endDate" | "timezone" | "status">, now: Date = new Date()): TripPhase {
  const today = todayInTimezone(trip.timezone, now);
  const totalDays = Math.max(1, diffDays(trip.startDate, trip.endDate) + 1);
  if (trip.status === "archived") {
    return { key: "archived", label: "Archived", short: "Archived", today, dayNumber: null, totalDays };
  }
  if (today < trip.startDate) {
    const days = diffDays(today, trip.startDate);
    const label = days === 1 ? "Starts tomorrow" : `Starts in ${days} days`;
    return { key: "upcoming", label, short: `${days}d to go`, today, dayNumber: null, totalDays };
  }
  if (today > trip.endDate) {
    return { key: "ended", label: "Trip complete · recap ready", short: "Complete", today, dayNumber: null, totalDays };
  }
  const dayNumber = diffDays(trip.startDate, today) + 1;
  return {
    key: "active",
    label: `Day ${dayNumber} of ${totalDays} · Happening now`,
    short: `Day ${dayNumber} of ${totalDays}`,
    today,
    dayNumber,
    totalDays,
  };
}
