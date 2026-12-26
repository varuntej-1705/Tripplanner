import type { Day, EnergyProfile, MemberPace, WeatherDay } from "@/lib/data/types";
import { formatDuration, formatTimeMinutes } from "./time";
import type { DaySchedule, ScheduleStop } from "./schedule";

/**
 * Energy balance. A transparent, rule-based load score (0–100) per day:
 *
 *   points = walkMin/20 + activityMin/90 + spanMin/120 + transfers×0.5 + heat
 *   load   = clamp(round(points × 100 / 9), 0, 100)
 *
 * Easy ≤ 35 · Balanced ≤ 60 · Stretchy ≤ 80 · Tiring > 80 (shifted ±12 by pace profile).
 */

export type EnergyBand = "easy" | "balanced" | "stretchy" | "tiring";

export const BAND_LABELS: Record<EnergyBand, string> = {
  easy: "Easy",
  balanced: "Balanced",
  stretchy: "Stretchy",
  tiring: "Tiring",
};

export function bandThresholds(profile: EnergyProfile = "moderate"): [number, number, number] {
  const shift = profile === "low" ? -12 : profile === "high" ? 12 : 0;
  return [35 + shift, 60 + shift, 80 + shift];
}

export function bandForLoad(load: number, profile: EnergyProfile = "moderate"): EnergyBand {
  const [easy, balanced, stretchy] = bandThresholds(profile);
  if (load <= easy) return "easy";
  if (load <= balanced) return "balanced";
  if (load <= stretchy) return "stretchy";
  return "tiring";
}

export interface EnergyDay {
  dayId: string;
  load: number;
  band: EnergyBand;
  walkMin: number;
  transitMin: number;
  activityMin: number;
  spanMin: number;
  stops: number;
  transfers: number;
  longestGapMin: number;
  /** Max "feels like" temperature (°C) during outdoor stops, if forecast data exists. */
  outdoorFeelsLikeC: number | null;
}

/** Max feels-like temperature in the hours overlapping [startMin, endMin] using hourly data. */
export function windowFeelsLike(weather: WeatherDay | null | undefined, startMin: number, endMin: number): number | null {
  if (!weather) return null;
  if (Array.isArray(weather.hourly) && weather.hourly.length > 0) {
    let max: number | null = null;
    for (const hour of weather.hourly) {
      const h = Number(hour.time.slice(0, 2));
      if (!Number.isFinite(h)) continue;
      const hourStart = h * 60;
      const hourEnd = hourStart + 60;
      // handle stops that run past midnight by wrapping the hour into the next day
      for (const shift of [0, 1440]) {
        const s = startMin + shift;
        const e = endMin + shift;
        if (hourStart < e && hourEnd > s) {
          max = max === null ? hour.feelsLikeC : Math.max(max, hour.feelsLikeC);
        }
      }
    }
    if (max !== null) return max;
  }
  return weather.feelsLikeMaxC;
}

export function computeEnergyDay(
  day: Pick<Day, "id">,
  schedule: DaySchedule,
  weather?: WeatherDay | null,
): EnergyDay {
  const stops = schedule.stops;
  const walkMin = schedule.walkingMin;
  const transitMin = schedule.transitMin;
  const activityMin = schedule.activityMin;
  const spanMin = schedule.spanMin;
  let transfers = 0;
  let outdoorFeelsLikeC: number | null = null;
  for (const stop of stops) {
    if (stop.travelFromPrev && stop.travelFromPrev.mode !== "foot") transfers++;
    if (!stop.item.indoor) {
      const feels = windowFeelsLike(weather, stop.startMin, stop.endMin);
      if (feels !== null) {
        outdoorFeelsLikeC = outdoorFeelsLikeC === null ? feels : Math.max(outdoorFeelsLikeC, feels);
      }
    }
  }
  const heat = outdoorFeelsLikeC !== null ? Math.max(0, (outdoorFeelsLikeC - 28) / 4) : 0;
  const points = walkMin / 20 + activityMin / 90 + spanMin / 120 + transfers * 0.5 + heat;
  const load = stops.length === 0 ? 0 : Math.max(0, Math.min(100, Math.round((points * 100) / 9)));
  return {
    dayId: day.id,
    load,
    band: bandForLoad(load, "moderate"),
    walkMin,
    transitMin,
    activityMin,
    spanMin,
    stops: stops.length,
    transfers,
    longestGapMin: schedule.longestGapMin,
    outdoorFeelsLikeC,
  };
}

