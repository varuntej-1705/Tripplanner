import type { WeatherDay } from "@/lib/data/types";
import type { ScheduleStop } from "./schedule";
import { formatTimeMinutes } from "./time";

export type WeatherKind = "rain" | "heat";

export interface StopWeatherRisk {
  affected: boolean;
  /** Max precipitation probability (%) in the window. */
  probability: number;
  precipMm: number;
  gustKmh: number;
  feelsLikeC: number;
  /** Hour-aligned window of the worst weather overlapping the stop. */
  windowStartMin: number;
  windowEndMin: number;
  hasHourly: boolean;
}

export const RAIN_PROB_THRESHOLD = 50;
export const RAIN_MM_THRESHOLD = 1.5;
export const GUST_KMH_THRESHOLD = 50;
export const HEAT_FEELS_LIKE_THRESHOLD = 32;

export function assessStopWeather(
  stop: Pick<ScheduleStop, "startMin" | "endMin">,
  weather: WeatherDay,
  kind: WeatherKind,
): StopWeatherRisk {
  const s = stop.startMin;
  const e = Math.max(stop.endMin, stop.startMin + 1);
  let probability = 0;
  let precipMm = 0;
  let gustKmh = 0;
  let feelsLikeC = -Infinity;
  let windowStart = s;
  let windowEnd = e;
  let hasHourly = false;

  if (Array.isArray(weather.hourly) && weather.hourly.length > 0) {
    let firstHit: number | null = null;
    let lastHit: number | null = null;
    let maxProb = 0;
    let maxPrecip = 0;
    let maxGust = 0;
    let maxFeels = -Infinity;
    for (const hour of weather.hourly) {
      const h = Number(hour.time.slice(0, 2));
      if (!Number.isFinite(h)) continue;
      const hourStart = h * 60;
      const hourEnd = hourStart + 60;
      let overlaps = false;
      for (const shift of [0, 1440]) {
        if (hourStart < e + shift && hourEnd > s + shift) overlaps = true;
      }
      if (!overlaps) continue;
      hasHourly = true;
      maxProb = Math.max(maxProb, hour.precipProb);
      maxPrecip = Math.max(maxPrecip, hour.precipMm);
      maxGust = Math.max(maxGust, hour.gustKmh);
      maxFeels = Math.max(maxFeels, hour.feelsLikeC);
      const hStart = hourStart < s ? s : hourStart;
      const hEnd = hourEnd > e ? e : hourEnd;
      if (firstHit === null) firstHit = hStart;
      lastHit = hEnd;
    }
    if (hasHourly) {
      probability = maxProb;
      precipMm = maxPrecip;
      gustKmh = maxGust;
      feelsLikeC = maxFeels;
      windowStart = firstHit ?? s;
      windowEnd = lastHit ?? e;
    }
  }

  if (!hasHourly) {
    probability = weather.precipProbMax;
    precipMm = weather.precipMm;
    gustKmh = weather.windGustKmh;
    feelsLikeC = weather.feelsLikeMaxC;
  }

  const affected =
    kind === "rain"
      ? probability >= RAIN_PROB_THRESHOLD || precipMm >= RAIN_MM_THRESHOLD || gustKmh >= GUST_KMH_THRESHOLD
      : feelsLikeC >= HEAT_FEELS_LIKE_THRESHOLD;

  windowStart = Math.floor(windowStart / 60) * 60;
  windowEnd = Math.ceil(Math.max(windowEnd, windowStart + 60) / 60) * 60;

  return { affected, probability, precipMm, gustKmh, feelsLikeC, windowStartMin: windowStart, windowEndMin: windowEnd, hasHourly };
}

/** One-sentence evidence with the data source, e.g. "70% chance of rain 14:00–17:00 (sample forecast)". */
export function weatherEvidence(risk: StopWeatherRisk, kind: WeatherKind, sourceLabel: string): string {
  const range = `${formatTimeMinutes(risk.windowStartMin)}–${formatTimeMinutes(risk.windowEndMin)}`;
  if (kind === "heat") {
    return `Feels like ${Math.round(risk.feelsLikeC)} °C ${range} (${sourceLabel})`;
  }
  if (risk.probability >= RAIN_PROB_THRESHOLD) {
    return `${risk.probability}% chance of rain ${range} (${sourceLabel})`;
  }
  if (risk.gustKmh >= GUST_KMH_THRESHOLD) {
    return `Gusts up to ${Math.round(risk.gustKmh)} km/h ${range} (${sourceLabel})`;
  }
  return `${risk.precipMm.toFixed(1)} mm of rain expected ${range} (${sourceLabel})`;
}

/** Higher = worse weather for choosing where to move a stop. */
export function dayWeatherRisk(weather: WeatherDay | null | undefined): number {
  if (!weather) return 10;
  const rain = weather.precipProbMax + weather.precipMm * 6 + weather.windGustKmh / 10;
  const heat = Math.max(0, weather.feelsLikeMaxC - 28) * 10;
  return rain + heat;
}

const WMO_LABELS: Array<[number[], string]> = [
  [[0], "Clear"],
  [[1], "Mostly clear"],
  [[2], "Partly cloudy"],
  [[3], "Overcast"],
  [[45, 48], "Fog"],
  [[51, 53, 55, 56, 57], "Drizzle"],
  [[61, 63], "Rain"],
  [[65, 66, 67], "Heavy rain"],
  [[71, 73, 75, 77], "Snow"],
  [[80, 81], "Showers"],
  [[82], "Heavy showers"],
  [[85, 86], "Snow showers"],
  [[95], "Thunderstorm"],
  [[96, 99], "Thunderstorm & hail"],
];

export function weatherLabel(code: number): string {
  for (const [codes, label] of WMO_LABELS) {
    if (codes.includes(code)) return label;
  }
  return "Mixed";
}

export function isWetCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}
