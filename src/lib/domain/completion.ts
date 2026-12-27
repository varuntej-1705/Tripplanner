import type { Day, ItemCompletion, ItineraryItem, TripCelebration } from "@/lib/data/types";

/**
 * Pure helpers for stop completion, day progress and celebration triggers.
 * Used by the Mini Travellers widget, the Today/Plan views and the
 * celebration watcher — all driven by real trip data only.
 */

export interface DayProgress {
  day: Day;
  /** 1-based position of the day in date order. */
  dayNumber: number;
  /** Number of confirmed stops planned for the day. */
  total: number;
  /** Number of those stops marked done. */
  done: number;
  allDone: boolean;
}

export interface TripProgress {
  days: DayProgress[];
  totalStops: number;
  doneStops: number;
  /** 0..1 — share of all confirmed stops that are done. */
  ratio: number;
  /** First day that still has an unfinished stop, or null when everything is done. */
  currentDay: DayProgress | null;
  allDone: boolean;
}

/** Day ids (in date order) plus confirmed stops and the set of completed item ids. */
export function computeTripProgress(
  days: Day[],
  items: ItineraryItem[],
  completions: ItemCompletion[] = [],
): TripProgress {
  const completed = new Set(completions.map((c) => c.itemId));
  const sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));

  const dayProgress: DayProgress[] = sortedDays.map((day, idx) => {
    const confirmed = items.filter((item) => item.dayId === day.id && item.status === "confirmed");
    const done = confirmed.filter((item) => completed.has(item.id)).length;
    return {
      day,
      dayNumber: idx + 1,
      total: confirmed.length,
      done,
      allDone: confirmed.length > 0 && done === confirmed.length,
    };
  });

  const totalStops = dayProgress.reduce((sum, d) => sum + d.total, 0);
  const doneStops = dayProgress.reduce((sum, d) => sum + d.done, 0);

  return {
    days: dayProgress,
    totalStops,
    doneStops,
    ratio: totalStops === 0 ? 0 : doneStops / totalStops,
    currentDay: dayProgress.find((d) => d.total > 0 && !d.allDone) ?? null,
    allDone: totalStops > 0 && doneStops === totalStops,
  };
}

export function isItemCompleted(itemId: string, completions: ItemCompletion[] = []): boolean {
  return completions.some((c) => c.itemId === itemId);
}

export type CelebrationCandidate =
  | { kind: "day"; refId: string; dayNumber: number; day: Day; total: number }
  | { kind: "trip"; refId: "trip"; totalStops: number; totalDays: number };

/**
 * Decides which celebration (if any) should be shown next for this traveller.
 * Day completions come first in date order, then the whole-trip celebration
 * once the trip has been marked complete (status `recap`).
 */
export function nextCelebration(input: {
  days: Day[];
  items: ItineraryItem[];
  completions?: ItemCompletion[];
  celebrations?: TripCelebration[];
  tripStatus: string;
}): CelebrationCandidate | null {
  const seen = new Set((input.celebrations ?? []).map((c) => `${c.kind}:${c.refId}`));
  const progress = computeTripProgress(input.days, input.items, input.completions);

  for (const d of progress.days) {
    if (!d.allDone) continue;
    if (seen.has(`day:${d.day.id}`)) continue;
    return {
      kind: "day",
      refId: d.day.id,
      dayNumber: d.dayNumber,
      day: d.day,
      total: d.total,
    };
  }

  if (input.tripStatus === "recap" && !seen.has("trip:trip") && progress.totalStops > 0) {
    return {
      kind: "trip",
      refId: "trip",
      totalStops: progress.totalStops,
      totalDays: progress.days.length,
    };
  }

  return null;
}

/** Stable helper for keying a celebration candidate. */
export function celebrationKey(c: Pick<CelebrationCandidate, "kind" | "refId">): string {
  return `${c.kind}:${c.refId}`;
}
