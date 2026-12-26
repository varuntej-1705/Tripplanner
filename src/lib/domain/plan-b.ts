import type {
  Day,
  DaySnapshot,
  DiffEntry,
  ID,
  ItineraryItem,
  MemberPace,
  Place,
  PlanBOp,
  PlanBTrigger,
  ProposalKind,
  RationaleEntry,
  Suggestion,
  SuggestionVote,
  TravelLeg,
  Trip,
  WeatherDay,
} from "@/lib/data/types";
import { computeEnergyDay, dayNeedsLightening, type EnergyDay } from "./energy";
import { scoreVotes, type FairnessReport } from "./fairness";
import {
  buildLegResolver,
  computeDaySchedule,
  estimateLeg,
  haversineMeters,
  nextPosition,
  placePoint,
  type DaySchedule,
  type GeoPoint,
  type ScheduleStop,
} from "./schedule";
import { formatDayDate, formatDuration, formatTimeMinutes } from "./time";
import { assessStopWeather, dayWeatherRisk, weatherEvidence } from "./weather";

/**
 * Plan B engine — pure, deterministic, never mutates its inputs.
 * Produces a revised schedule (ops) with human-readable reasons and a diff.
 * Nothing is applied here: a proposal must pass the group vote first.
 */

export interface BuildPlanBInput {
  trip: Pick<Trip, "id" | "startDate" | "endDate" | "timezone"> & { destinationLat?: number; destinationLng?: number };
  days: Day[];
  items: ItineraryItem[];
  places: Place[];
  suggestions: Suggestion[];
  votes: SuggestionVote[];
  paces: MemberPace[];
  fairness: FairnessReport;
  weatherByDate: Record<string, WeatherDay | null | undefined>;
  legs: TravelLeg[];
  trigger: PlanBTrigger;
  /** Where the forecast came from, e.g. "Open-Meteo, checked 12:05" or "sample forecast". */
  sourceLabel?: string;
}

export interface PlanBResult {
  kind: ProposalKind;
  dayId: ID;
  trigger: PlanBTrigger;
  summary: string;
  rationale: RationaleEntry[];
  diff: DiffEntry[];
  ops: PlanBOp[];
  beforeSnapshot: DaySnapshot;
  energyBefore: number;
  energyAfter: number;
}

type PatchPayload = Extract<PlanBOp, { op: "patch" }>["patch"];

interface Candidate {
  suggestion: Suggestion;
  place: Place;
  score: number;
  boosted: boolean;
  distM: number | null;
}

interface SwapResult {
  candidate: Candidate;
  patch: PatchPayload;
  shortened: boolean;
  distanceM: number | null;
}

const KIND_PREFIX: Record<ProposalKind, string> = {
  weather: "Plan",
  closure: "Closure Plan",
  delay: "Delay Plan",
  energy: "Lighter Day",
};

