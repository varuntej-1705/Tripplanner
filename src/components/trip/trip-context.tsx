"use client";

import * as React from "react";
import type {
  Day,
  EnergyProfile,
  MemberPace,
  Place,
  Profile,
  Role,
  TripBundle,
  TripMember,
  WeatherDay,
} from "@/lib/data/types";
import { computeFairness, type FairnessReport } from "@/lib/domain/fairness";
import { computeEnergyDay, type EnergyDay } from "@/lib/domain/energy";
import { buildLegResolver, scheduleAllDays, type DaySchedule, type LegResolver } from "@/lib/domain/schedule";
import { canManage, isOwner } from "@/lib/domain/permissions";

export interface TripContextValue {
  bundle: TripBundle;
  tripId: string;
  me: Profile;
  myRole: Role;
  /** Members with their profiles, in join order. */
  roster: Array<{ member: TripMember; profile: Profile }>;
  profileOf: (userId: string | null | undefined) => Profile;
  nameOf: (userId: string | null | undefined) => string;
  canManage: boolean;
  isOwner: boolean;
  myPace: MemberPace;
  paceById: Map<string, MemberPace>;
  placeById: Map<string, Place>;
  dayById: Map<string, Day>;
  legResolver: LegResolver;
  schedules: Record<string, DaySchedule>;
  energyByDay: Record<string, EnergyDay>;
  weatherByDate: Record<string, WeatherDay | undefined>;
  weatherByDayId: Record<string, WeatherDay | undefined>;
  weatherSourceLabel: string;
  fairness: FairnessReport;
}

const TripContext = React.createContext<TripContextValue | null>(null);

const FALLBACK_ACCENTS = ["persimmon", "cobalt", "lime", "sky", "sun", "ink"];

export function defaultPace(tripId: string, userId: string): MemberPace {
  return {
    tripId,
    userId,
    maxWalkingMinutes: 90,
    earliestStart: "09:00",
    latestEnd: "22:00",
    energyProfile: "moderate" as EnergyProfile,
    needsRestBreaks: true,
    notes: null,
  };
}

export function buildTripContext(bundle: TripBundle, me: Profile): TripContextValue {
  const tripId = bundle.trip.id;
  const member = bundle.members.find((m) => m.userId === me.id);
  const myRole: Role = member?.role ?? "member";

  const roster = [...bundle.members]
    .sort((a, b) => {
      const order = { owner: 0, planner: 1, member: 2 } as const;
      return order[a.role] - order[b.role] || a.joinedAt.localeCompare(b.joinedAt);
    })
    .map((m, i) => ({
      member: m,
      profile:
        bundle.profiles[m.userId] ?? {
          id: m.userId,
          displayName: "Traveller",
          accent: FALLBACK_ACCENTS[i % FALLBACK_ACCENTS.length],
        },
    }));

  const profileMap = new Map<string, Profile>(roster.map((r) => [r.profile.id, r.profile]));
  profileMap.set(me.id, me);
  const profileOf = (userId: string | null | undefined): Profile =>
    (userId && profileMap.get(userId)) || { id: userId ?? "unknown", displayName: "Someone", accent: "ink" };
  const nameOf = (userId: string | null | undefined) => (userId ? profileOf(userId).displayName.split(" ")[0] : "Someone");

  const placeById = new Map(bundle.places.map((p) => [p.id, p]));
  const dayById = new Map(bundle.days.map((d) => [d.id, d]));
  const paceById = new Map(bundle.paces.map((p) => [p.tripId + ":" + p.userId, p] as const));
  const paceLookup = (userId: string): MemberPace => paceById.get(tripId + ":" + userId) ?? defaultPace(tripId, userId);
  const myPace = paceLookup(me.id);

  const legResolver = buildLegResolver(bundle.legs, placeById);
  const schedules = scheduleAllDays(bundle.days, bundle.items, legResolver);

  const weatherByDate: Record<string, WeatherDay | undefined> = {};
  let weatherSourceLabel = "no forecast yet";
  const sortedWeather = [...bundle.weather].sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt));
  for (const snap of sortedWeather) {
    if (!(snap.date in weatherByDate)) weatherByDate[snap.date] = snap.payload;
  }
  const newestWeather = sortedWeather[0];
  if (newestWeather) {
    weatherSourceLabel =
      newestWeather.source === "sample"
        ? "sample forecast"
        : `Open-Meteo, checked ${new Date(newestWeather.fetchedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: bundle.trip.timezone })}`;
  }
  const weatherByDayId: Record<string, WeatherDay | undefined> = {};
  for (const day of bundle.days) weatherByDayId[day.id] = weatherByDate[day.date];

  const energyByDay: Record<string, EnergyDay> = {};
  for (const day of bundle.days) {
    energyByDay[day.id] = computeEnergyDay(day, schedules[day.id], weatherByDate[day.date]);
  }

  const fairness = computeFairness(
    bundle.members.map((m) => m.userId),
    bundle.items,
    bundle.suggestions,
  );

  return {
    bundle,
    tripId,
    me,
    myRole,
    roster,
    profileOf,
    nameOf,
    canManage: canManage(myRole),
    isOwner: isOwner(myRole),
    myPace,
    paceById: new Map(roster.map((r) => [r.profile.id, paceLookup(r.profile.id)])),
    placeById,
    dayById,
    legResolver,
    schedules,
    energyByDay,
    weatherByDate,
    weatherByDayId,
    weatherSourceLabel,
    fairness,
  };
}

export function TripProvider({
  bundle,
  me,
  children,
}: {
  bundle: TripBundle;
  me: Profile;
  children: React.ReactNode;
}) {
  const value = React.useMemo(() => buildTripContext(bundle, me), [bundle, me]);
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripContextValue {
  const ctx = React.useContext(TripContext);
  if (!ctx) throw new Error("useTrip must be used inside a trip room");
  return ctx;
}
