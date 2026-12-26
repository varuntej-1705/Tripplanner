import type { Day, ID, ItineraryItem, Place, TravelLeg } from "@/lib/data/types";
import { parseTime } from "./time";

/* ── Geography helpers ───────────────────────────────────────────────────── */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type TravelMode = "foot" | "car" | "bike";

export interface LegInfo {
  minutes: number;
  mode: TravelMode;
  source: "ors" | "estimate";
  distanceM: number;
}

/**
 * Straight-line fallback, clearly labelled as an estimate:
 * walking up to 2.5 km (4.8 km/h with a 1.3 detour factor), otherwise driving (25 km/h + 3 min).
 */
export function estimateLeg(from: GeoPoint, to: GeoPoint): LegInfo {
  const distanceM = haversineMeters(from, to);
  const path = distanceM * 1.3;
  if (distanceM <= 2500) {
    return { minutes: Math.max(1, Math.ceil(path / 80)), mode: "foot", source: "estimate", distanceM: Math.round(distanceM) };
  }
  return { minutes: Math.ceil((path / 25_000) * 60) + 3, mode: "car", source: "estimate", distanceM: Math.round(distanceM) };
}

export function placePoint(place: Place | null | undefined): GeoPoint | null {
  if (!place || typeof place.lat !== "number" || typeof place.lng !== "number") return null;
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  return { lat: place.lat, lng: place.lng };
}

export type LegResolver = (from: ItineraryItem, to: ItineraryItem) => LegInfo | null;

/** Resolve the travel leg between two consecutive stops: cached routed leg first, then fallback estimate. */
export function buildLegResolver(
  legs: Array<Pick<TravelLeg, "fromItemId" | "toItemId" | "mode" | "distanceM" | "durationS" | "source">>,
  placeById: Map<ID, Place>,
): LegResolver {
  const byPair = new Map<string, Pick<TravelLeg, "mode" | "distanceM" | "durationS" | "source">>();
  for (const leg of legs) {
    const key = `${leg.fromItemId}->${leg.toItemId}`;
    const existing = byPair.get(key);
    // prefer a routed leg over an estimate
    if (!existing || (existing.source === "estimate" && leg.source === "ors")) byPair.set(key, leg);
  }
  return (from, to) => {
    const routed = byPair.get(`${from.id}->${to.id}`);
    if (routed) {
      return {
        minutes: Math.max(1, Math.ceil(routed.durationS / 60)),
        mode: routed.mode,
        source: routed.source,
        distanceM: routed.distanceM,
      };
    }
    const a = from.placeId ? placePoint(placeById.get(from.placeId)) : null;
    const b = to.placeId ? placePoint(placeById.get(to.placeId)) : null;
    if (!a || !b) return null;
    if (haversineMeters(a, b) < 5) return { minutes: 0, mode: "foot", source: "estimate", distanceM: 0 };
    return estimateLeg(a, b);
  };
}

/* ── Schedule computation ────────────────────────────────────────────────── */

export interface ScheduleStop {
  item: ItineraryItem;
  arrivalMin: number;
  startMin: number;
  endMin: number;
  /** Waiting time before a fixed booking (start − arrival). */
  waitMin: number;
  travelFromPrev: LegInfo | null;
  /** True when the computed arrival is later than the fixed start time. */
  conflict: boolean;
  conflictMinutes: number;
}

export interface DaySchedule {
  dayId: ID;
  stops: ScheduleStop[];
  firstStartMin: number | null;
  endMin: number | null;
  spanMin: number;
  walkingMin: number;
  transitMin: number;
  activityMin: number;
  gaps: number[];
  longestGapMin: number;
}

export function sortItemsByPosition(items: ItineraryItem[]): ItineraryItem[] {
  return [...items].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
}

export function computeDaySchedule(
  day: Pick<Day, "id" | "startTime" | "delayMinutes">,
  items: ItineraryItem[],
  legResolver?: LegResolver,
): DaySchedule {
  const ordered = sortItemsByPosition(items.filter((i) => i.dayId === day.id && i.status === "confirmed"));
  const stops: ScheduleStop[] = [];
  let cursor = parseTime(day.startTime) + Math.max(0, day.delayMinutes);
  let previous: ItineraryItem | null = null;
  let walkingMin = 0;
  let transitMin = 0;
  let activityMin = 0;
  const gaps: number[] = [];
  for (const item of ordered) {
    const leg = previous ? (legResolver ? legResolver(previous, item) : null) : null;
    const travel = leg?.minutes ?? 0;
    if (leg) {
      if (leg.mode === "foot") walkingMin += leg.minutes;
      else transitMin += leg.minutes;
    }
    const arrival = previous ? cursor + travel : cursor;
    const fixed = item.fixedStartTime ? parseTime(item.fixedStartTime) : null;
    const start = fixed !== null ? Math.max(arrival, fixed) : arrival;
    const wait = start - arrival;
    const conflict = fixed !== null && arrival > fixed;
    const duration = Math.max(0, item.durationMinutes);
    const end = start + duration;
    if (previous && wait > 0) gaps.push(wait);
    stops.push({
      item,
      arrivalMin: arrival,
      startMin: start,
      endMin: end,
      waitMin: wait,
      travelFromPrev: leg,
      conflict,
      conflictMinutes: conflict ? arrival - fixed! : 0,
    });
    activityMin += duration;
    cursor = end;
    previous = item;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  return {
    dayId: day.id,
    stops,
    firstStartMin: first ? first.startMin : null,
    endMin: last ? last.endMin : null,
    spanMin: first && last ? last.endMin - first.startMin : 0,
    walkingMin,
    transitMin,
    activityMin,
    gaps,
    longestGapMin: gaps.length ? Math.max(...gaps) : 0,
  };
}

export function scheduleAllDays(
  days: Day[],
  items: ItineraryItem[],
  legResolver: LegResolver,
): Record<ID, DaySchedule> {
  const out: Record<ID, DaySchedule> = {};
  for (const day of days) out[day.id] = computeDaySchedule(day, items, legResolver);
  return out;
}

/** Next free position within a day. */
export function nextPosition(items: ItineraryItem[], dayId: ID): number {
  const positions = items.filter((i) => i.dayId === dayId).map((i) => i.position);
  return positions.length ? Math.max(...positions) + 1 : 0;
}

/** Re-number positions 0..n-1 for the given order. Returns id → new position. */
export function positionsFromOrder(orderedIds: ID[]): Record<ID, number> {
  const out: Record<ID, number> = {};
  orderedIds.forEach((id, index) => {
    out[id] = index;
  });
  return out;
}
