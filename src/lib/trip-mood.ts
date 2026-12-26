"use client";

import * as React from "react";
import type { Category } from "@/lib/data/types";
import type { PlaceCategoryFilter } from "@/lib/places-types";

export type TripMoodKey = "chill" | "foodie" | "adventure" | "culture" | "night_out";

export interface TripMoodConfig {
  key: TripMoodKey;
  label: string;
  emoji: string;
  effect: string;
  apiCategory: PlaceCategoryFilter;
  boostedCategories: Category[];
  accentHex: string;
}

export const TRIP_MOODS: TripMoodConfig[] = [
  {
    key: "chill",
    label: "Chill",
    emoji: "☕",
    effect: "Boosts parks, scenic spots, cafés & relaxed picks.",
    apiCategory: "nature",
    boostedCategories: ["nature", "stay", "food"],
    accentHex: "#8bcf8b",
  },
  {
    key: "foodie",
    label: "Foodie",
    emoji: "🍜",
    effect: "Boosts restaurants, street food, cafés & bakeries.",
    apiCategory: "food",
    boostedCategories: ["food", "nightlife"],
    accentHex: "#fdd775",
  },
  {
    key: "adventure",
    label: "Adventure",
    emoji: "🥾",
    effect: "Boosts outdoor activities, trails & day trips.",
    apiCategory: "entertainment",
    boostedCategories: ["activity", "nature"],
    accentHex: "#38bdf8",
  },
  {
    key: "culture",
    label: "Culture",
    emoji: "🏛️",
    effect: "Boosts forts, temples, heritage sights & local markets.",
    apiCategory: "sights",
    boostedCategories: ["sight", "activity"],
    accentHex: "#fb923c",
  },
  {
    key: "night_out",
    label: "Night out",
    emoji: "🌙",
    effect: "Boosts evening hangouts, nightlife & late dinners.",
    apiCategory: "entertainment",
    boostedCategories: ["nightlife", "food"],
    accentHex: "#c084fc",
  },
];

export function moodByKey(key: TripMoodKey | null): TripMoodConfig | null {
  if (!key) return null;
  return TRIP_MOODS.find((m) => m.key === key) ?? null;
}

function storageKey(tripId: string): string {
  return `quorum-mood-v1:${tripId}`;
}

export function readTripMood(tripId: string): TripMoodKey | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(tripId));
    if (!raw) return null;
    return TRIP_MOODS.some((m) => m.key === raw) ? (raw as TripMoodKey) : null;
  } catch {
    return null;
  }
}

export function writeTripMood(tripId: string, mood: TripMoodKey | null): void {
  if (typeof window === "undefined") return;
  try {
    if (mood) window.localStorage.setItem(storageKey(tripId), mood);
    else window.localStorage.removeItem(storageKey(tripId));
    window.dispatchEvent(new CustomEvent("quorum-mood-updated", { detail: { tripId, mood } }));
  } catch {
    /* ignore storage errors */
  }
}

export function useTripMood(tripId: string): [TripMoodKey | null, (next: TripMoodKey | null) => void] {
  const [mood, setMood] = React.useState<TripMoodKey | null>(null);

  React.useEffect(() => {
    const sync = () => setMood(readTripMood(tripId));
    const timer = window.setTimeout(sync, 0);
    window.addEventListener("quorum-mood-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("quorum-mood-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, [tripId]);

  const update = React.useCallback(
    (next: TripMoodKey | null) => {
      setMood(next);
      writeTripMood(tripId, next);
    },
    [tripId],
  );

  return [mood, update];
}