export interface EnergyWarning {
  userId: string;
  code: "walk_limit" | "late_end" | "early_start" | "tiring_for_profile" | "no_breaks" | "heat";
  message: string;
  fix: string;
}

export function computeMemberWarnings(
  energy: EnergyDay,
  schedule: DaySchedule,
  pace: MemberPace,
  day: Pick<Day, "startTime" | "delayMinutes">,
): EnergyWarning[] {
  const warnings: EnergyWarning[] = [];
  if (schedule.stops.length === 0) return warnings;
  const userId = pace.userId;

  if (energy.walkMin > pace.maxWalkingMinutes) {
    warnings.push({
      userId,
      code: "walk_limit",
      message: `${energy.walkMin} min of walking is over the ${pace.maxWalkingMinutes} min daily limit.`,
      fix: "Swap a walking leg for a taxi or drop the furthest stop.",
    });
  }

  const step = /^([01]?\d|2[0-3]):[0-5]\d$/.test(pace.latestEnd) ? 60 : 120;
  void step;
  const latestEndMin = parseHHMM(pace.latestEnd, 22 * 60);
  if (schedule.endMin !== null && schedule.endMin > latestEndMin) {
    warnings.push({
      userId,
      code: "late_end",
      message: `Ends at ${formatTimeMinutes(schedule.endMin)} — past the ${pace.latestEnd} limit.`,
      fix: "Move the last stop to another day or start earlier.",
    });
  }

  const earliestMin = parseHHMM(pace.earliestStart, 9 * 60);
  if (schedule.firstStartMin !== null && schedule.firstStartMin < earliestMin) {
    warnings.push({
      userId,
      code: "early_start",
      message: `Starts at ${formatTimeMinutes(schedule.firstStartMin)} — before the ${pace.earliestStart} earliest start.`,
      fix: "Start the day at " + pace.earliestStart + " or skip the first stop.",
    });
  }

  const tiringLimit = bandThresholds(pace.energyProfile)[2];
  if (energy.load > tiringLimit) {
    warnings.push({
      userId,
      code: "tiring_for_profile",
      message: `Load ${energy.load} rates Tiring for a ${pace.energyProfile}-energy pace (limit ${tiringLimit}).`,
      fix: "Ask Plan B for a lighter day or drop one stop.",
    });
  }

  if (pace.needsRestBreaks && energy.spanMin > 240 && energy.longestGapMin < 15) {
    warnings.push({
      userId,
      code: "no_breaks",
      message: `${formatDuration(energy.spanMin)} on the go with no break of 15 minutes or more.`,
      fix: "Leave a 20 minute gap for a coffee or a sit-down.",
    });
  }

  if (energy.outdoorFeelsLikeC !== null && energy.outdoorFeelsLikeC >= 32) {
    warnings.push({
      userId,
      code: "heat",
      message: `Feels like ${Math.round(energy.outdoorFeelsLikeC)} °C during outdoor stops.`,
      fix: "Move outdoor stops to the morning or swap them indoors.",
    });
  }

  void day;
  return warnings;
}

function parseHHMM(value: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Warnings for every member who has a pace profile. */
export function computeAllWarnings(
  energy: EnergyDay,
  schedule: DaySchedule,
  paces: MemberPace[],
  day: Pick<Day, "startTime" | "delayMinutes">,
): EnergyWarning[] {
  return paces.flatMap((p) => computeMemberWarnings(energy, schedule, p, day));
}

/** For Plan B: does this day need lightening for the group or any member? */
export function dayNeedsLightening(energy: EnergyDay, schedule: DaySchedule, paces: MemberPace[], day: Pick<Day, "startTime" | "delayMinutes">): boolean {
  if (energy.load > 80) return true;
  const warnings = computeAllWarnings(energy, schedule, paces, day);
  return warnings.some((w) => w.code !== "heat" && w.code !== "no_breaks");
}

/** True if a stop is schedule-relevant for energy / warnings. */
export function isFlexibleStop(stop: ScheduleStop): boolean {
  return !stop.item.isFixed;
}