export function buildPlanB(input: BuildPlanBInput): PlanBResult | null {
  const { trigger } = input;
  const nowIso = new Date().toISOString();
  const days = [...input.days].sort((a, b) => a.date.localeCompare(b.date));
  const dayNumber = new Map(days.map((d, i) => [d.id, i + 1] as const));
  const workingDays = new Map<ID, Day>(days.map((d) => [d.id, { ...d }]));
  const workingItems = new Map<ID, ItineraryItem>(input.items.map((i) => [i.id, { ...i }]));
  const workingSuggestions = new Map<ID, Suggestion>(input.suggestions.map((s) => [s.id, { ...s }]));
  const placeMap = new Map<ID, Place>(input.places.map((p) => [p.id, p]));
  const legResolver = buildLegResolver(input.legs, placeMap);
  const voteStats = scoreVotes(input.votes);
  const usedSuggestionIds = new Set<ID>();
  const ops: PlanBOp[] = [];
  const rationale: RationaleEntry[] = [];
  const diff: DiffEntry[] = [];

  const destinationPoint: GeoPoint | null =
    typeof input.trip.destinationLat === "number" && typeof input.trip.destinationLng === "number"
      ? { lat: input.trip.destinationLat, lng: input.trip.destinationLng }
      : null;

  const targetDay = workingDays.get(trigger.dayId);
  if (!targetDay) return null;

  const scheduleFor = (dayId: ID): DaySchedule => {
    const d = workingDays.get(dayId);
    if (!d) throw new Error(`Unknown day ${dayId}`);
    return computeDaySchedule(d, Array.from(workingItems.values()), legResolver);
  };
  const energyFor = (dayId: ID): EnergyDay => {
    const d = workingDays.get(dayId)!;
    return computeEnergyDay(d, scheduleFor(dayId), input.weatherByDate[d.date] ?? null);
  };
  const nextPos = (dayId: ID): number => nextPosition(Array.from(workingItems.values()), dayId);
  const confirmedCount = (dayId: ID): number =>
    Array.from(workingItems.values()).filter((i) => i.dayId === dayId && i.status === "confirmed").length;
  const isPlaceTaken = (placeId: ID, excludeItemId?: ID): boolean => {
    for (const it of workingItems.values()) {
      if (it.status === "confirmed" && it.placeId === placeId && it.id !== excludeItemId) return true;
    }
    return false;
  };

  /* ── Snapshot before any change ─────────────────────────────────────────── */
  const beforeSchedule = scheduleFor(targetDay.id);
  const beforeEnergy = computeEnergyDay(targetDay, beforeSchedule, input.weatherByDate[targetDay.date] ?? null);
  const beforeSnapshot: DaySnapshot = {
    dayId: targetDay.id,
    startTime: targetDay.startTime,
    delayMinutes: targetDay.delayMinutes,
    items: beforeSchedule.stops.map((s) => ({
      id: s.item.id,
      title: s.item.title,
      position: s.item.position,
      startMin: s.startMin,
      endMin: s.endMin,
      indoor: s.item.indoor,
      isFixed: s.item.isFixed,
      kind: s.item.kind,
      placeId: s.item.placeId,
      sourceUserId: s.item.sourceUserId,
    })),
    energyLoad: beforeEnergy.load,
  };

  /* ── Candidate ranking (boosted → score → proximity → cost) ─────────────── */
  const rankCandidates = (ref: GeoPoint | null, indoorOnly: boolean): Candidate[] => {
    const list: Candidate[] = [];
    for (const s of workingSuggestions.values()) {
      if (s.status !== "open" || usedSuggestionIds.has(s.id)) continue;
      const place = placeMap.get(s.placeId);
      if (!place) continue;
      if (indoorOnly && !place.indoor) continue;
      if (isPlaceTaken(place.id)) continue;
      const pt = placePoint(place);
      list.push({
        suggestion: s,
        place,
        score: voteStats.get(s.id)?.score ?? 0,
        boosted: input.fairness.boostedIds.includes(s.proposedBy),
        distM: ref && pt ? haversineMeters(ref, pt) : null,
      });
    }
    list.sort(
      (a, b) =>
        Number(b.boosted) - Number(a.boosted) ||
        b.score - a.score ||
        (a.distM ?? Infinity) - (b.distM ?? Infinity) ||
        (a.place.estimatedCostMinor ?? 0) - (b.place.estimatedCostMinor ?? 0) ||
        a.suggestion.createdAt.localeCompare(b.suggestion.createdAt) ||
        a.suggestion.id.localeCompare(b.suggestion.id),
    );
    return list;
  };

  /** Reference point for proximity: the previous stop on the day, else the trip's base. */
  const refPointFor = (dayId: ID, itemId: ID): GeoPoint | null => {
    const sched = scheduleFor(dayId);
    const idx = sched.stops.findIndex((s) => s.item.id === itemId);
    if (idx > 0) {
      const prev = sched.stops[idx - 1].item;
      const pt = prev.placeId ? placePoint(placeMap.get(prev.placeId)) : null;
      if (pt) return pt;
    }
    return destinationPoint;
  };

  /** Candidate duration that fits a slot: within 40%–200% of the slot, shortened if longer. */
  const fitDuration = (candidateDuration: number, slotDuration: number): number | null => {
    if (slotDuration < 15) return null;
    if (candidateDuration < slotDuration * 0.4) return null;
    if (candidateDuration > slotDuration * 2) return null;
    return Math.min(candidateDuration, slotDuration);
  };

  const describeCandidate = (cand: Candidate, ref: GeoPoint | null): string => {
    const scoreText = `${cand.score > 0 ? "+" : ""}${cand.score} ${Math.abs(cand.score) === 1 ? "vote" : "votes"}`;
    const boostText = cand.boosted ? ", boosted (no pick yet)" : "";
    let proxText = "distance unknown";
    const pt = placePoint(cand.place);
    if (ref && pt && cand.distM !== null) {
      const leg = estimateLeg(ref, pt);
      proxText = leg.mode === "foot" ? `${leg.minutes} min walk from the previous stop` : `${leg.minutes} min by car from the previous stop`;
    }
    return `${cand.place.name}: ${scoreText}${boostText}, ${proxText}`;
  };

  const trySwap = (item: ItineraryItem, dayId: ID, indoorOnly: boolean): SwapResult | null => {
    const slot = item.durationMinutes;
    const ref = refPointFor(dayId, item.id);
    const ranked = rankCandidates(ref, indoorOnly);
    for (const cand of ranked) {
      if (cand.place.id === item.placeId) continue;
      const candDur = cand.place.estimatedDurationMinutes ?? slot;
      const newDur = fitDuration(candDur, slot);
      if (newDur === null) continue;
      const shortened = candDur > slot;
      const patch: PatchPayload = {
        placeId: cand.place.id,
        title: cand.place.name,
        indoor: cand.place.indoor,
        durationMinutes: newDur,
        costEstimateMinor: cand.place.estimatedCostMinor ?? null,
        sourceSuggestionId: cand.suggestion.id,
        sourceUserId: cand.suggestion.proposedBy,
        notes: `Plan B: swapped in for ${item.title}.`,
      };
      const updated: ItineraryItem = { ...item, ...patch, updatedAt: nowIso };
      workingItems.set(item.id, updated);
      usedSuggestionIds.add(cand.suggestion.id);
      const s = workingSuggestions.get(cand.suggestion.id)!;
      s.status = "scheduled";
      s.outcome = `Scheduled ${formatDayDate(workingDays.get(dayId)!.date)} via Plan B`;
      s.scheduledItemId = item.id;
      s.updatedAt = nowIso;
      return { candidate: cand, patch, shortened, distanceM: cand.distM };
    }
    return null;
  };

  const bestOtherDay = (fromDayId: ID): { day: Day; position: number; load: number; risk: number } | null => {
    let best: { day: Day; position: number; load: number; risk: number; score: number } | null = null;
    for (const d of days) {
      if (d.id === fromDayId) continue;
      const risk = dayWeatherRisk(input.weatherByDate[d.date]);
      const load = energyFor(d.id).load;
      const count = confirmedCount(d.id);
      const score = risk + load * 0.6 + count * 4;
      if (!best || score < best.score) {
        best = { day: workingDays.get(d.id)!, position: nextPos(d.id), load, risk, score };
      }
    }
    if (!best) return null;
    return { day: best.day, position: best.position, load: best.load, risk: best.risk };
  };

  const moveItem = (
    item: ItineraryItem,
    fromDayId: ID,
    opName: "move_for_weather" | "move_for_delay" | "move_for_closure",
    evidencePrefix: string,
  ): boolean => {
    const target = bestOtherDay(fromDayId);
    if (!target) return false;
    item.dayId = target.day.id;
    item.position = target.position;
    item.updatedAt = nowIso;
    ops.push({ op: "patch", itemId: item.id, patch: { dayId: target.day.id, position: target.position } });
    const n = dayNumber.get(target.day.id) ?? 0;
    rationale.push({
      code: opName,
      text: `Move ${item.title} to the end of Day ${n} (${formatDayDate(target.day.date)}).`,
      evidence: `${evidencePrefix} Day ${n} has load ${target.load} and ${Math.round(target.risk)}% rain risk.`,
    });
    diff.push({ kind: "move", text: `Move ${item.title} → Day ${n} (${formatDayDate(target.day.date)})` });
    return true;
  };

  const cancelItem = (
    item: ItineraryItem,
    kind: "cancel" | "drop",
    code: string,
    text: string,
    evidence: string,
  ): void => {
    item.status = "cancelled";
    item.updatedAt = nowIso;
    ops.push({ op: "cancel", itemId: item.id, reason: text });
    rationale.push({ code, text, evidence });
    diff.push({ kind, text });
  };

  const dayNo = (dayId: ID) => dayNumber.get(dayId) ?? 0;

  /* ── Trigger: weather (rain / heat) ─────────────────────────────────────── */
  if (trigger.type === "weather") {
    const weather = input.weatherByDate[targetDay.date];
    if (!weather) return null;
    const sourceLabel = input.sourceLabel ?? "forecast";
    const weatherWord = trigger.kind === "rain" ? "rain" : "heat";
    const initial = scheduleFor(targetDay.id);
    const affected = initial.stops
      .filter((s) => !s.item.isFixed && !s.item.indoor)
      .map((s) => ({ stop: s, risk: assessStopWeather(s, weather, trigger.kind) }))
      .filter((a) => a.risk.affected);
    if (affected.length === 0) return null;

    for (const { stop, risk } of affected) {
      const item = workingItems.get(stop.item.id);
      if (!item || item.status !== "confirmed" || item.dayId !== targetDay.id) continue;
      const evidence = weatherEvidence(risk, trigger.kind, sourceLabel);
      const ref = refPointFor(targetDay.id, item.id);
      const swap = trySwap(item, targetDay.id, true);
      if (swap) {
        const { candidate, patch, shortened } = swap;
        const oldTitle = stop.item.title;
        ops.push({ op: "patch", itemId: item.id, patch });
        rationale.push({
          code: trigger.kind === "rain" ? "swap_indoor_rain" : "swap_indoor_heat",
          text: `${oldTitle} → ${candidate.place.name} (indoors${shortened ? `, shortened to ${formatDuration(patch.durationMinutes!)}` : ""}).`,
          evidence: `${evidence}; ${oldTitle} is outdoors. ${describeCandidate(candidate, ref)}.`,
        });
        diff.push({
          kind: "swap",
          text: `Swap ${oldTitle} → ${candidate.place.name}${shortened ? " (shortened to fit)" : ""}`,
        });
        continue;
      }
      if (moveItem(item, targetDay.id, "move_for_weather", `${weatherWord} hits ${item.title} and no indoor idea fits its slot.`)) {
        continue;
      }
      cancelItem(
        item,
        "cancel",
        "cancel_no_option",
        `Cancel ${item.title} — no indoor idea fits and no other day is free.`,
        `${evidence}; the trip has no other day to move it to.`,
      );
    }
  }

  /* ── Trigger: closure (reported by a member) ────────────────────────────── */
  if (trigger.type === "closure") {
    const item = workingItems.get(trigger.itemId);
    if (!item || item.status !== "confirmed" || item.dayId !== targetDay.id || item.isFixed) return null;
    const reason = trigger.reason.trim() || "Reported closed";
    const evidence = `Reported closed by a member: “${reason}”.`;
    const ref = refPointFor(targetDay.id, item.id);
    const swap = trySwap(item, targetDay.id, false);
    if (swap) {
      const { candidate, patch, shortened } = swap;
      ops.push({ op: "patch", itemId: item.id, patch });
      rationale.push({
        code: "swap_closure",
        text: `${item.title} → ${candidate.place.name}${shortened ? ` (shortened to ${formatDuration(patch.durationMinutes!)})` : ""}.`,
        evidence: `${evidence} ${describeCandidate(candidate, ref)}.`,
      });
      diff.push({ kind: "swap", text: `Replace ${item.title} → ${candidate.place.name}${shortened ? " (shortened to fit)" : ""}` });
    } else if (!moveItem(item, targetDay.id, "move_for_closure", `${item.title} is closed and no open idea fits its slot.`)) {
      cancelItem(
        item,
        "cancel",
        "cancel_closure",
        `Cancel ${item.title} — closed, no replacement fits and no other day is free.`,
        `${evidence} Linked expenses are kept and flagged for review.`,
      );
    }
  }

  /* ── Trigger: delay (reported by a member) ──────────────────────────────── */
  if (trigger.type === "delay") {
    const item = workingItems.get(trigger.itemId);
    const delay = Math.max(1, Math.round(trigger.delayMinutes));
    if (!item || item.status !== "confirmed" || item.dayId !== targetDay.id || delay > 720) return null;
    const report = trigger.reason ? `Reported by a member: “${trigger.reason}”.` : "Reported by a member.";

    if (item.isFixed) {
      const applied = Math.min(480 - targetDay.delayMinutes, delay);
      if (applied <= 0) return null;
      targetDay.delayMinutes += applied;
      ops.push({ op: "delay_day", dayId: targetDay.id, minutes: applied });
      rationale.push({
        code: "delay_day",
        text: `Start Day ${dayNo(targetDay.id)} ${applied} minutes later to absorb the delay on ${item.title}.`,
        evidence: `${report} ${item.title} is a fixed anchor, so the whole day shifts instead.`,
      });
      diff.push({ kind: "delay", text: `Start Day ${dayNo(targetDay.id)} ${formatDuration(applied)} later` });
    } else {
      const newDuration = item.durationMinutes + delay;
      item.durationMinutes = newDuration;
      item.updatedAt = nowIso;
      ops.push({ op: "patch", itemId: item.id, patch: { durationMinutes: newDuration } });
      rationale.push({
        code: "delay_item",
        text: `${item.title} takes ${delay} minutes longer (now ${formatDuration(newDuration)}).`,
        evidence: report,
      });
      diff.push({ kind: "delay", text: `Extend ${item.title} by ${formatDuration(delay)}` });
    }

    const latestEndMin = input.paces.length
      ? Math.min(...input.paces.map((p) => parseClock(p.latestEnd, 22 * 60)))
      : 22 * 60;
    const shortenedOnce = new Set<ID>();
    for (let guard = 0; guard < 20; guard++) {
      const sched = scheduleFor(targetDay.id);
      const delayedNow = workingItems.get(item.id)!;
      const delayedStillHere = delayedNow.dayId === targetDay.id && delayedNow.status === "confirmed";
      const conflicts = sched.stops.filter((s) => s.conflict);
      const overrun = sched.endMin !== null && sched.endMin > latestEndMin;
      let candidates: ScheduleStop[] = [];
      if (conflicts.length > 0) {
        const after = sched.stops
          .filter((s) => !s.item.isFixed && delayedStillHere && s.item.position > delayedNow.position)
          .reverse();
        candidates = after.length
          ? after
          : sched.stops.filter((s) => !s.item.isFixed && s.item.id !== (delayedStillHere ? delayedNow.id : "")).reverse();
        // if the only flexible things left are before the delayed item, the conflict cannot be fixed this way
        if (candidates.length === 0) break;
      } else if (overrun) {
        candidates = sched.stops.filter((s) => !s.item.isFixed).reverse();
        if (delayedStillHere) {
          const withoutDelayed = candidates.filter((s) => s.item.id !== delayedNow.id);
          if (withoutDelayed.length) candidates = withoutDelayed;
        }
        if (candidates.length === 0) break;
      } else {
        break;
      }
      const victim = workingItems.get(candidates[0].item.id);
      if (!victim) break;
      const conflictStop = conflicts[0];
      const fixedAnchor = conflictStop ? sched.stops.find((s) => s.item.fixedStartTime && s.item.position > (conflictStop.item.position)) : undefined;
      const why = conflicts.length
        ? `After the delay, the day collides with ${conflictStop.item.title}${conflictStop.item.fixedStartTime ? ` (fixed ${conflictStop.item.fixedStartTime})` : ""}${fixedAnchor ? ` and the fixed ${fixedAnchor.item.title}` : ""}.`
        : `Day ${dayNo(targetDay.id)} would end at ${formatTimeMinutes(sched.endMin!)} — past the ${formatTimeMinutes(latestEndMin)} limit.`;
      if (moveItem(victim, targetDay.id, "move_for_delay", why)) continue;
      if (!shortenedOnce.has(victim.id) && victim.durationMinutes > 20) {
        shortenedOnce.add(victim.id);
        const shorter = Math.max(15, Math.round(victim.durationMinutes * 0.6));
        victim.durationMinutes = shorter;
        victim.updatedAt = nowIso;
        ops.push({ op: "patch", itemId: victim.id, patch: { durationMinutes: shorter } });
        rationale.push({
          code: "shorten_for_delay",
          text: `Shorten ${victim.title} to ${formatDuration(shorter)} to protect the rest of the day.`,
          evidence: `${why} No other day has room for it.`,
        });
        diff.push({ kind: "shorten", text: `Shorten ${victim.title} to ${formatDuration(shorter)}` });
        continue;
      }
      cancelItem(
        victim,
        "drop",
        "drop_for_delay",
        `Drop ${victim.title} to absorb the delay.`,
        `${why} It is not a fixed anchor. Expenses linked to it are kept and flagged for review.`,
      );
    }
  }

  /* ── Trigger: energy (computed load / member limits) ────────────────────── */
  if (trigger.type === "energy") {
    const weather = input.weatherByDate[targetDay.date] ?? null;
    let sched = scheduleFor(targetDay.id);
    let energy = computeEnergyDay(targetDay, sched, weather);
    if (!dayNeedsLightening(energy, sched, input.paces, targetDay)) return null;
    for (let guard = 0; guard < 8; guard++) {
      if (!dayNeedsLightening(energy, sched, input.paces, targetDay)) break;
      const optional = sched.stops.filter((s) => !s.item.isFixed && s.item.kind !== "note");
      if (optional.length === 0) break;
      const ranked = optional
        .map((s) => ({
          stop: s,
          score: s.item.sourceSuggestionId ? (voteStats.get(s.item.sourceSuggestionId)?.score ?? 0) : 0,
        }))
        .sort((a, b) => a.score - b.score || b.stop.item.position - a.stop.item.position);
      const pick = workingItems.get(ranked[0].stop.item.id);
      if (!pick) break;
      const loadBefore = energy.load;
      // temporarily cancel, recompute, then describe
      pick.status = "cancelled";
      const nextSched = scheduleFor(targetDay.id);
      const nextEnergy = computeEnergyDay(targetDay, nextSched, weather);
      cancelItem(
        pick,
        "drop",
        "drop_for_energy",
        `Drop ${pick.title} — the lowest-voted optional stop.`,
        `Day load ${loadBefore} → ${nextEnergy.load}; ${optional.length - 1} optional stop${optional.length - 1 === 1 ? "" : "s"} left.`,
      );
      void energy;
      sched = nextSched;
      energy = nextEnergy;
    }
  }

  if (ops.length === 0) return null;

  const afterSchedule = scheduleFor(targetDay.id);
  const afterEnergy = computeEnergyDay(targetDay, afterSchedule, input.weatherByDate[targetDay.date] ?? null);

  const prefix =
    trigger.type === "weather"
      ? `${trigger.kind === "rain" ? "Rain" : "Heat"} Plan for Day ${dayNo(targetDay.id)}`
      : `${KIND_PREFIX[trigger.type]} for Day ${dayNo(targetDay.id)}`;
  const summary = `${prefix} — ${summarizeDiff(diff)}`;

  return {
    kind: trigger.type === "weather" ? "weather" : trigger.type,
    dayId: targetDay.id,
    trigger,
    summary,
    rationale,
    diff,
    ops,
    beforeSnapshot,
    energyBefore: beforeEnergy.load,
    energyAfter: afterEnergy.load,
  };
}

function parseClock(value: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

function summarizeDiff(diff: DiffEntry[]): string {
  const count = (k: DiffEntry["kind"]) => diff.filter((d) => d.kind === k).length;
  const parts: string[] = [];
  const n = (c: number) => (c === 1 ? "1 stop" : `${c} stops`);
  if (count("swap")) parts.push(`swap ${n(count("swap"))}`);
  if (count("move")) parts.push(`move ${n(count("move"))} to another day`);
  if (count("shorten")) parts.push(`shorten ${n(count("shorten"))}`);
  if (count("drop")) parts.push(`drop ${n(count("drop"))}`);
  if (count("cancel")) parts.push(`cancel ${n(count("cancel"))}`);
  if (count("delay")) parts.push(diff.find((d) => d.kind === "delay")!.text.toLowerCase());
  if (count("insert")) parts.push(`add ${n(count("insert"))}`);
  return parts.join(", ");
}
