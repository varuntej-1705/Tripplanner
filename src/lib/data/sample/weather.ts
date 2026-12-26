import type { Trip, WeatherDay, WeatherHour, WeatherSnapshot } from "@/lib/data/types";
import { eachDate } from "@/lib/domain/time";
import { hashString } from "@/lib/utils";

/**
 * Deterministic SAMPLE forecast for sample mode. Never presented as real weather:
 * every screen that shows it labels it "sample forecast".
 *
 * Pattern: the third day of a trip (or the last day if shorter) is wet between
 * 12:00 and 18:00 so the Plan B engine always has something real to work with.
 */

export const SAMPLE_WEATHER_SOURCE = "sample forecast";

function hourly(
  kind: "sunny" | "mild" | "rain" | "heat",
  tMin: number,
  tMax: number,
): { hours: WeatherHour[]; feelsMax: number; maxProb: number; precipMm: number; gust: number; code: number; label: string } {
  const hours: WeatherHour[] = [];
  let feelsMax = tMax;
  let maxProb = 5;
  let precipMm = 0;
  let gust = 12;
  let code = 1;
  let label = "Mostly clear";
  if (kind === "mild") {
    code = 2;
    label = "Partly cloudy";
    maxProb = 15;
    feelsMax = tMax;
  }
  if (kind === "heat") {
    code = 0;
    label = "Clear & hot";
    maxProb = 0;
    feelsMax = tMax + 5;
  }
  if (kind === "rain") {
    code = 63;
    label = "Rain";
    maxProb = 78;
    precipMm = 7.2;
    gust = 38;
    feelsMax = tMax - 1;
  }
  for (let h = 7; h <= 22; h++) {
    // temperature curve: coolest at 07:00, warmest at 15:00
    const phase = Math.sin(((h - 9) / 12) * Math.PI);
    const temp = Math.round((tMin + (tMax - tMin) * Math.max(0, Math.min(1, phase))) * 10) / 10;
    let hourProb = maxProb > 20 ? 20 : maxProb;
    let hourPrecip = 0;
    let hourGust = Math.round(10 + (h - 7) * 1.2);
    let hourFeels = temp;
    let hourCode = code;
    if (kind === "rain") {
      const wet = h >= 12 && h < 18;
      const shoulder = (h === 11 || h === 18) && true;
      hourProb = wet ? 65 + ((h * 7) % 14) : shoulder ? 45 : 20;
      hourPrecip = wet ? 0.9 + ((h * 3) % 8) / 10 : shoulder ? 0.3 : 0;
      hourGust = wet ? 28 + ((h * 5) % 12) : 18;
      hourFeels = temp - 1;
      hourCode = wet ? 63 : 3;
    } else if (kind === "heat") {
      hourFeels = temp + (h >= 12 && h <= 18 ? 5 : 2);
    }
    hours.push({
      time: `${String(h).padStart(2, "0")}:00`,
      tempC: temp,
      feelsLikeC: Math.round(hourFeels * 10) / 10,
      precipProb: hourProb,
      precipMm: hourPrecip,
      gustKmh: hourGust,
      code: hourCode,
    });
  }
  return { hours, feelsMax, maxProb, precipMm, gust, code, label };
}

export function sampleWeatherDay(trip: Pick<Trip, "id" | "destinationName" | "startDate" | "endDate">, date: string, index: number): WeatherDay {
  const dates = eachDate(trip.startDate, trip.endDate);
  const isDemo = trip.id === "trip-lisbon-demo";
  const wetIndex = dates.length >= 3 ? 2 : dates.length >= 2 ? dates.length - 1 : -1;
  let kind: "sunny" | "mild" | "rain" | "heat";
  if (isDemo) {
    kind = index === 2 ? "rain" : index === 1 ? "sunny" : index === 0 ? "sunny" : "mild";
  } else if (index === wetIndex) {
    kind = "rain";
  } else {
    const h = hashString(`${trip.destinationName}:${date}:${index}`);
    kind = h % 5 === 0 ? "heat" : h % 3 === 0 ? "mild" : "sunny";
  }
  const seed = hashString(`${trip.destinationName}:${date}`);
  const base = kind === "rain" ? 13 : kind === "heat" ? 24 : 17 + (seed % 5);
  const tMin = base;
  const tMax = base + (kind === "rain" ? 4 : kind === "heat" ? 9 : 6 + (seed % 3));
  const detail = hourly(kind, tMin, tMax);
  return {
    date,
    code: detail.code,
    label: detail.label,
    tMinC: tMin,
    tMaxC: tMax,
    feelsLikeMaxC: Math.round(detail.feelsMax * 10) / 10,
    precipProbMax: detail.maxProb,
    precipMm: detail.precipMm,
    windGustKmh: detail.gust,
    hourly: detail.hours,
  };
}

export function sampleWeatherSnapshots(trip: Pick<Trip, "id" | "destinationName" | "startDate" | "endDate">, fetchedAt: string): WeatherSnapshot[] {
  return eachDate(trip.startDate, trip.endDate).map((date, index) => ({
    tripId: trip.id,
    date,
    payload: sampleWeatherDay(trip, date, index),
    fetchedAt,
    source: "sample" as const,
  }));
}
